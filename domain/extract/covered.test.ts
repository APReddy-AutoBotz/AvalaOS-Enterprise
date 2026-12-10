// Rules in domain/extract that no test named until night 2, item 7: which questions a re-reading offers, the name
// likeness assembly uses, the not-switched-on correction called directly, the reason in a failed reading's sentence
// for each code, a split facts answer, "no steps" after a second merge, and a figure's and a section's words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel, SystemRef } from '../processModel/types.ts';
import { emptyModel } from '../processModel/empty.ts';
import { questionOffer } from './rebase.ts';
import { BY_POLICY, correctNotSwitchedOn, nameSimilarity, NOT_SWITCHED_ON } from './assemble.ts';
import { reasonFor, plainFailure } from './failure.ts';
import { isSplit } from './factsParts.ts';
import { gaveNoSteps, noStepsError, FLOW_AGAIN_PART } from './pipeline.ts';
import { formatMetric, procedureSection } from './candidates.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

test('a re-reading\'s question: added on a first reading or a new element; a whole-process one offered, not ticked; one already asked skipped', () => {
  const m = gold();
  const map = new Map([['x-step', 's-check'], ['x-sys', 'sys-sap']]);
  assert.equal(questionOffer(emptyModel('New'), { kind: 'meta' }, map), 'add', 'nothing read yet: everything is added');
  assert.equal(questionOffer(m, { kind: 'meta' }, map), 'offer-whole');
  assert.equal(questionOffer(m, { kind: 'step', id: 'x-new', field: 'roleIds' }, map), 'add', 'an element the reading adds');
  // The sample asks about SAP's access already: the same field is skipped, a question about SAP itself offered.
  assert.ok(m.openQuestions.some(q => q.target.kind === 'system' && q.target.id === 'sys-sap' && q.target.field === 'access'));
  assert.equal(questionOffer(m, { kind: 'system', id: 'x-sys', field: 'access' }, map), 'skip');
  const withWhole = { ...m, openQuestions: [...m.openQuestions, { ...m.openQuestions[0]!, id: 'q-x', target: { kind: 'system' as const, id: 'sys-sap' } }] };
  assert.equal(questionOffer(withWhole, { kind: 'system', id: 'x-sys' }, map), 'offer-element');
  assert.equal(questionOffer(m, { kind: 'step', id: 'x-step', field: 'description' }, map), 'add', 'a field nobody asked about');
});

test('name likeness: shared words over all words, case and punctuation ignored, one-letter words left out', () => {
  assert.equal(nameSimilarity('Three-way match', 'three way MATCH'), 1);
  assert.equal(nameSimilarity('Post the invoice', 'Park the invoice'), 2 * 2 / 6);
  assert.equal(nameSimilarity('Approve', 'Pay'), 0);
  assert.equal(nameSimilarity('', 'Pay'), 0);
  assert.equal(nameSimilarity('a b', 'a b'), 0, 'only one-letter words: nothing to compare');
});

test('not switched on: a machine way in recorded absent becomes "reported" by its own passage, never by policy, never screens', () => {
  const src = (excerpt: string) => ({ sourceId: 'call-3', locator: { timestamp: '00:01:00' }, excerpt });
  const sys = (): SystemRef[] => [{
    id: 'sys-x', name: 'SAP', kind: 'erp', inScope: true, status: 'stated', sources: [],
    access: [
      { method: 'api', name: 'API_SUPPLIERINVOICE', operations: [], access: 'confirmed_absent', status: 'stated', sources: [src('It is available in the standard product but not activated here.')] },
      { method: 'file', operations: [], access: 'confirmed_absent', status: 'stated', sources: [src('Not activated, and not allowed by policy.')] },
      { method: 'ui', operations: [], access: 'confirmed_absent', status: 'stated', sources: [src('GUI scripting is switched off.')] },
      { method: 'database', operations: [], access: 'confirmed_absent', status: 'stated', sources: [src('There is no database link at all.')] },
    ],
  } as unknown as SystemRef];
  const s = sys();
  const { corrections, corrected } = correctNotSwitchedOn(s);
  assert.deepEqual(corrections.map(c => [c.method, c.before, c.after]), [['api', 'confirmed_absent', 'reported']]);
  assert.equal(corrections[0]!.interface, 'API_SUPPLIERINVOICE');
  assert.equal(corrected.size, 1);
  assert.deepEqual(s[0]!.access.map(a => a.access), ['reported', 'confirmed_absent', 'confirmed_absent', 'confirmed_absent']);
  assert.ok(NOT_SWITCHED_ON.test('switched off') && BY_POLICY.test('not permitted'));
  // Run again: nothing left to correct.
  assert.equal(correctNotSwitchedOn(s).corrections.length, 0);
});

