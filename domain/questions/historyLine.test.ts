import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { closeQuestions, deferQuestion, setBriefFact } from '../processModel/patch.ts';
import { answeredIn, historyLine } from './answered.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const Q = 'Who owns this process as a whole?';

test('one question: the screen\'s "Answered: …" names how', () => {
  assert.equal(historyLine(`Answered: ${Q}`, [Q], 'call'), `Answered from call notes: ${Q}`);
  assert.equal(historyLine(`Answered: ${Q}`, [Q], 'spoken'), `Answered by voice: ${Q}`);
  assert.equal(historyLine(`Answered: ${Q}`, [Q], 'typed'), `Answered: ${Q}`);
  assert.equal(historyLine(`Answered: ${Q}`, [Q]), `Answered: ${Q}`);
});

test('several: named, at most three, with the notes\' source kept', () => {
  const qs = ['A?', 'B?', 'C?', 'D?', 'E?'];
  assert.equal(historyLine('Answered 5 questions (ans-3)', qs, 'notes'), 'Answered from notes (ans-3): A?; B?; C? and 2 more');
  assert.equal(historyLine('Answered 2 questions (ans-3)', qs.slice(0, 2), 'notes'), 'Answered from notes (ans-3): A?; B?');
});

test('a line that says more is kept, then how and the questions follow; one that names them already is left alone', () => {
  assert.equal(historyLine('Call notes saved: 2 answers, 1 left with Meera', ['A?', 'B?'], 'call'), 'Call notes saved: 2 answers, 1 left with Meera · Answered from call notes: A?; B?');
  assert.equal(historyLine(`Suggested by Ask Avala from SOP; confirmed: ${Q}`, [Q], 'source'), `Suggested by Ask Avala from SOP; confirmed: ${Q}`);
  assert.equal(historyLine(`Answered: ${Q} (role AP lead added)`, [Q], 'typed'), `Answered: ${Q} (role AP lead added)`);
  assert.equal(historyLine(`Answered: ${Q} (role AP lead added)`, [Q], 'call'), `Answered from call notes: ${Q} (role AP lead added)`);
});

test('nothing answered: the line is as the screen wrote it; long lines fit what the record keeps', () => {
  assert.equal(historyLine(`Set aside for Meera: ${Q}`, [], 'typed'), `Set aside for Meera: ${Q}`);
  const long = historyLine('Answered 3 questions', ['x'.repeat(300), 'y'.repeat(300), 'z'], 'notes');
  assert.equal(long.length, 500);
  assert.ok(long.endsWith('…'));
});

test('answeredIn: what an edit answered, not what it left with someone or did not touch', () => {
  const [a, b] = gold.openQuestions.filter(q => q.status === 'open');
  const m1 = closeQuestions(gold, { questionIds: [a!.id], answer: 'Yes.' }).model;
  assert.deepEqual(answeredIn(gold, m1), [a!.question]);
  assert.deepEqual(answeredIn(m1, deferQuestion(m1, { questionIds: [b!.id], owner: 'Meera' }).model), []);
  assert.deepEqual(answeredIn(m1, setBriefFact(m1, { fact: 'doneToday', value: 'yes' }).model), []);
});
