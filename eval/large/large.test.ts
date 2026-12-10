// The large made-up process (night 2, item 3): what it holds, and the rules the second chat's screens run on it within
// a time a person does not notice. The bounds are wide, for a slow machine; the words kept are checked by identity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LARGE, largeModel, largeSources } from './model.ts';
import { validateModel } from '../../domain/processModel/validate.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { contentWords, triage } from '../../domain/questions/triage.ts';
import { planQuestions } from '../../domain/questions/firstList.ts';
import { firstListCounts } from '../../domain/questions/counts.ts';
import { interviewQueue } from '../../domain/questions/interview.ts';
import { severalBatches } from '../../domain/questions/several.ts';

const m = largeModel();
const t = triage(m, assessProcess(m));

test('the large process: 150 steps, 400 open questions, 40 sources, a valid model', () => {
  assert.equal(m.steps.length, LARGE.steps);
  assert.equal(t.items.length, 400);
  assert.equal(largeSources('p', 'now').length, LARGE.sources);
  assert.ok(validateModel(m));
  // "Answer several" reads them in 14 parts of at most 30.
  assert.deepEqual(severalBatches(t.items).map(b => b.length), [...Array(13).fill(30), 10]);
});

test('the words of a question are worked out once: the same wording gives the same set', () => {
  const q = 'How are vendor credit notes processed?';
  assert.equal(contentWords(q), contentWords(q));
  assert.deepEqual([...contentWords(q)].sort(), ['credit', 'notes', 'processed', 'vendor']);
});

const timed = (f: () => unknown, times = 5) => { const s = performance.now(); for (let i = 0; i < times; i++) f(); return performance.now() - s; };

test('on the large process, the rules behind the screens run five times well within a second', () => {
  const a = assessProcess(m);
  const tri = triage(m, a);
  const times = {
    assess: timed(() => assessProcess(m)),
    triage: timed(() => triage(m, a)),
    plan: timed(() => planQuestions(tri, m, { found: new Set() } as never)),
    counts: timed(() => firstListCounts(m)),
    queue: timed(() => interviewQueue(tri)),
  };
  // Measured on 9 December 2026, five times each: before the words were kept, triage about 1,000 to 1,400 ms and the
  // counts about 1,000 ms; after, about 100 and 150 ms. The bound of 800 ms fails the old cost and leaves room for a
  // machine twice as slow.
  for (const [what, ms] of Object.entries(times)) assert.ok(ms < 800, `${what} five times took ${Math.round(ms)} ms`);
});
