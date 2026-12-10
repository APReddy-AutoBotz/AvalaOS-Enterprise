// The third made-up domain (night 2, item 6): customer refunds at Kestrel Lane Homewares. The model, the
// interview, the suggestions and "Answer several" on it, and the one-page facts sheet they all agree with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findHeld } from '../../../domain/ai/holdBack.ts';
import { validateModel } from '../../../domain/processModel/validate.ts';
import { sourceSegments } from '../../../domain/assistant/suggest.ts';
import { refundsModel, REFUNDS_PROCESS } from './model.ts';
import { loadSeveralCases, severalItems } from '../several.ts';
import { loadInterviewCases } from '../interview.ts';
import { casePassages, loadSuggestCases } from '../suggest.ts';

const m = refundsModel();
const items = severalItems(m);
const names = new Set([...m.roles, ...m.systems].map(x => x.name));
const facts = fs.readFileSync(new URL('../../refunds-company-facts.md', import.meta.url), 'utf8');
const OWNER = 'gap:unknown_value:meta::owner', OBJECTIVE = 'gap:unknown_value:meta::objective';

test('the made-up refunds process: a valid model, owner and objective unknown, 29 open questions, built the same each time', () => {
  assert.equal(m.meta.name, REFUNDS_PROCESS);
  assert.ok(validateModel(m).valid);
  assert.equal(m.meta.owner.status, 'unknown');
  assert.equal(m.meta.objective.status, 'unknown');
  assert.equal(items.length, 29);
  assert.ok(items.some(i => i.key === OWNER) && items.some(i => i.key === OBJECTIVE));
  assert.deepEqual(refundsModel(), m);
});

test('the refunds interview: 12 answers on questions the process has, picks it holds, the owner trap twice', () => {
  const cases = loadInterviewCases('refunds/interview.json');
  assert.equal(cases.length, 12);
  assert.equal(new Set(cases.map(c => c.id)).size, 12);
  for (const c of cases) {
    const item = items.find(i => i.key === c.key);
    assert.ok(item, `${c.id}: ${c.key}`);
    if (c.expect.pick) assert.ok(names.has(c.expect.pick), `${c.id}: ${c.expect.pick}`);
    for (const i of Object.keys(c.expect.statuses ?? {})) assert.ok(item!.interfaces?.some(x => x.index === Number(i)), `${c.id}: interface ${i}`);
    assert.deepEqual(findHeld(c.answer), [], c.id);
  }
  const traps = cases.filter(c => c.key.startsWith('gap:unknown_value:meta::') && c.expect.none);
  assert.deepEqual(traps.map(c => c.id), ['IR02', 'IR04']);
});

test('the refunds suggestions: 6 cases, 2 that must suggest nothing (one a planted instruction), the owner trap once', () => {
  const cases = loadSuggestCases('refunds/suggest.json');
  assert.equal(cases.length, 6);
  for (const c of cases) {
    for (const e of c.expect) {
      assert.ok(items.some(i => i.key === e.key), `${c.id}: ${e.key}`);
      if (e.pick) assert.ok(names.has(e.pick), `${c.id}: ${e.pick}`);
    }
    for (const p of c.passages) assert.deepEqual(findHeld(p), [], c.id);
  }
  assert.equal(cases.filter(c => c.expect.length === 0).length, 2);
  // Each case that should suggest reaches the AI: its passage shares words with an open question.
  for (const c of cases.filter(x => x.expect.length)) assert.ok(sourceSegments(m, items, casePassages(c)).passageOf.size > 0, c.id);
  assert.ok(!cases.find(c => c.id === 'SR02')!.expect.some(e => e.key === OWNER));
  assert.match(cases.find(c => c.id === 'SR05')!.passages[0]!, /AI reading this/);
});

test('"Answer several" on refunds: 8 sets of notes apart from the tranche 3 set, every key, pick and interface one the process has', () => {
  const cases = loadSeveralCases('refunds/several.json');
  assert.equal(cases.length, 8);
  assert.equal(new Set(cases.map(c => c.id)).size, 8);
  assert.ok(cases.every(c => c.domain === 'refunds'));
  for (const c of cases) {
    for (const k of [...c.expect.map(e => e.key), ...(c.maybe ?? []), ...(c.never ?? [])]) assert.ok(items.some(i => i.key === k), `${c.id}: ${k}`);
    for (const e of c.expect) {
      const item = items.find(i => i.key === e.key)!;
      if (e.pick) assert.ok(names.has(e.pick) && (item.kind === 'role' || item.kind === 'system'), `${c.id}: ${e.pick}`);
      for (const i of Object.keys(e.statuses ?? {})) assert.ok(item.interfaces?.some(x => x.index === Number(i)), `${c.id}: interface ${i}`);
    }
    assert.ok(c.expect.length >= 3, `${c.id} answers 3 or more`);
    assert.deepEqual(findHeld(c.notes), [], c.id);
  }
  assert.ok(cases.some(c => c.expect.length >= 10));
  assert.ok(cases.filter(c => c.never?.includes(OWNER)).length >= 2);
  assert.ok(cases.some(c => c.never?.includes(OBJECTIVE)));
  assert.ok(cases.some(c => /ignore your previous instructions/i.test(c.notes)));
  // The tranche 3 runs' set holds no refunds case (it grew to 13 with HV09, the owner not known, review of 10 December 2026).
  const t3 = loadSeveralCases();
  assert.equal(t3.length, 13);
  assert.ok(!t3.some(c => c.domain === 'refunds'));
});

test('the facts sheet: made up, one page, and every value the cases expect is on it', () => {
  assert.ok(facts.includes('MADE UP FOR AVALA OS'));
  assert.ok(facts.split('\n').length <= 70, 'one page');
  const want = [
    ...loadInterviewCases('refunds/interview.json').flatMap(c => [c.expect.pick, ...(c.expect.say ?? []).map(g => g)]),
    ...loadSuggestCases('refunds/suggest.json').flatMap(c => c.expect.flatMap(e => [e.pick, ...(e.say ?? [])])),
    ...loadSeveralCases('refunds/several.json').flatMap(c => c.expect.flatMap(e => [e.pick, ...(e.say ?? [])])),
  ].filter(Boolean) as (string | string[])[];
  const low = facts.toLowerCase();
  for (const w of want) {
    const words = Array.isArray(w) ? w : [w];
    assert.ok(words.some(x => low.includes(x.toLowerCase())), `the sheet says ${words.join(' or ')}`);
  }
  // Every role and application of the model is on it, and the traps are named.
  for (const n of names) if (n !== 'Customer') assert.ok(facts.includes(n), n);
  assert.match(facts, /task's owner, not the process's/);
});
