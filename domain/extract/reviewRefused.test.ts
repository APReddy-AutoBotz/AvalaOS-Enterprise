import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { proposeChanges } from './rebase.ts';
import { blockingChanges, refusalKind, refusalLine, type RefusalKind } from './reviewRefused.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
/** A reading with one rule that cannot be added: stated, quoting nothing. */
export const withBrokenRule = (): ProcessModel => {
  const m = gold();
  m.rules.push({ ...structuredClone(m.rules[0]!), id: 'r-broken', name: 'Made-up: a rule the reading quotes nothing for', sources: [] });
  return m;
};

test('each way an apply is refused has its kind: the server\'s code first, then its status, then a throw of the merge', () => {
  const cases: [unknown, RefusalKind][] = [
    [new Error('The merged model is invalid: /conflicts/2/values/0/sources A stated item must cite at least one source.'), 'incomplete'],
    [Object.assign(new Error('No step with id s-9.'), { code: 'NOT_FOUND' }), 'incomplete'],
    [{ status: 409, code: 'EDIT_CONFLICT', message: 'the draft is at edit 7, not 6' }, 'busy'],
    [{ status: 409, code: 'NOT_EDITABLE', message: 'approved revisions cannot change; start a new draft' }, 'busy'],
    [{ status: 409, message: 'The draft changed since you opened it. Reload and try again.' }, 'busy'],
    [{ status: 409, code: 'PATCH_TEST_FAILED', message: 'at /steps' }, 'changed'],
    [{ status: 422, code: 'PATCH_PATH_NOT_FOUND', message: '/steps/40' }, 'changed'],
    [{ status: 422, code: 'PATCH_TOO_LARGE', message: '' }, 'tooLarge'],
    [{ status: 422, code: 'MODEL_INVALID', message: 'the result is not a Process Model' }, 'incomplete'],
    [{ status: 422, message: 'A stated item must cite at least one source.' }, 'incomplete'],
    [{ status: 404, code: 'NOT_FOUND', message: 'revision' }, 'gone'],
    [{ status: 403, code: 'FORBIDDEN', message: 'editing needs the editor or admin role' }, 'role'],
    [new TypeError('Failed to fetch'), 'unreachable'],
    [{ status: 401, message: 'JWT expired' }, 'session'],
    [{ status: 500, message: 'Internal' }, 'other'],
  ];
  for (const [e, kind] of cases) assert.equal(refusalKind(e), kind, JSON.stringify(e) || String(e));
});

test('no line carries a path, a code, an edit number or the merge\'s own words; each says nothing was saved and what to do', () => {
  const kinds: RefusalKind[] = ['incomplete', 'busy', 'changed', 'tooLarge', 'gone', 'role', 'unreachable', 'session', 'other'];
  for (const kind of kinds) {
    for (const ticks of [true, false]) {
      for (const blocking of [[], ['Made-up rule'], ['A', 'B']]) {
        const line = refusalLine(kind, { ticks, blocking });
        assert.doesNotMatch(line, /\/[a-z]+\/\d|[A-Z]{3,}_[A-Z]+|merged model|edit \d|invalid|Process Model/, line);
        assert.match(line, /nothing was saved/, line);
        assert.match(line, /\.$/, line);
      }
    }
  }
  assert.equal(refusalLine('incomplete', { ticks: true, blocking: ['Made-up rule'] }), 'Not applied: with "Made-up rule" ticked, the process would not hold together, so nothing was saved. Your ticks are kept: untick it and apply again.');
  assert.equal(refusalLine('incomplete', { ticks: true, blocking: ['A', 'B', 'C'] }), 'Not applied: "A", "B" and "C" cannot all be ticked together, so nothing was saved. Your ticks are kept: untick one of them and apply again.');
  assert.equal(refusalLine('busy', { ticks: true }), 'Not applied: someone else was saving this process at the same moment, so nothing was saved. Your ticks are kept: apply again.');
  assert.match(refusalLine('incomplete', { ticks: false, blocking: ['Made-up rule'] }), /^Not started: .* \("Made-up rule"\), so nothing was saved\. The reading is kept\./);
});

test('the ticked change that alone stops an apply is named; with it unticked the rest applies', () => {
  const read = withBrokenRule();
  const set = proposeChanges(gold(), read);
  const picked = new Set(set.changes.filter(c => c.defaultSelected).map(c => c.id));
  assert.deepEqual(blockingChanges(gold(), read, picked, set.changes).map(c => c.label), ['Made-up: a rule the reading quotes nothing for']);
  // On a first reading too (everything ticked, no ticks shown).
  const empty = { ...gold(), steps: [], roles: [], systems: [], events: [], gateways: [], flows: [], rules: [], exceptions: [], dataObjects: [], painPoints: [], controls: [], risks: [], openQuestions: [], conflicts: [], meta: { ...gold().meta, objective: { value: null, status: 'unknown' as const, sources: [] }, owner: { value: null, status: 'unknown' as const, sources: [] }, metrics: [] } };
  const first = proposeChanges(empty, read);
  assert.equal(first.first, true);
  assert.deepEqual(blockingChanges(empty, read, new Set(first.changes.map(c => c.id)), first.changes).map(c => c.label), ['Made-up: a rule the reading quotes nothing for']);
  // Nothing named when nothing stops it.
  assert.deepEqual(blockingChanges(gold(), gold(), new Set(), []), []);
});
