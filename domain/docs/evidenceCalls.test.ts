// "Calls" in the evidence pack (readiness plan 3.3; tranche 2, owner, 7 December 2026, the short form).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { closeQuestions, deferQuestion } from '../processModel/patch.ts';
import { answeredHow, stampAnswered } from '../questions/answered.ts';
import { callFacts, callSourceFacts, callSummary, callNotesTitle, callTitle } from '../meeting/words.ts';
import { historyLine } from '../questions/answered.ts';
import { DocBuilder } from './tree.ts';
import { callBlocks, callsSection, CALLS_WORDS, type CallSourceRow } from './evidenceCalls.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const open = (m: ProcessModel) => m.openQuestions.filter(q => q.status === 'open').map(q => q.id);
const T1 = callNotesTitle('Priya Nair', { day: '2 December 2026', start: '09:00', end: '09:40' });
const T2 = callNotesTitle('Rao, Ana', { day: '3 December 2026', start: '23:50', end: '00:20' });
const AT1 = '2026-12-02T09:41:00.000Z', AT2 = '2026-12-03T18:51:00.000Z';
const sources: CallSourceRow[] = [
  { key: 'ans-4', title: T2, createdAt: '2026-12-03T18:51:00Z', archived: true },
  { key: 'ans-3', title: T1, createdAt: '2026-12-02T09:41:00Z', archived: false },
  { key: 'S1', title: 'Discovery call', createdAt: '2026-11-12T08:00:00Z', archived: false },
  // An uploaded file named like a call's notes is not a call: only an answering session's notes are.
  { key: 'doc-2', title: callNotesTitle('Someone', { day: '1 December 2026', start: '10:00', end: '10:30' }), createdAt: '2026-12-01T10:30:00Z', archived: false },
];

/** Two calls saved with the record (3.1); one answer before it; one answer typed later. */
function model(): ProcessModel {
  const q = open(gold);
  const call = (ids: string[], answer: (i: number) => string, at: string, by = 'u-priya') =>
    (m: ProcessModel) => ids.reduce((x, id, i) => stampAnswered(answeredHow(y => closeQuestions(y, { questionIds: [id], answer: answer(i) }), 'call'), { by, at })(x).model, m);
  let m = gold;
  // Call 1: two quoted answers, one picked choice with no quote, one question left with someone, all at one time.
  m = call([q[0]!, q[1]!], i => `Answer ${i} (from ans-3: "note ${i}")`, AT1)(m);
  m = call([q[2]!], () => 'Monthly', AT1)(m);
  m = stampAnswered(x => deferQuestion(x, { questionIds: [q[3]!], owner: 'Meera' }), { by: 'u-priya', at: AT1 })(m).model;
  // Call 2: one quoted answer and one picked choice.
  m = call([q[4]!], () => 'Ravi (from ans-4: "Ravi owns it")', AT2, 'u-ana')(m);
  m = call([q[5]!], () => 'Yes', AT2, 'u-ana')(m);
  // A call's answer whose time matches no call's quoted answers, with two calls: it cannot be tied.
  m = call([q[6]!], () => 'Weekly', '2026-12-04T08:00:00.000Z')(m);
  // Answered from call 1's notes before the record was kept (no who, when or how): tied by its quote.
  m = closeQuestions(m, { questionIds: [q[7]!], answer: 'Two people (from ans-3: "two of us")' }).model;
  // Typed later, quoting call 1's notes: not the call's.
  m = stampAnswered(answeredHow(x => closeQuestions(x, { questionIds: [q[8]!], answer: 'SAP (from ans-3: "in SAP")' }), 'typed'), { by: 'u-ana', at: '2026-12-05T10:00:00.000Z' })(m).model;
  return m;
}

const lineOf = (title: string, answers: number, left: number, facts?: string) =>
  ({ summary: historyLine(callSummary('2 December 2026', { answers, kept: 1, left, wanted: 1 }, { notes: title, facts }), ['Who owns this process as a whole?'], 'call') });

test('each call is tied to what it recorded: by its quote, else by the time it shares with its other answers', () => {
  const { calls, untied } = callBlocks(model(), sources, [lineOf(T1, 3, 1, callFacts(30, ['business', 'it']))]);
  assert.deepEqual(calls.map(c => c.key), ['ans-3', 'ans-4']);
  const [one, two] = calls;
  assert.deepEqual({ answered: one!.answered, left: one!.left, by: one!.by, minutes: one!.minutes }, { answered: 4, left: 1, by: 'Priya Nair', minutes: 40 });
  assert.deepEqual({ answered: two!.answered, left: two!.left, by: two!.by, minutes: two!.minutes, archived: two!.archived }, { answered: 2, left: 0, by: 'Rao, Ana', minutes: 30, archived: true });
  assert.equal(untied, 1);
  // History's line, found by the notes' title inside it.
  assert.equal(one!.line?.facts, callFacts(30, ['business', 'it']));
  assert.equal(two!.line, null);
});

