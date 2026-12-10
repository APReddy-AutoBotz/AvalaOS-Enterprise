import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { closeQuestions, deferQuestion } from '../processModel/patch.ts';
import { answeredMeanwhile, answeringCount, meanwhileLine } from './meanwhile.ts';

const gold = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8')) as ProcessModel;
const open = gold.openQuestions.filter(q => q.status === 'open');
const [q1, q2] = [open[0]!, open[1]!];
const answer = (ids: string[], words: string) => (m: ProcessModel) => closeQuestions(m, { questionIds: ids, answer: words });

test('a question someone else answered since is found: the second answer is not written over the first', () => {
  const now = answer([q1.id], 'The AP lead, Priya.')(gold).model;
  const taken = answeredMeanwhile(gold, now, answer([q1.id], 'Ruth in finance.'));
  assert.deepEqual(taken.map(q => [q.id, q.answer]), [[q1.id, 'The AP lead, Priya.']]);
  assert.equal(meanwhileLine(taken), `"${q1.question}" was answered a moment ago, in another window or by someone else: "The AP lead, Priya". Your answer was not saved, so the first one stands.`);
});

test('another question answered since is no clash; nor is an edit that answers nothing', () => {
  const now = answer([q2.id], 'Weekly.')(gold).model;
  assert.deepEqual(answeredMeanwhile(gold, now, answer([q1.id], 'Ruth.')), []);
  assert.deepEqual(answeredMeanwhile(gold, now, m => ({ model: m, patch: [] })), []);
});

test('set aside with someone since counts too, and says with whom; several are counted', () => {
  const now = deferQuestion(answer([q2.id], 'Weekly.')(gold).model, { questionIds: [q1.id], owner: 'Rahul in AP' }).model;
  const taken = answeredMeanwhile(gold, now, answer([q1.id, q2.id], 'Both, from my notes.'));
  assert.deepEqual(taken.map(q => q.id).sort(), [q1.id, q2.id].sort());
  const line = meanwhileLine(taken.filter(q => q.id === q1.id).concat(taken.filter(q => q.id !== q1.id)), answeringCount(gold, answer([q1.id, q2.id], 'Both, from my notes.')));
  // Every answer saved together was taken: none is left to save again, and "one more ... was" (review of 10 December
  // 2026: it read "1 more of the questions you answered were too" and "The others are still here to save again").
  assert.match(line, /was left with Rahul in AP a moment ago, in another window or by someone else\. One more of the questions you answered was too\. None of the 2 answers you saved together was saved, so the answers given first stand\.$/);
  assert.doesNotMatch(line, /still here|1 more/);
});

test('a question already closed when the person saw it is not a clash (they were changing it); an edit that throws is none', () => {
  const seen = answer([q1.id], 'Old.')(gold).model;
  const now = answer([q1.id], 'Newer.')(seen).model;
  assert.deepEqual(answeredMeanwhile(seen, now, answer([q1.id], 'Mine.')), []);
  assert.deepEqual(answeredMeanwhile(gold, now, () => { throw new Error('no'); }), []);
  assert.equal(meanwhileLine([]), '');
});

test('a save of several answers that clashes on one says none of them was saved, and how many', () => {
  // Review of 10 December 2026: "Answer several" saves all ticked answers in one edit, so when one was answered
  // meanwhile none is saved. The line says so; with one answer it reads as before. Fails if the count is dropped.
  const now = answer([q1.id], 'The AP lead, Priya.')(gold).model;
  const several = answer([q1.id, q2.id], 'Both, from my notes.');
  assert.equal(answeringCount(gold, several), 2);
  assert.equal(answeringCount(gold, answer([q1.id], 'Ruth.')), 1);
  assert.equal(answeringCount(gold, () => { throw new Error('no'); }), 1);
  const line = meanwhileLine(answeredMeanwhile(gold, now, several), answeringCount(gold, several));
  assert.equal(line, `"${q1.question}" was answered a moment ago, in another window or by someone else: "The AP lead, Priya". None of the 2 answers you saved together was saved, so the first one stands. The other one is still here to save again.`);
  assert.doesNotMatch(line, /Your answer was not saved/);
});

test('three answers saved together: two taken leaves one to save again, one taken leaves two', () => {
  const qs = gold.openQuestions.filter(q => q.status === 'open').slice(0, 3);
  assert.equal(qs.length, 3);
  const all = answer(qs.map(q => q.id), 'From my notes.');
  assert.equal(answeringCount(gold, all), 3);
  const twoTaken = answer([qs[0].id, qs[1].id], 'Earlier.')(gold).model;
  assert.match(meanwhileLine(answeredMeanwhile(gold, twoTaken, all), 3), /One more of the questions you answered was too\. None of the 3 answers you saved together was saved, so the answers given first stand\. The other one is still here to save again\.$/);
  const oneTaken = answer([qs[0].id], 'Earlier.')(gold).model;
  assert.match(meanwhileLine(answeredMeanwhile(gold, oneTaken, all), 3), /\. None of the 3 answers you saved together was saved, so the first one stands\. The other 2 are still here to save again\.$/);
});
