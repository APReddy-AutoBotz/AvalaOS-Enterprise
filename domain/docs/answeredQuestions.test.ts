import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { closeQuestions, deferQuestion } from '../processModel/patch.ts';
import { answeredHow, stampAnswered } from '../questions/answered.ts';
import { DocBuilder, type DocTree } from './tree.ts';
import { answerParts, answeredRows, HOW_TRANSCRIPT, HOW_WORDS, howWords, questionsAnsweredSection } from './answeredQuestions.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const PRIYA = 'u-priya';
const open = (m: ProcessModel) => m.openQuestions.filter(q => q.status === 'open').map(q => q.id);

/** Three questions: one answered from call notes with the record, one answered before the record, one left with someone. */
function model(): ProcessModel {
  const [a, b, c] = open(gold);
  let m = stampAnswered(answeredHow(x => closeQuestions(x, { questionIds: [a!], answer: 'The AP lead (from ans-3: "Ravi in AP owns it end to end")' }), 'call'), { by: PRIYA, at: '2026-12-02T09:30:00.000Z' })(gold).model;
  m = closeQuestions(m, { questionIds: [b!], answer: 'Not applicable to this process.' }).model;
  m = stampAnswered(x => deferQuestion(x, { questionIds: [c!], owner: 'Meera' }), { by: PRIYA, at: '2026-12-03T10:00:00.000Z' })(m).model;
  return m;
}
const ctx = {
  person: (id: string | null) => (id === PRIYA ? { text: 'Priya Nair' } : { text: 'Not recorded', missing: true }),
  date: (iso: string | null) => (iso ? iso.slice(0, 10) : 'Not recorded'),
  source: (key: string) => (key === 'ans-3' ? 'Call notes by Priya Nair, 2 December 2026' : null),
};

test('an answer splits into its words, the quote and where the quote came from', () => {
  assert.deepEqual(answerParts('The AP lead (from ans-3: "Ravi owns it")'), { said: 'The AP lead', quote: 'Ravi owns it', from: 'ans-3' });
  assert.deepEqual(answerParts('Monthly (in their words: "about once a month")'), { said: 'Monthly', quote: 'about once a month', from: null });
  assert.deepEqual(answerParts('Ana. Covers for the buyer (from own-1: "Ana covers (when away)")'), { said: 'Ana. Covers for the buyer', quote: 'Ana covers (when away)', from: 'own-1' });
  assert.deepEqual(answerParts('Not applicable to this process.'), { said: 'Not applicable to this process.', quote: null, from: null });
  assert.deepEqual(answerParts(undefined), { said: '', quote: null, from: null });
});

test('answered: question, answer, who by name, when, how in words, and the words it was read from', () => {
  const [a] = open(gold);
  const q = gold.openQuestions.find(x => x.id === a)!.question;
  const r = answeredRows(model(), ctx);
  const row = r.answered.find(x => x[0]!.text === q)!.map(c => c.text);
  assert.deepEqual(row, [q, 'The AP lead', 'Priya Nair', '2026-12-02', HOW_WORDS.call, '“Ravi in AP owns it end to end” (Call notes by Priya Nair, 2 December 2026, ans-3)']);
});

test('an answer from before the record: Not recorded for who, when and how; listed after those with a time', () => {
  const r = answeredRows(model(), ctx);
  const old = r.answered.at(-1)!;
  assert.deepEqual(old.slice(1).map(c => [c.text, Boolean(c.missing)]), [['Not applicable to this process.', false], ['Not recorded', true], ['Not recorded', true], ['Not recorded', true], ['None', false]]);
  assert.equal(r.answered.length, gold.openQuestions.filter(q => q.status === 'answered').length + 2);
});

test('left with someone: with whom, who left it and when', () => {
  const [, , c] = open(gold);
  const r = answeredRows(model(), ctx);
  const q = gold.openQuestions.find(x => x.id === c)!.question;
  assert.deepEqual(r.left.find(x => x[0]!.text === q)!.map(x => x.text), [q, 'Meera', 'Priya Nair', '2026-12-03']);
  assert.equal(r.recorded, 2);
});

test('the section: its heading, the two tables, and an empty record says so', () => {
  const b = new DocBuilder();
  questionsAnsweredSection(b, '7', gold, ctx);
  const s = b.sections[0]!;
  assert.deepEqual([s.number, s.title], ['7', 'Questions answered']);
  const tables = s.blocks.filter(x => x.kind === 'table') as Extract<DocTree['sections'][0]['blocks'][0], { kind: 'table' }>[];
  assert.deepEqual(tables.map(t => t.caption), ['Answered', 'Left with someone']);
  assert.deepEqual(tables[0]!.columns, ['Question', 'Answer', 'Who', 'When', 'How', 'Words it was read from']);
  assert.ok(JSON.stringify(s).includes('Not recorded'));
});

test('never an email address, whatever the record holds', () => {
  const m: ProcessModel = JSON.parse(JSON.stringify(model()));
  m.openQuestions.find(q => q.answeredBy === PRIYA)!.answeredBy = 'priya@example.com';
  const named = answeredRows(m, { ...ctx, person: (id) => ({ text: id && !id.includes('@') ? id : 'Not recorded', missing: !id || id.includes('@') }) });
  assert.ok(!JSON.stringify(named).includes('@'));
});

test('an answer a call read from the meeting\'s transcript says so, not "call notes" (block 2 of 12 December 2026)', () => {
  const [a] = open(gold);
  const q = gold.openQuestions.find(x => x.id === a)!.question;
  const m = stampAnswered(answeredHow(x => closeQuestions(x, { questionIds: [a!], answer: 'Within two working days (from call-2: "buyers answer within two working days")' }), 'call'), { by: PRIYA, at: '2026-12-12T09:30:00.000Z' })(gold).model;
  const r = answeredRows(m, { ...ctx, source: (key: string) => (key === 'call-2' ? 'Made-up meeting transcript' : null) });
  const row = r.answered.find(x => x[0]!.text === q)!.map(c => c.text);
  assert.deepEqual(row, [q, 'Within two working days', 'Priya Nair', '2026-12-12', HOW_TRANSCRIPT, '“buyers answer within two working days” (Made-up meeting transcript, call-2)']);
  // Only a call's answer from a transcript: its notes, another source, or a transcript confirmed elsewhere keep their words.
  assert.equal(howWords('call', 'ans-3'), HOW_WORDS.call);
  assert.equal(howWords('call', null), HOW_WORDS.call);
  assert.equal(howWords('found', 'call-2'), HOW_WORDS.found);
  assert.equal(howWords('source', 'call-2'), HOW_WORDS.source);
  assert.equal(howWords('call', 'doc-call-2'), HOW_WORDS.call);
});