test('with one call, a call\'s answer that quotes no note is that call\'s', () => {
  const q = open(gold);
  const m = stampAnswered(answeredHow(x => closeQuestions(x, { questionIds: [q[0]!], answer: 'Monthly' }), 'call'), { by: 'u-priya', at: AT1 })(gold).model;
  const { calls, untied } = callBlocks(m, [sources[1]!], []);
  assert.equal(calls[0]!.answered, 1);
  assert.equal(untied, 0);
});

test('a call that only left a question with someone has no time to tie by: the count is not told, never 0', () => {
  // The review chat's case (8 December 2026): one call, the question left at the Save's time, no answer quoting ans-3.
  const q = open(gold);
  const m = stampAnswered(x => deferQuestion(x, { questionIds: [q[0]!], owner: 'Meera' }), { by: 'u-priya', at: AT1 })(gold).model;
  const history = [lineOf(T1, 0, 1)];
  const { calls } = callBlocks(m, [sources[1]!], history);
  assert.equal(calls[0]!.line?.left, 1);
  assert.equal(calls[0]!.left, null);
  // Nothing in the record could be this call's answer, so that count is told.
  assert.equal(calls[0]!.answered, 0);
  const b = new DocBuilder();
  callsSection(b, '8', '7', m, [sources[1]!], history);
  const rows = Object.fromEntries((b.sections[0]!.blocks.find(x => x.kind === 'keyValue') as any).rows.map((r: any) => [r.key, r.value]));
  assert.deepEqual(rows['Left with someone on this call, as the record stands'], { text: CALLS_WORDS.notTold, missing: true });
  assert.deepEqual(rows['Answered on this call, as the record stands'], { text: '0' });
});

test('the earlier of two calls with no quoted answer: what rests only on a time is not told; the later call keeps its counts', () => {
  const q = open(gold);
  const at = (id: string, answer: string, when: string) => (m: ProcessModel) =>
    stampAnswered(answeredHow(x => closeQuestions(x, { questionIds: [id], answer }), 'call'), { by: 'u-priya', at: when })(m).model;
  let m = gold;
  // Call 1 (ans-3): a picked choice and a question left with someone, at its Save's time; nothing quotes ans-3.
  m = at(q[0]!, 'Monthly', AT1)(m);
  m = stampAnswered(x => deferQuestion(x, { questionIds: [q[1]!], owner: 'Meera' }), { by: 'u-priya', at: AT1 })(m).model;
  // Call 2 (ans-4): one quoted answer.
  m = at(q[2]!, 'Ravi (from ans-4: "Ravi owns it")', AT2)(m);
  const { calls, untied } = callBlocks(m, sources, [lineOf(T1, 1, 1)]);
  const [one, two] = calls;
  assert.deepEqual({ answered: one!.answered, left: one!.left }, { answered: null, left: null });
  assert.deepEqual({ answered: two!.answered, left: two!.left }, { answered: 1, left: 0 });
  assert.equal(untied, 1);
});

test('the section: one block per call with its facts and counts, pointing to "Questions answered"', () => {
  const b = new DocBuilder();
  callsSection(b, '8', '7', model(), sources, [lineOf(T1, 3, 1, callFacts(30, ['business', 'it']))]);
  const [s] = b.sections;
  assert.equal(s!.title, 'Calls');
  assert.equal(s!.id, 's-8');
  const text = JSON.stringify(s);
  assert.ok(text.includes('section 7'));
  const blocks = s!.blocks.filter(x => x.kind === 'keyValue') as any[];
  assert.deepEqual(blocks.map(x => x.caption), [T1, T2]);
  const rows = (i: number) => Object.fromEntries(blocks[i].rows.map((r: any) => [r.key, r.value.text]));
  assert.deepEqual(rows(0), {
    When: '2 December 2026, 09:00 to 09:40 (40 minutes)',
    'Saved by': 'Priya Nair',
    Notes: 'ans-3',
    'Planned, and who took part': callFacts(30, ['business', 'it']),
    'Recorded at Save': '3 answers, 1 question kept open, 1 left with someone, 1 change wanted kept',
    'Answered on this call, as the record stands': '4',
    'Left with someone on this call, as the record stands': '1',
    // Save said 3, the record shows 4 (one answered from the call's notes before the record kept how): said in words.
    'Why the two answer counts differ': CALLS_WORDS.differ(3, 4),
  });
  assert.equal(rows(1)['Saved by'], 'Rao, Ana');
  assert.equal(rows(1).Notes, 'ans-4, archived');
  assert.equal(rows(1)['Planned, and who took part'], 'Not recorded');
  assert.equal(rows(1)['Recorded at Save'], 'Not recorded');
  assert.ok(s!.blocks.some(x => x.kind === 'paragraph' && x.text === CALLS_WORDS.untied(1)));
  // No email address, and no person's id, reaches the section.
  assert.ok(!/@|u-priya|u-ana/.test(text));
});

