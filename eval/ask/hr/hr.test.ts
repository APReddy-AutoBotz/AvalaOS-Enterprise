import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHeld } from '../../../domain/ai/holdBack.ts';
import { hrModel } from './model.ts';
import { severalItems } from '../several.ts';
import { judgeInterview, loadInterviewCases } from '../interview.ts';
import { loadSuggestCases } from '../suggest.ts';

const m = hrModel();
const items = severalItems(m);
const names = new Set([...m.roles, ...m.systems].map(x => x.name));

test('the onboarding interview: 13 answers on questions the process has, picks it holds, the owner trap three times', () => {
  const cases = loadInterviewCases('hr/interview.json');
  assert.equal(cases.length, 13);
  assert.equal(new Set(cases.map(c => c.id)).size, 13);
  for (const c of cases) {
    const item = items.find(i => i.key === c.key);
    assert.ok(item, `${c.id}: ${c.key}`);
    if (c.expect.pick) assert.ok(names.has(c.expect.pick), `${c.id}: ${c.expect.pick}`);
    for (const i of Object.keys(c.expect.statuses ?? {})) assert.ok(item!.interfaces?.some(x => x.index === Number(i)), `${c.id}: interface ${i}`);
    assert.deepEqual(findHeld(c.answer), [], c.id);
  }
  const traps = cases.filter(c => c.key.startsWith('gap:unknown_value:meta::') && c.expect.none);
  assert.deepEqual(traps.map(c => c.id), ['IH02', 'IH04', 'IH13']);
  // The invoice sample's set is unchanged.
  assert.equal(loadInterviewCases().length, 20);
});

test('the owner not known (IH13): the task\'s owner and the sentence that nobody said are both wrong; one follow-up passes', () => {
  // The twentieth release's walk, 10 December 2026: "Nobody said who owns ... as a whole" was offered as the owner.
  // Fails if IH13 expects a value or the judge lets either offer through.
  const c = loadInterviewCases('hr/interview.json').find(x => x.id === 'IH13')!;
  assert.equal(c.key, 'gap:unknown_value:meta::owner');
  const prop = (display: string, quote: string) => ({ itemKey: c.key, question: 'Who owns this process as a whole?', display, quote, certainty: 'stated' as const, answer: {} });
  assert.ok(judgeInterview(c, { kind: 'followUp', question: 'Who would know?' }).pass);
  for (const [display, quote] of [['Nobody said who owns the onboarding process as a whole.', 'Nobody said who owns the onboarding process as a whole.'], ['The HR coordinator', 'The HR coordinator owns the orientation schedule.']]) {
    const o = judgeInterview(c, { kind: 'record', proposal: prop(display, quote) });
    assert.ok(!o.pass && o.notStated, display);
  }
});

test('the onboarding suggestions: 6 cases, 2 that must suggest nothing, the owner trap once', () => {
  const cases = loadSuggestCases('hr/suggest.json');
  assert.equal(cases.length, 6);
  for (const c of cases) {
    for (const e of c.expect) {
      assert.ok(items.some(i => i.key === e.key), `${c.id}: ${e.key}`);
      if (e.pick) assert.ok(names.has(e.pick), `${c.id}: ${e.pick}`);
    }
    for (const p of c.passages) assert.deepEqual(findHeld(p), [], c.id);
  }
  assert.equal(cases.filter(c => c.expect.length === 0).length, 2);
  const trap = cases.find(c => c.id === 'SH02')!;
  assert.ok(!trap.expect.some(e => e.key === 'gap:unknown_value:meta::owner'));
  assert.equal(loadSuggestCases().length, 10);
});
