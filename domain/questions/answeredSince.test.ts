import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { closeQuestions, deferQuestion } from '../processModel/patch.ts';
import { answeredHow, stampAnswered } from './answered.ts';
import { answeredSince, answeredSinceLine } from './answeredSince.ts';
import { answeredSectionId } from '../docs/answeredQuestions.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const open = gold.openQuestions.filter(q => q.status === 'open').map(q => q.id);
const answer = (m: ProcessModel, id: string, how: 'typed' | 'notes' | 'call' | null, text = 'Yes.') => {
  const op = (x: ProcessModel) => closeQuestions(x, { questionIds: [id], answer: text });
  return stampAnswered(how ? answeredHow(op, how) : op, { by: 'u-1', at: '2026-12-07T06:00:00.000Z' })(m).model;
};

test('answered since the version before: new answers and changed ones, with how many the AI read', () => {
  const v1 = answer(gold, open[0]!, 'typed');
  let now = answer(v1, open[1]!, 'notes');
  now = answer(now, open[2]!, 'call');
  now = answer(now, open[3]!, 'typed');
  now = answer(now, open[0]!, 'typed', 'No, by hand.');                 // answered again, differently: counts
  now = deferQuestion(now, { questionIds: [open[4]!], owner: 'Meera' }).model; // left with someone: does not
  assert.deepEqual(answeredSince(v1, now, 1), { version: 1, answered: 4, readByAi: 2, howUnknown: 0 });
  assert.equal(answeredSinceLine(answeredSince(v1, now, 1)), '4 questions answered since version 1, 2 of them read by AI.');
});

test('one, none, and how not recorded', () => {
  const one = answer(gold, open[0]!, 'notes');
  assert.equal(answeredSinceLine(answeredSince(gold, one, 2)), '1 question answered since version 2; it was read by AI.');
  assert.equal(answeredSinceLine(answeredSince(gold, answer(gold, open[0]!, 'typed'), 2)), '1 question answered since version 2; it was not read by AI.');
  assert.equal(answeredSinceLine(answeredSince(gold, answer(gold, open[0]!, null), 2)), '1 question answered since version 2; how is not recorded.');
  assert.equal(answeredSinceLine(answeredSince(one, one, 3)), 'No question was answered since version 3.');
  const two = answer(answer(gold, open[0]!, null), open[1]!, 'call');
  assert.equal(answeredSinceLine(answeredSince(gold, two, 1)), '2 questions answered since version 1, 1 of them read by AI. How 1 of them was answered is not recorded.');
});

test('no version before, or its record not read: nothing is said', () => {
  assert.equal(answeredSince(null, gold, 1), null);
  assert.equal(answeredSinceLine(null), null);
});

test('the link goes to the pack\'s section', () => {
  assert.equal(answeredSectionId(false), 's-7');
  assert.equal(answeredSectionId(true), 's-4');
});

test('the link says "it" for one question and "them" for more', async () => {
  const { answeredLinkWords } = await import('./answeredSince.ts');
  assert.equal(answeredLinkWords({ version: 1, answered: 1, readByAi: 0, howUnknown: 0 }), 'See it in the evidence pack');
  assert.equal(answeredLinkWords({ version: 1, answered: 3, readByAi: 1, howUnknown: 0 }), 'See them in the evidence pack');
  assert.equal(answeredLinkWords(null), 'See them in the evidence pack');
});