test('no call: the section says so, so later sections keep their numbers', () => {
  const b = new DocBuilder();
  callsSection(b, '5', '4', gold, [sources[2]!], undefined);
  assert.equal(b.sections[0]!.title, 'Calls');
  assert.deepEqual(b.sections[0]!.blocks.map(x => (x as any).text), [CALLS_WORDS.none]);
});

test('History not loaded: the call is listed and only what History holds says "Not recorded"', () => {
  const { calls } = callBlocks(model(), sources, undefined);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.line, null);
  assert.equal(calls[0]!.answered, 4);
});

// Night 2: two calls saved within the same minute carry the same title, and History's line names the notes by it.
test('two calls with one title: a Save that recorded nothing never takes the other\'s line; two lines that differ go to neither', () => {
  const T = callNotesTitle('Priya Nair', { day: '9 December 2026', start: '17:48', end: '17:48' });
  const first: CallSourceRow = { key: 'ans-1', title: T, createdAt: '2026-12-09T17:48:10Z', archived: false, fileName: callSourceFacts(callFacts(30, ['business']), false) };
  const nothing: CallSourceRow = { key: 'ans-2', title: T, createdAt: '2026-12-09T17:48:40Z', archived: false, fileName: callSourceFacts(callFacts(45, ['it']), true) };
  const one = callBlocks(gold, [first, nothing], [lineOf(T, 1, 0)]).calls;
  assert.equal(one[0]!.line?.answers, 1);
  assert.equal(one[1]!.line, null);
  assert.equal(one[1]!.nothingRecorded, true);
  const second: CallSourceRow = { ...nothing, fileName: callSourceFacts(callFacts(45, ['it']), false) };
  const both = callBlocks(gold, [first, second], [lineOf(T, 1, 0), lineOf(T, 2, 0)]).calls;
  assert.deepEqual(both.map(c => c.line), [null, null], 'either line could be either call\'s');
  // Lines that say the same are that one record, whichever call wrote it.
  assert.deepEqual(callBlocks(gold, [first, second], [lineOf(T, 1, 0), lineOf(T, 1, 0)]).calls.map(c => c.line?.answers), [1, 1]);
});

// Block 2 of 10 December 2026: a question a call left with someone keeps how it was left, so with one call it is that
// call's, even when the call answered nothing to tie it by time. One left before "how" was kept is still not told.
test('a question left with someone by a call is that call\'s; one with no "how" still cannot be told', async () => {
  const { answeredHow: how } = await import('../questions/answered.ts');
  const q = open(gold);
  const onCall = stampAnswered(how(x => deferQuestion(x, { questionIds: [q[0]!], owner: 'Meera' }), 'call'), { by: 'u-priya', at: AT1 })(gold).model;
  const tied = callBlocks(onCall, [sources[1]!], [lineOf(T1, 0, 1)]).calls[0]!;
  assert.equal(tied.left, 1);
  assert.equal(tied.answered, 0);
  const before = stampAnswered(x => deferQuestion(x, { questionIds: [q[0]!], owner: 'Meera' }), { by: 'u-priya', at: AT1 })(gold).model;
  assert.equal(callBlocks(before, [sources[1]!], [lineOf(T1, 0, 1)]).calls[0]!.left, null);
  // With two calls and nothing to tie it by time, it is not guessed.
  assert.equal(callBlocks(onCall, sources, [lineOf(T1, 0, 1)]).calls.find(c => c.key === 'ans-3')!.left, null);
});

// ------------------------------------------------- a call asked without notes (block 3 of 12 December 2026's second pass)

