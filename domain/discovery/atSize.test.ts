// Discovery at size (review of 12 December 2026, from #455): on a process with 400 open questions Discovery asked all
// 450, one card at a time. It now asks first what only people can tell us (the first list) and what could change the
// recommendation, with the shape, conflicts, what was said and the inputs as before; questions for sign-off that are
// not on the first list can wait, and the screen says how many and offers to go on (`queueParts`, `canWaitLine`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { setPurpose } from '../processModel/patch.ts';
import { triage } from '../questions/triage.ts';
import { planQuestions } from '../questions/firstList.ts';
import { canWaitLine, discoveryQueue, queueParts } from './queue.ts';
import { withOpen } from '../questions/fixtures/manyOpen.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const hr: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/onboarding/expected.model.json', import.meta.url), 'utf8'));

function partsOf(m: ProcessModel) {
  const a = assessProcess(m);
  const t = triage(m, a);
  const queue = discoveryQueue({ model: m, assessment: a, asksPurpose: true, triage: t });
  return { queue, t, ...queueParts(queue, m, t) };
}

test('the sample: the first list and everything that could change the recommendation come first; six questions for sign-off can wait', () => {
  const { queue, t, now, canWait } = partsOf(gold);
  // Nothing is lost or asked twice, and each part keeps the queue's order.
  assert.deepEqual([...now, ...canWait].map(c => c.key).sort(), queue.map(c => c.key).sort());
  assert.deepEqual(now.map(c => c.key), queue.filter(c => now.includes(c)).map(c => c.key));
  // The first list is asked first, every one of it.
  const first = planQuestions(t, gold).now.map(i => i.key);
  for (const k of first) if (queue.some(c => c.itemKey === k)) assert.ok(now.some(c => c.itemKey === k), k);
  // What could change the recommendation, the shape, the conflicts and the start are never held back.
  for (const c of queue.filter(x => x.group !== 'signoff')) assert.ok(now.includes(c), c.key);
  assert.deepEqual(canWait.map(c => c.question), [
    'How should the GL account be chosen for a non-PO invoice from a vendor with no posting history?',
    'What turnaround should buyers meet when AP refers a variance?',
    'Where is the authoritative mapping of department heads for DoA approvals?',
    'How are vendor credit notes processed?',
    'How can Office scanner (Pune) be accessed by the automation (API, screens, file)?',
    'How long does a non-PO invoice take to handle?',
  ]);
  assert.equal(now.length, 14);
});

test('400 open questions: Discovery asks 50 first, not 450; the 400 can wait, and nothing is dropped', () => {
  const m = withOpen(400);
  const { queue, now, canWait } = partsOf(m);
  assert.equal(queue.length, 450);
  assert.equal(now.length, 50);
  assert.equal(canWait.length, 400);
  for (const c of canWait) assert.equal(c.group, 'signoff');
  // Each of the 400 made-up questions is a card that can wait; none of them is on the first list.
  const madeUp = new Set(m.openQuestions.filter(q => q.status === 'open').map(q => q.question));
  assert.ok(canWait.every(c => madeUp.has(c.question)));
});

test('a process documented as it is: the shape and the first list first; its one question for sign-off can wait', () => {
  const m = setPurpose(hr, { value: 'as_is', by: 'u-1', at: '2026-12-12T10:00:00Z' }).model;
  const { now, canWait } = partsOf(m);
  assert.ok(now.some(c => c.question === 'Who owns onboarding as a whole?'));
  // The badge's time is a figure that sizes a saving, which a process documented as it is does not ask at all.
  assert.deepEqual(canWait.map(c => c.question), ['How are contractors onboarded?']);
  assert.match(canWaitLine(m, canWait.length).line, /^Asked first: what only your people can tell us, and the shape of the process\. 1 more question can wait/);
});

test('the words: how many can wait, and the button, for one and for many (proposed for the owner)', () => {
  assert.deepEqual(canWaitLine(gold, 6), {
    line: 'Asked first: what only your people can tell us, and what could change the recommendation. 6 more questions can wait until sign-off. You can go on with them now, or send them to the people who know.',
    button: 'Go on with the 6 that can wait',
  });
  assert.deepEqual(canWaitLine(gold, 1), {
    line: 'Asked first: what only your people can tell us, and what could change the recommendation. 1 more question can wait until sign-off. You can go on with it now, or send it to the people who know.',
    button: 'Go on with the one that can wait',
  });
  assert.match(canWaitLine(gold, 1400).button, /the 1,400 that can wait/);
});

test('a question for sign-off that the first list holds is asked first', () => {
  // The owner of the process as a whole is a sign-off question that the first list puts first (a document needs it).
  const m: ProcessModel = { ...gold, meta: { ...gold.meta, owner: { value: null, status: 'unknown', sources: [] } } };
  const { t, now, canWait } = partsOf(m);
  const owner = planQuestions(t, m).now.find(i => i.target.kind === 'meta' && i.target.field === 'owner');
  assert.ok(owner);
  assert.ok(!canWait.some(c => c.itemKey === owner.key));
  assert.ok(now.some(c => c.itemKey === owner.key || (c.target.kind === 'meta' && c.target.field === 'owner')));
});

test('a first card left with someone is not asked again, and is not left twice', async () => {
  const { leaveWith } = await import('./flow.ts');
  let m = gold;
  const keys = () => partsOf(m).queue.map(c => c.key);
  for (const key of ['start:purpose', 'start:doneToday']) {
    const card = partsOf(m).queue.find(c => c.key === key)!;
    assert.ok(card, key);
    m = leaveWith(card, undefined, 'Rahul in AP')!.op(m).model;
    assert.ok(!keys().includes(key), `${key} is not asked again`);
  }
  assert.deepEqual(m.openQuestions.filter(q => q.status === 'deferred').map(q => [q.question, q.owner]), [
    ['What do you want from this process?', 'Rahul in AP'],
    ['Is the work done today?', 'Rahul in AP'],
  ]);
});

test('going on after every card was asked starts a new round in the queue\'s order: the first card is number 1', async () => {
  const { nextRound, roundPlace } = await import('./queue.ts');
  const emptied = nextRound(['a', 'b'], []);
  assert.deepEqual(emptied, []);
  const next = nextRound(emptied, ['w1', 'w2', 'w3', 'w4', 'w5', 'w6']);
  assert.deepEqual(next, ['w1', 'w2', 'w3', 'w4', 'w5', 'w6']);
  assert.equal(roundPlace(next, 'w1'), 1);
});