test('a failed reading\'s reason: one plain sentence for each code, with what to do; the provider\'s words never in it', () => {
  const pass = { key: 'pass' as const, title: 'SOP.docx' };
  const merge = { key: 'merge' as const };
  assert.match(reasonFor(pass, 'TRUNCATED'), /splitting this source/);
  assert.match(reasonFor(merge, 'TRUNCATED'), /fewer sources/);
  assert.match(reasonFor(merge, 'TIMEOUT', '', true), /too long to answer, twice\./);
  assert.doesNotMatch(reasonFor(merge, 'TIMEOUT'), /twice/);
  assert.match(reasonFor(merge, 'UNREACHABLE'), /could not be reached/);
  const provider = reasonFor(merge, 'PROVIDER_ERROR', 'Internal: model overloaded (raw provider text)');
  assert.doesNotMatch(provider, /overloaded|raw provider/);
  assert.match(reasonFor(merge, 'REFUSED'), /declined/);
  assert.match(reasonFor(merge, 'INVALID_OUTPUT'), /expected form/);
  assert.equal(reasonFor(merge, 'SETUP', 'No AI key is set for this workspace'), 'no AI key is set for this workspace.');
  const long = reasonFor(merge, 'SETUP', 'x'.repeat(400));
  assert.ok(long.length === 300 && long.endsWith('…'), 'a long detail is cut at 300 characters');
  assert.match(reasonFor(merge, 'STOPPED'), /time limit/);
  assert.match(reasonFor(merge, 'NO_STEPS'), /twice\. Nothing in the process was changed\./);
  assert.match(reasonFor(merge, 'OTHER'), /on our side/);
  assert.match(reasonFor(merge, 'KEY_REFUSED', 'workspace 401'), /\S/);
  assert.equal(plainFailure(pass, 'UNREACHABLE', '1234abcd-ef00-0000-0000-000000000000'), 'Reading "SOP.docx": the AI provider could not be reached. Try again in a few minutes. Reference: 1234abcd.');
});

test('a split facts answer is told from an answer; "no steps" only when the sources gave steps', () => {
  assert.ok(isSplit({ splitInto: ['facts:rules'] }));
  assert.ok(!isSplit({ data: {} }) && !isSplit(null) && !isSplit('splitInto') && !isSplit({ splitInto: 'x' }));
  const withSteps = { items: [{ kind: 'step' }, { kind: 'role' }] } as never;
  const withoutSteps = { items: [{ kind: 'role' }] } as never;
  assert.equal(gaveNoSteps(withSteps, { steps: [] }), true);
  assert.equal(gaveNoSteps(withSteps, { steps: [{}] }), false);
  assert.equal(gaveNoSteps(withoutSteps, { steps: [] }), false, 'no step candidates: an empty process is what was read');
  const e = noStepsError();
  assert.equal((e as { code?: string }).code, 'NO_STEPS');
  assert.equal(FLOW_AGAIN_PART, 'merge:flow:again');
});

test('a figure\'s words and a procedure\'s section', () => {
  assert.equal(formatMetric({ low: 10, high: 12, value: null, unit: 'minutes' }), '10 to 12 minutes');
  assert.equal(formatMetric({ low: null, high: null, value: 9500, unit: 'invoices/month' }), '9500 invoices/month');
  assert.equal(formatMetric({ low: null, high: null, value: null }), '?');
  const at = (section?: string) => ({ ref: { locator: section ? { section } : {} } }) as never;
  assert.equal(procedureSection(at('6.12')), '6.12');
  assert.equal(procedureSection(at('Scope')), undefined, 'a heading without a number');
  assert.equal(procedureSection(at()), undefined);
});