test('a call asked without notes is listed from History\'s line: its answers from the meeting\'s transcript and what it left with someone are its own', () => {
  const q = open(gold);
  const AT = '2026-12-12T09:31:00.000Z';
  const asked = callTitle('Asha Rao', { day: '12 December 2026', start: '09:00', end: '09:30' });
  let m = stampAnswered(answeredHow(y => closeQuestions(y, { questionIds: [q[0]!], answer: 'Within two working days (from call-2: "within two working days")' }), 'call'), { by: 'u-asha', at: AT })(gold).model;
  m = stampAnswered(answeredHow(y => deferQuestion(y, { questionIds: [q[1]!], owner: 'Meera' }), 'call'), { by: 'u-asha', at: AT })(m).model;
  const line = callSummary('12 December 2026', { answers: 1, kept: 0, left: 1 }, { facts: callFacts(30, ['business']), asked, transcript: 'call-2' });
  const history = [{ summary: `${line} · Answered from the meeting's transcript: ${gold.openQuestions.find(x => x.id === q[0])!.question}` }];
  const rows: CallSourceRow[] = [{ key: 'call-2', title: 'Made-up meeting transcript', createdAt: AT, archived: false }];
  const { calls, untied } = callBlocks(m, rows, history);
  assert.equal(untied, 0);
  assert.equal(calls.length, 1);
  assert.deepEqual({ ...calls[0], line: null }, {
    key: 'call-2', title: asked, archived: false, by: 'Asha Rao', day: '12 December 2026', start: '09:00', end: '09:30', minutes: 30,
    line: null, facts: '30 minutes planned, with Process owner or SME', nothingRecorded: false, answered: 1, left: 1, askedOnly: true, transcript: 'call-2',
  });
  // The section: its block, its notes "None", and the line saying how such a call is listed.
  const b = new DocBuilder();
  callsSection(b, '8', '7', m, rows, history);
  const text = JSON.stringify(b.sections);
  assert.ok(text.includes(JSON.stringify(CALLS_WORDS.askedIntro).slice(1, -1)));
  assert.ok(text.includes(CALLS_WORDS.askedNotes('call-2')));
  assert.ok(!text.includes(CALLS_WORDS.none));
});

test('a call asked without notes beside a call with notes: each keeps its own, in the order they were held; a notes call names its transcript', () => {
  const q = open(gold);
  const AT1 = '2026-12-11T10:31:00.000Z', AT2 = '2026-12-12T09:31:00.000Z';
  const notesTitle = callNotesTitle('Priya Nair', { day: '11 December 2026', start: '10:00', end: '10:30' });
  const asked = callTitle('Asha Rao', { day: '12 December 2026', start: '09:00', end: '09:30' });
  const stamp = (m: ProcessModel, id: string, answer: string, at: string) => stampAnswered(answeredHow(y => closeQuestions(y, { questionIds: [id], answer }), 'call'), { by: 'u', at })(m).model;
  let m = stamp(gold, q[0]!, 'A (from ans-1: "a")', AT1);
  m = stamp(m, q[1]!, 'B (from call-1: "b")', AT1);
  m = stamp(m, q[2]!, 'C (from call-2: "c")', AT2);
  const history = [
    { summary: callSummary('12 December 2026', { answers: 1, kept: 0, left: 0 }, { asked, transcript: 'call-2' }) },
    { summary: callSummary('11 December 2026', { answers: 2, kept: 0, left: 0 }, { notes: notesTitle, transcript: 'call-1' }) },
  ];
  const rows: CallSourceRow[] = [
    { key: 'ans-1', title: notesTitle, createdAt: AT1, archived: false },
    { key: 'call-1', title: 'Made-up transcript one', createdAt: AT1, archived: false },
    { key: 'call-2', title: 'Made-up transcript two', createdAt: AT2, archived: true },
  ];
  const { calls } = callBlocks(m, rows, history);
  assert.deepEqual(calls.map(c => [c.title, c.answered, c.transcript ?? null, Boolean(c.askedOnly), c.archived]), [
    [notesTitle, 2, 'call-1', false, false],
    [asked, 1, 'call-2', true, true],
  ]);
  const b = new DocBuilder();
  callsSection(b, '8', '7', m, rows, history);
  const text = JSON.stringify(b.sections);
  assert.ok(text.includes('Meeting transcript'));
  assert.ok(text.includes(`${CALLS_WORDS.askedNotes('call-2')}, archived`));
});

test('a call\'s History line from before this change reads and lists as it did', () => {
  // No asked call: no new line, no new row; a transcript added after Save names no call of its own.
  const b = new DocBuilder();
  callsSection(b, '8', '7', model(), sources, [{ summary: callSummary('12 December 2026', { answers: 1, kept: 0, left: 0 }, { transcript: 'call-9' }) }]);
  const text = JSON.stringify(b.sections);
  assert.ok(!text.includes(JSON.stringify(CALLS_WORDS.askedIntro).slice(1, -1)));
  assert.ok(!text.includes('Meeting transcript'));
});
