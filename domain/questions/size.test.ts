// Questions at size (plan of 12 to 13 December 2026, second chat, block 3): the first list, Closing the gaps and
// Discovery on the big made-up process (domain/docs/bigModel.ts: 150 steps, 80 open questions and 200 answered) and
// on the same process with 400 open. Each is timed, and what a person sees is counted: the first list stays at its cap,
// nothing open is lost between the lists, Discovery asks every open question once, and the process document lists
// every open question. The screens are timed in tests/e2e/questions-size.spec.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIG, bigSources } from '../docs/bigModel.ts';
import { withOpen } from './fixtures/manyOpen.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { triage } from './triage.ts';
import { FIRST_LIST, planQuestions, questionsTabCount } from './firstList.ts';
import { discoveryQueue } from '../discovery/queue.ts';
import { buildPdd } from '../docs/pdd.ts';

/** Each list within this many milliseconds on the CI runner; here each takes a few. */
const LIMIT_MS = 500;
const timed = <T,>(f: () => T): { r: T; ms: number } => { const t0 = performance.now(); const r = f(); return { r, ms: performance.now() - t0 }; };

for (const open of [BIG.open, 400]) {
  test(`${open} open questions: the first list, Closing the gaps and Discovery, each within ${LIMIT_MS} ms, and nothing open is lost`, () => {
    const m = withOpen(open);
    assert.equal(m.openQuestions.filter(q => q.status === 'open').length, open);
    assert.equal(m.openQuestions.filter(q => q.status === 'answered').length, BIG.answered);
    const a = assessProcess(m);
    const t = timed(() => triage(m, a));
    const plan = timed(() => planQuestions(t.r, m));
    const queue = timed(() => discoveryQueue({ model: m, assessment: a, asksPurpose: false, skipped: [], raised: [], wishes: [], triage: t.r }));
    for (const [name, ms] of [['triage', t.ms], ['first list', plan.ms], ['Discovery', queue.ms]] as const) assert.ok(ms < LIMIT_MS, `${name}: ${Math.round(ms)} ms`);

    // The first list stays at its cap however many are open; the rest can wait, with why.
    const p = plan.r;
    assert.equal(p.now.length, FIRST_LIST.cap);
    assert.equal(p.now.length + p.found.length + p.wait.length + p.deferred.length, t.r.items.length, 'every question is in one list');
    for (const i of p.wait) assert.ok(p.held[i.key], `why ${i.key} can wait`);
    // Ask Avala's Questions tab counts the first list; its note gives every open item.
    const tab = questionsTabCount(p, t.r.raw);
    assert.equal(tab.count, FIRST_LIST.cap);
    assert.match(tab.note ?? '', new RegExp(`${t.r.raw} in all`));

    // Every stored open question is asked: in the lists, and by Discovery once.
    const listed = new Set(t.r.items.flatMap(i => i.questionIds));
    for (const q of m.openQuestions.filter(x => x.status === 'open')) assert.ok(listed.has(q.id), q.id);
    const keys = queue.r.map(c => c.key);
    assert.equal(new Set(keys).size, keys.length, 'no card twice');
    // What Discovery's "Question 1 of N" says: every open question and every gap, one card at a time, with no cap on
    // the count (its caps are on tokens, calls and readings).
    assert.ok(queue.r.length >= t.r.items.filter(i => !i.deferred).length);
    assert.ok(queue.r.length > open);
  });
}

test('400 open questions: the process document lists every one, within a second', () => {
  const m = withOpen(400);
  const a = assessProcess(m);
  const t0 = performance.now();
  const pdd = buildPdd({ model: m, assessment: a, decisions: emptyDecisions(), sources: bigSources(), revision: { label: 'r', state: 'working', date: '12 December 2026' } });
  const ms = performance.now() - t0;
  assert.ok(ms < 1000, `PDD: ${Math.round(ms)} ms`);
  const text = JSON.stringify(pdd);
  for (const q of m.openQuestions.filter(x => x.status === 'open')) assert.ok(text.includes(q.question), q.id);
  for (const q of m.openQuestions.filter(x => x.status === 'answered')) assert.equal(text.includes(q.question), false, `answered ${q.id} is not listed as open`);
});
