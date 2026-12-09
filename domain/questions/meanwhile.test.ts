import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { closeQuestions, deferQuestion } from '../processModel/patch.ts';
import { answeredMeanwhile, meanwhileLine } from './meanwhile.ts';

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
  const line = meanwhileLine(taken.filter(q => q.id === q1.id).concat(taken.filter(q => q.id !== q1.id)));
  assert.match(line, /was left with Rahul in AP a moment ago, in another window or by someone else\. 1 more of the questions you answered were too\. Your answer was not saved, so the first one stands\.$/);
});

test('a question already closed when the person saw it is not a clash (they were changing it); an edit that throws is none', () => {
  const seen = answer([q1.id], 'Old.')(gold).model;
  const now = answer([q1.id], 'Newer.')(seen).model;
  assert.deepEqual(answeredMeanwhile(seen, now, answer([q1.id], 'Mine.')), []);
  assert.deepEqual(answeredMeanwhile(gold, now, () => { throw new Error('no'); }), []);
  assert.equal(meanwhileLine([]), '');
});
