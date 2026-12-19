// A question an edit makes is not one someone else answered (overnight plan of 13 December 2026, third chat: found by
// the two-calls journey of block 1). Two calls on one process: the first Save records its answer on a question it
// makes; the second Save leaves another matter with someone, also on a question it makes. Both get the next free id
// on the draft they read, so the second was refused as "answered a moment ago" by the first, about a different
// question. Only questions stored in the draft the person saw are checked, as the rule says. Made-up words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { closeQuestions, deferQuestion } from '../processModel/patch.ts';
import { answeredMeanwhile } from './meanwhile.ts';

const gold = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8')) as ProcessModel;

test('a question the edit makes is no clash with another question made meanwhile under the same id', () => {
  // The first Save: a new question about the match, answered.
  const made = deferQuestion(gold, { questionIds: [], owner: null, gap: { target: { kind: 'step', id: gold.steps[0]!.id, field: 'roleIds' }, question: 'Made up: who does the first step?' } }).model;
  const id = made.openQuestions.at(-1)!.id;
  const now = closeQuestions(made, { questionIds: [id], answer: 'Made up: the AP Clerk.' }).model;
  // The second Save, from the draft before it: another matter left with someone, on a question it makes.
  const leave = (m: ProcessModel) => deferQuestion(m, { questionIds: [], owner: 'Meera (made up)', gap: { target: { kind: 'meta', field: 'brief' }, question: 'Made up: is the work done today?' } });
  assert.equal(leave(gold).model.openQuestions.at(-1)!.id, id, 'both make the same id');
  assert.deepEqual(answeredMeanwhile(gold, now, leave), []);
});

test('a stored question answered meanwhile is still found', () => {
  const q = gold.openQuestions.find(x => x.status === 'open')!;
  const now = closeQuestions(gold, { questionIds: [q.id], answer: 'Made up: first.' }).model;
  assert.deepEqual(answeredMeanwhile(gold, now, m => closeQuestions(m, { questionIds: [q.id], answer: 'Made up: second.' })).map(x => x.id), [q.id]);
});
