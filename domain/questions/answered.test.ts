import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { validateModel } from '../processModel/validate.ts';
import { applyPatch } from '../processModel/jsonPatch.ts';
import { closeQuestions, deferQuestion, markAnswered, reopenQuestions, setBriefFact } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from './triage.ts';
import { buildAnswer, record } from './answer.ts';
import { answeredHow, answeredRecord, readByAi, stampAnswered, touchedQuestions, wordsHow } from './answered.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const AT = '2026-12-07T06:00:00.000Z';
const ME = 'u-1';
const q = (m: ProcessModel, id: string) => m.openQuestions.find(x => x.id === id)!;
const openId = (m: ProcessModel) => m.openQuestions.find(x => x.status === 'open')!.id;

test('an answer records who, when and how, in the same edit, and the patch replays to the same model', () => {
  const id = openId(gold);
  const r = stampAnswered(answeredHow(m => closeQuestions(m, { questionIds: [id], answer: 'By hand.' }), 'notes'), { by: ME, at: AT })(gold);
  assert.deepEqual([q(r.model, id).answeredBy, q(r.model, id).answeredAt, q(r.model, id).answeredHow], [ME, AT, 'notes']);
  assert.deepEqual(applyPatch(gold, r.patch), r.model);
  assert.ok(validateModel(r.model).valid);
  assert.deepEqual(answeredRecord(q(r.model, id)), { by: ME, at: AT, how: 'notes' });
});

test('through buildAnswer, a gap with no stored question gets the record on the question it adds', () => {
  const t = triage(gold, assessProcess(gold));
  const gap = t.items.find(i => i.questionIds.length === 0 && i.kind === 'role')!;
  const built = buildAnswer(gap, gold, { pick: gold.roles[0]!.id })!;
  const r = stampAnswered(answeredHow(built.op, 'typed'), { by: ME, at: AT })(gold);
  const added = r.model.openQuestions.at(-1)!;
  assert.equal(added.status, 'answered');
  assert.deepEqual(answeredRecord(added), { by: ME, at: AT, how: 'typed' });
});

test('left with someone: who, when and how it was left are kept (how since block 2 of 10 December 2026), shown as who and when; reopened: the record goes', () => {
  const id = openId(gold);
  const left = stampAnswered(answeredHow(m => deferQuestion(m, { questionIds: [id], owner: 'Priya' }), 'call'), { by: ME, at: AT })(gold).model;
  assert.deepEqual(answeredRecord(q(left, id)), { by: ME, at: AT, how: null }, 'the pack\'s "Questions answered" still shows who and when only');
  assert.equal(q(left, id).answeredHow, 'call', 'kept, so "Calls" can tie it to its call');
  assert.ok(validateModel(left).valid);
  const back = stampAnswered(m => reopenQuestions(m, { questionIds: [id] }), { by: ME, at: AT })(left);
  assert.equal(q(back.model, id).status, 'open');
  assert.deepEqual([q(back.model, id).answeredBy, q(back.model, id).answeredAt], [undefined, undefined]);
  assert.equal(answeredRecord(q(back.model, id)), null);
});

test('answered again: the newer record replaces the older one, and a field not given is taken off', () => {
  const id = openId(gold);
  const first = stampAnswered(answeredHow(m => closeQuestions(m, { questionIds: [id], answer: 'A.' }), 'call'), { by: ME, at: AT })(gold).model;
  const second = stampAnswered(m => closeQuestions(m, { questionIds: [id], answer: 'B.' }), { by: 'u-2', at: '2026-12-08T09:00:00.000Z' })(first).model;
  assert.deepEqual(answeredRecord(q(second, id)), { by: 'u-2', at: '2026-12-08T09:00:00.000Z', how: null });
});

test('an edit that answers nothing is left as it was; a question it did not touch keeps its record', () => {
  const id = openId(gold);
  const answered = stampAnswered(answeredHow(m => closeQuestions(m, { questionIds: [id], answer: 'A.' }), 'typed'), { by: ME, at: AT })(gold).model;
  const plain = (m: ProcessModel) => setBriefFact(m, { fact: 'doneToday', value: 'yes' });
  assert.deepEqual(stampAnswered(plain, { by: 'u-2', at: 'x' })(answered), plain(answered));
  assert.deepEqual(touchedQuestions(answered, plain(answered).model), { stamp: [], clear: [] });
});

test('never an email address; nobody known still records when and how', () => {
  const id = openId(gold);
  const r = stampAnswered(answeredHow(m => record({ questionIds: [id] } as never, 'Yes.')(m), 'spoken'), { by: 'priya@example.com', at: AT })(gold).model;
  assert.deepEqual(answeredRecord(q(r, id)), { by: null, at: AT, how: 'spoken' });
  assert.equal(JSON.stringify(r).includes('@example.com'), false);
});

test('the model check refuses a bad record', () => {
  const id = openId(closeQuestions(gold, { questionIds: [], answer: 'x' }).model);
  const m = closeQuestions(gold, { questionIds: [id], answer: 'x' }).model;
  const bad = (k: string, v: unknown) => { const c: any = JSON.parse(JSON.stringify(m)); q(c, id)[k as 'answeredBy'] = v as string; return validateModel(c).issues.filter(i => i.severity === 'error').map(i => i.code); };
  assert.deepEqual(bad('answeredBy', 'priya@example.com'), ['ANSWERED']);
  assert.deepEqual(bad('answeredBy', ' '), ['ANSWERED']);
  assert.deepEqual(bad('answeredAt', 'yesterday'), ['ANSWERED']);
  assert.deepEqual(bad('answeredHow', 'guessed'), ['ANSWERED']);
  assert.deepEqual(bad('answeredHow', 'found'), []);
  assert.throws(() => markAnswered(gold, { marks: [{ questionId: 'q-none', by: ME, at: AT }] }), /No question/);
});

test('how the words came, and what counts as read by AI', () => {
  assert.equal(wordsHow(true, false), 'spoken');
  assert.equal(wordsHow(true, true), 'spoken');
  assert.equal(wordsHow(false, true), 'notes');
  assert.equal(wordsHow(false, false), 'typed');
  assert.deepEqual((['typed', 'spoken', 'notes', 'call', 'source', 'found', null] as const).map(readByAi), [false, true, true, true, true, true, false]);
});
