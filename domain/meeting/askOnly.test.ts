// "Ask only", and the meeting's transcript afterwards (plan `claude/plan-12-to-13-dec.md`, third chat, block 1). Every
// transcript here is made up for Avala OS, on the made-up AP invoice record of the eval corpus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import type { IngestSegment, ParseResult } from '../ingest/segment.ts';
import { errorsOf, validateModel } from '../processModel/validate.ts';
import { addQuestion } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from '../questions/triage.ts';
import { parseVtt } from '../ingest/parsers/text.ts';
import { LIMITS } from '../ai/gateway.ts';
import { personsWords } from '../ai/keepFromAi.ts';
import { buildBriefing } from './briefing.ts';
import { addNote, mergeCalls, newCall, readCall, unfinishedLine, type CallState, type CallTranscript } from './kept.ts';
import { answerKey, markAsked, nextQuestion, panelLine, readingDue, skipQuestion, prepareEnd, endQuestions, READING_LIMITS } from './panel.ts';
import { buildReview, callEdit, transcriptTail } from './review.ts';
import { answeredIn, historyLine, HOW_HISTORY } from '../questions/answered.ts';
import { saveCall, type TranscriptSource } from './save.ts';
import { callMeasure } from './measure.ts';
import {
  afterSaveCall, applyTranscript, askOnlyOpening, dropTranscript, prepareTranscript, transcriptAnswered, transcriptEstimate, transcriptFromFile,
  transcriptLines, transcriptText, TRANSCRIPT_LIMITS,
} from './transcript.ts';
import { CALL_WORDS as W, callSummary, callTitle, clock, day, readCallSummary } from './words.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const at = (min: number) => new Date(Date.UTC(2026, 11, 12, 9, min)).toISOString();

/** The record with 40 more made-up open questions, so the transcript is read in more than one request. */
function withMore(m: ProcessModel, n = 40): ProcessModel {
  let out = m;
  for (let i = 1; i <= n; i++) out = addQuestion(out, { target: { kind: 'meta', field: 'flow' }, question: `Made up for Avala OS: question ${i} about the invoices?` }).model;
  return out;
}

function setUp(m = withMore(gold)) {
  const a = assessProcess(m);
  const t = triage(m, a);
  const b = buildBriefing({ model: m, assessment: a, asksPurpose: true, attendees: [{ kind: 'business' }, { kind: 'it' }, { kind: 'finance' }], minutes: 30, sources: 1, triage: t });
  return { m, t, list: [...b.forCall, ...b.ifTime] };
}

const VTT = [
  'WEBVTT', '',
  '00:00:05.000 --> 00:00:09.000', '<v Priya Shah>Made up for Avala OS: good morning, shall we start with the price check?', '',
  '00:01:10.000 --> 00:01:20.000', '<v Ravi Kumar>Made up for Avala OS: the tolerance we follow is the policy one, two percent or five thousand rupees.', '',
  '00:02:30.000 --> 00:02:40.000', '<v Priya Shah>Made up for Avala OS: and about nine thousand invoices come in each month.', '',
].join('\n');
const vtt = (): ParseResult => ({ status: 'ok', format: 'vtt', segments: parseVtt(VTT, 'transcript'), warnings: [] });
const file = (name = 'Made-up call transcript.vtt', size = VTT.length) => ({ name, size });
/** The transcript taken from a file; fails the test when it was refused. */
function taken(r: ReturnType<typeof transcriptFromFile>): CallTranscript {
  if ('refused' in r) throw new Error(`refused: ${r.refused}`);
  return r;
}

/** A call run "Ask only": two questions asked, one skipped, one left with someone. */
function askOnlyCall() {
  const x = setUp();
  let s = newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }, { kind: 'it' }, { kind: 'finance' }], minutes: 30, askOnly: true });
  const first = nextQuestion(s, x.list, x.t, at(1))!;
  s = markAsked(s, first, at(2));
  const second = nextQuestion(s, x.list, x.t, at(3))!;
  s = markAsked(s, second, at(4));
  const third = nextQuestion(s, x.list, x.t, at(5))!;
  s = skipQuestion(s, third.card.key, at(6));
  return { ...x, s: { ...s, endedAt: at(30) } as CallState, first, second, third };
}

test('Ask only: the list\'s order, no reading at any time, no line, and it is kept with the call and across two tabs', () => {
  const x = setUp();
  const notes = newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }], minutes: 30 });
  const ask = newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }], minutes: 30, askOnly: true });
  assert.equal(notes.askOnly, undefined);
  assert.equal(ask.askOnly, true);
  // The first question is the list's own first, never held back for a reading.
  assert.equal(nextQuestion(ask, x.list, x.t, at(1))?.card.key, x.list[0]!.card.key);
  assert.equal(panelLine(ask, x.list, x.t, at(1)), null, 'no line: the order is the analyst\'s own choice');
  assert.equal(panelLine(ask, x.list, x.t, at(1), 'kept'), null, 'not even the kept line, which speaks of notes');
  // No reading, even asked for, even with words on the call (a call kept in another tab cannot add a note, but the
  // rule does not rest on that): the same note on a call with notes is due.
  const note = { id: 'n1', at: at(2), text: 'Made up for Avala OS: about nine thousand a month.' };
  assert.equal(readingDue(addNote(notes, note) as CallState, at(10), true, { list: x.list, triage: x.t }), true);
  assert.equal(readingDue(addNote(ask, note) as CallState, at(10), true, { list: x.list, triage: x.t }), false, 'no reading in an Ask only call');
  // Kept on the device and read back; two tabs keep it.
  const back = readCall(JSON.parse(JSON.stringify(ask)), 'p-1')!;
  assert.equal(back.askOnly, true);
  assert.equal(mergeCalls(notes, { ...ask, changedAt: at(1) }).askOnly, true);
  assert.equal(readCall({ ...JSON.parse(JSON.stringify(ask)), askOnly: 'yes' }, 'p-1')!.askOnly, undefined, 'anything but true is not Ask only');
});

test('a transcript file is taken as it is read; a Word file only when it reads as a transcript; anything else is refused with plain words', () => {
  const t = taken(transcriptFromFile(file(), vtt(), at(31)));
  assert.equal(t.format, 'vtt');
  assert.equal(t.kind, 'Meeting transcript');
  assert.equal(t.title, 'Made up call transcript');
  assert.equal(transcriptLines(t).length, 3);
  assert.deepEqual(transcriptLines(t).map(l => [l.id, l.label, l.speaker]), [['t:1', '00:00:05', 'Priya Shah'], ['t:2', '00:01:10', 'Ravi Kumar'], ['t:3', '00:02:30', 'Priya Shah']]);

  // A Word file shaped as Teams saves a transcript: read as one, kept as a Word file.
  const para = (text: string, i: number): IngestSegment => ({ id: `transcript:${i + 1}`, sourceId: 'transcript', kind: 'paragraph', text, locator: { lineStart: i + 1 } });
  const turns = ['Priya Shah 0:05', 'Made up for Avala OS: shall we start?', 'Ravi Kumar 0:20', 'Made up for Avala OS: the tolerance is two percent.', 'Priya Shah 0:40', 'Made up for Avala OS: thank you.'];
  const word = taken(transcriptFromFile(file('Made-up call.docx'), { status: 'ok', format: 'docx', segments: turns.map(para), warnings: [] }, at(31)));
  assert.equal(word.format, 'docx');
  assert.equal(word.kind, 'Meeting transcript');
  assert.equal(transcriptLines(word)[1]!.speaker, 'Ravi Kumar');
  const doc = transcriptFromFile(file('Made-up SOP.docx'), { status: 'ok', format: 'docx', segments: ['Purpose', 'Made up for Avala OS: this procedure covers invoices.'].map(para), warnings: [] }, at(31));
  assert.deepEqual(doc, { refused: W.transcriptNotOne });

  // Plain text with no times or speakers, another kind of file, a file too large, a transcript too long, and a file the reader could not read.
  assert.deepEqual(transcriptFromFile(file('notes.txt'), { status: 'ok', format: 'txt', segments: [para('Made up: some notes.', 0)], warnings: [] }, at(31)), { refused: W.transcriptNotOne });
  assert.deepEqual(transcriptFromFile(file('slides.pdf'), vtt(), at(31)), { refused: W.transcriptWrongKind });
  assert.deepEqual(transcriptFromFile(file('big.vtt', TRANSCRIPT_LIMITS.bytes + 1), vtt(), at(31)), { refused: W.transcriptTooLarge });
  const long = parseVtt(['WEBVTT', '', ...Array.from({ length: 80 }, (_, i) => [`00:${String(i % 60).padStart(2, '0')}:00.000 --> 00:${String(i % 60).padStart(2, '0')}:05.000`, `<v Priya Shah>${'Made up words. '.repeat(260)}`, '']).flat()].join('\n'), 'transcript');
  const chars = long.reduce((n, x) => n + x.text.length, 0);
  assert.ok(chars > TRANSCRIPT_LIMITS.chars);
  assert.deepEqual(transcriptFromFile(file('long.vtt'), { status: 'ok', format: 'vtt', segments: long, warnings: [] }, at(31)), { refused: W.transcriptTooLong(chars) });
  assert.deepEqual(transcriptFromFile(file('broken.docx'), { status: 'error', format: 'docx', message: 'The reader\'s own words.' }, at(31)), { refused: 'The reader\'s own words.' });
});

test('the transcript is read against the questions asked first, then the other open ones: 30 a request, two requests a press, as a person\'s words', () => {
  const x = askOnlyCall();
  const t = taken(transcriptFromFile(file(), vtt(), at(31)));
  const s: CallState = { ...x.s, transcript: t };
  const prep = prepareTranscript(s, { model: x.m, list: x.list, triage: x.t })!;
  const order = endQuestions(s, { list: x.list, triage: x.t });
  assert.ok(order.length > 30, 'the record has more than one request\'s worth of open questions');
  // The questions asked come first (the latest asked first, as the end reading reads them), then the list's.
  const keys = prep.batches.flatMap(b => b.items.map(i => i.key));
  assert.deepEqual(keys.slice(0, 2), [answerKey(x.second.card, x.t), answerKey(x.first.card, x.t)]);
  assert.equal(keys.length, Math.min(order.length, 60));
  assert.ok(prep.batches.every(b => b.items.length <= READING_LIMITS.endBatch));
  assert.equal(prep.batches.length, Math.min(2, Math.ceil(order.length / 30)));
  assert.equal(prep.total, order.length);
  for (const b of prep.batches) {
    // The whole transcript in each request, every passage labelled as a person's words, inside one request's limits.
    const passages = b.segments.filter(g => g.id.startsWith('n:'));
    assert.ok(passages.every(g => personsWords(g.sourceId)), 'the server keeps them from the AI when the workspace says so');
    assert.ok(passages.map(g => g.text).join(' ').includes('nine thousand invoices'));
    assert.ok(b.segments.length <= LIMITS.maxSegments);
  }
  // The call's own end reading has no notes to read: it makes no request.
  assert.equal(prepareEnd(s, { model: x.m, list: x.list, triage: x.t }).batches.length, 0);
});

test('a long meeting stays inside one request: its lines are joined into passages, and a line starting with a number is not a passage of its own', () => {
  const lines = Array.from({ length: 2_000 }, (_, i) => ({ id: `t:${i + 1}`, at: at(0), text: `${i + 1} made up words said in the meeting about invoices.` }));
  const text = transcriptText(lines);
  const x = setUp();
  const items = endQuestions(newCall({ processId: 'p-1', at: at(0), attendees: [], minutes: 30 }), { list: x.list, triage: x.t }).slice(0, 30);
  const paras = text.split(/\n\s*\n/);
  assert.ok(paras.length < 40, `${paras.length} passages for 2,000 lines`);
  assert.ok(paras.every(p => p.length <= 3_600));
  assert.equal(items.length, 30);
});

test('what the transcript answers joins the review, quoting its line and the transcript\'s own time; read questions are not read again; its cost is its own', () => {
  const x = askOnlyCall();
  const t = taken(transcriptFromFile(file(), vtt(), at(31)));
  const s: CallState = { ...x.s, transcript: t };
  const prep = prepareTranscript(s, { model: x.m, list: x.list, triage: x.t })!;
  // Answer the first question of the first request (text, free or a number) with a quote from Ravi's line.
  const b0 = prep.batches[0]!;
  const qi = b0.items.findIndex(i => i.question.startsWith('Made up for Avala OS: question'));
  assert.ok(qi >= 0);
  const qid = [...b0.ids.entries()].find(([, k]) => k === b0.items[qi]!.key)![0];
  const reply = { data: { answers: [{ questionId: qid, value: 'The policy tolerance: two percent or five thousand rupees.', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'the tolerance we follow is the policy one' }] }, usage: { input: 3_000, output: 200 } };
  const results = prep.batches.map((_, i) => (i === 0 ? reply : 'failed' as const));
  const after = applyTranscript(s, prep, results, { model: x.m, at: at(32) });
  assert.equal(transcriptAnswered(after), 1);
  assert.equal(after.found[0]!.noteId, 't:2');
  assert.deepEqual(after.transcript!.readKeys, b0.items.map(i => i.key), 'a failed request\'s questions are read again next press');
  assert.equal(after.transcript!.readings, 1);
  assert.equal(after.transcript!.use.tokens, 3_200);
  assert.deepEqual(after.use, s.use, 'not counted against the call\'s own cap');
  const next = prepareTranscript(after, { model: x.m, list: x.list, triage: x.t });
  assert.ok(!next || next.batches.flatMap(b => b.items).every(i => !b0.items.some(y => y.key === i.key)));

  // The review lists it as an answer, ticked as one stated in the notes is, quoting the transcript at its own time.
  const review = buildReview(after, { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' });
  const a = review.answers.find(r => r.key === b0.items[qi]!.key)!;
  assert.ok(a);
  assert.equal(a.transcript, true);
  assert.equal(a.time, '00:01:10');
  assert.equal(a.ticked, true);
  // Kept on the device and read back with its answer; two tabs keep it.
  const back = readCall(JSON.parse(JSON.stringify(after)), 'p-1')!;
  assert.equal(back.transcript!.segments.length, t.segments.length);
  assert.equal(back.found.length, 1);
  assert.equal(mergeCalls({ ...x.s, changedAt: at(40) }, after).found.length, 1);
  // Remove the transcript: it goes with what it answered.
  const dropped = dropTranscript(after, at(33));
  assert.equal(dropped.transcript, undefined);
  assert.equal(dropped.found.length, 0);
  // Estimates say about what a press takes.
  assert.ok((transcriptEstimate(t, 60) ?? 0) >= 6_000);
  assert.equal(transcriptEstimate(t, 0), null);
});

test('Save of an Ask only call: the transcript first, under its own key, then one edit citing it; no notes source; a retry keeps the transcript once', async () => {
  const x = askOnlyCall();
  const t = taken(transcriptFromFile(file(), vtt(), at(31)));
  let s: CallState = { ...x.s, transcript: t };
  const prep = prepareTranscript(s, { model: x.m, list: x.list, triage: x.t })!;
  const b0 = prep.batches[0]!;
  const qi = b0.items.findIndex(i => i.question.startsWith('Made up for Avala OS: question'));
  const qid = [...b0.ids.entries()].find(([, k]) => k === b0.items[qi]!.key)![0];
  s = applyTranscript(s, prep, [{ data: { answers: [{ questionId: qid, value: 'Two percent or five thousand rupees.', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'the tolerance we follow is the policy one' }] }, usage: null }], { model: x.m, at: at(32) });
  const ctx = { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' };
  const review = buildReview(s, ctx);
  const ticked = new Set(review.answers.filter(a => a.ticked).map(a => a.id));
  const kept: TranscriptSource[] = [];
  const notes: unknown[] = [];
  let fail = true;
  const writes = {
    addSource: async (src: unknown) => { notes.push(src); },
    addTranscript: async (src: TranscriptSource) => { kept.push(src); },
    apply: async (op: (m: ProcessModel) => { model: ProcessModel }) => (fail ? { error: 'Made-up failure' } : { model: op(x.m).model }),
  };
  const args = { s, review, choice: { ticked }, ctx, takenKeys: ['call-1', 'doc-1', 'ans-1'], keptKey: null, by: { id: 'u-1', name: 'Made-up Analyst' }, endedAt: at(30), at: at(33), date: '12 December 2026' };
  const first = await saveCall(args, writes);
  assert.equal(first.ok, false);
  assert.equal(first.transcriptKey, 'call-2');
  assert.match((first as { error: string }).error, /The transcript is kept as source call-2/);
  assert.equal(kept.length, 1);
  assert.equal(notes.length, 0, 'an Ask only call has no notes to keep');
  assert.equal(kept[0]!.segments[0]!.id, 'call-2:1');
  assert.equal(kept[0]!.segments[0]!.sourceId, 'call-2');
  assert.equal(kept[0]!.segments[1]!.locator.speaker, 'Ravi Kumar');
  fail = false;
  const second = await saveCall({ ...args, keptTranscript: first.transcriptKey }, writes);
  if (!second.ok) throw new Error((second as { error: string }).error);
  assert.equal(kept.length, 1, 'the retry keeps the transcript once');
  assert.equal(second.counts.answers, 1);
  assert.deepEqual(errorsOf(validateModel(second.after)), []);
  // The answer cites the transcript's passage with its own time and speaker.
  const q = second.after.openQuestions.find(o => o.question === b0.items[qi]!.question)!;
  assert.equal(q.status, 'answered');
  assert.equal(q.answer, 'Two percent or five thousand rupees. (from call-2: "the tolerance we follow is the policy one")');
});

test('Save of an Ask only call with no transcript: what was left with someone is recorded, nothing else is kept, and nothing at all is fine', async () => {
  const x = askOnlyCall();
  const ctx = { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' };
  const writes = { addSource: async () => { throw new Error('no notes'); }, addTranscript: async () => { throw new Error('no transcript'); }, apply: async (op: (m: ProcessModel) => { model: ProcessModel }) => ({ model: op(x.m).model }) };
  const review = buildReview(x.s, ctx);
  const r = await saveCall({ s: x.s, review, choice: { ticked: new Set() }, ctx, takenKeys: [], keptKey: null, by: { id: null, name: '' }, endedAt: at(30), at: at(31), date: '12 December 2026' }, writes);
  assert.ok(r.ok);
  assert.equal(r.key, null);
  assert.equal(r.transcriptKey, null);
  // A call with notes and no notes still refuses, as before.
  const plain = { ...x.s, askOnly: undefined };
  const refused = await saveCall({ s: plain, review, choice: { ticked: new Set() }, ctx, takenKeys: [], keptKey: null, by: { id: null, name: '' }, endedAt: at(30), at: at(31), date: '12 December 2026' }, writes);
  assert.equal(refused.ok, false);
});

test('a transcript added once the call is saved: the call as saved with what Save recorded taken out; Save then keeps only the transcript and its answers', async () => {
  const x = askOnlyCall();
  let saved = addNote({ ...x.s, askOnly: undefined }, { id: 'n1', at: at(10), text: 'Made up for Avala OS: a note typed in the call.' }) as CallState;
  saved = { ...saved, leftWith: [{ key: x.third.card.key, name: 'Meera' }], dismissed: ['x'] };
  const after = afterSaveCall(saved, at(40));
  assert.deepEqual(after.notes, []);
  assert.deepEqual(after.leftWith, []);
  assert.deepEqual(after.found, []);
  assert.deepEqual(after.asked, saved.asked, 'the questions asked stay, for the order they are read in');
  assert.equal(after.afterSave!.savedAt, at(40));
  assert.equal(unfinishedLine(after, at(41), 'UTC'), W.unfinishedAfterSave(`${day(at(0), 'UTC')} at ${clock(at(0), 'UTC')}`));
  assert.equal(askOnlyOpening(after, true), W.afterSaveHelp);
  const t = taken(transcriptFromFile(file(), vtt(), at(41)));
  const withT = { ...after, transcript: { ...t, readings: 1 } };
  assert.equal(askOnlyOpening(withT, true), W.transcriptNothing);
  assert.equal(askOnlyOpening(withT, false), W.reviewLine);
  assert.equal(askOnlyOpening({ askOnly: true }, true), W.reviewAskOnly);
  assert.equal(askOnlyOpening({ askOnly: true }, false), W.reviewAskOnly, 'until a transcript is added, it asks for one, whatever else is listed');
  assert.equal(askOnlyOpening({ askOnly: true, transcript: t }, true), W.transcriptNotReadNothing, 'added and not read: never "did not answer"');
  assert.equal(askOnlyOpening({}, true), null, 'a call with notes keeps its own opening');
  const ctx = { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' };
  const notes: unknown[] = [];
  const kept: TranscriptSource[] = [];
  const r = await saveCall({ s: withT, review: buildReview(withT, ctx), choice: { ticked: new Set() }, ctx, takenKeys: ['ans-1', 'call-1'], keptKey: null, by: { id: null, name: '' }, endedAt: at(30), at: at(42), date: '12 December 2026' },
    { addSource: async src => { notes.push(src); }, addTranscript: async src => { kept.push(src); }, apply: async op => ({ model: op(x.m).model }) });
  assert.ok(r.ok);
  assert.equal(notes.length, 0, 'the notes were kept by the first Save');
  assert.equal(kept.length, 1);
  assert.equal(kept[0]!.key, 'call-2');
});

test('the call\'s measure counts an Ask only call apart, and the transcript in numbers only', () => {
  const x = askOnlyCall();
  const t = taken(transcriptFromFile(file(), vtt(), at(31)));
  const s: CallState = { ...x.s, transcript: { ...t, readKeys: ['a', 'b'], readings: 1, use: { tokens: 5_000, calls: 2 } } };
  const review = buildReview(s, { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' });
  const m = callMeasure(s, { review, ticked: new Set(), saved: false, provider: null, at: at(40) });
  assert.equal(m.call.askOnly, true);
  assert.deepEqual(m.transcript, { passages: 3, characters: transcriptLines(t).reduce((n, l) => n + l.text.length, 0), questionsRead: 2, readings: 1, tokens: 5_000, calls: 2, answersFound: 0 });
  assert.equal(m.notes.count, 0);
  const file_ = JSON.stringify(m);
  for (const word of ['Priya', 'Ravi', 'tolerance', 'Made up', 'transcript.vtt', x.first.card.question]) assert.ok(!file_.includes(word), `no "${word}" in the file`);
  const plain = callMeasure(newCall({ processId: 'p-1', at: at(0), attendees: [], minutes: 30 }), { review, ticked: new Set(), saved: false, provider: null, at: at(30) });
  assert.equal(plain.call.askOnly, false);
  assert.equal(plain.transcript, null);
});

// ------------------------------------- History's line for a call asked without notes (block 3 of 12 December 2026's second pass)

test('History\'s line for an Ask only call names the call and its transcript, and says the answer came from the transcript, not from call notes', async () => {
  const x = askOnlyCall();
  const t = taken(transcriptFromFile(file(), vtt(), at(31)));
  let s: CallState = { ...x.s, transcript: t };
  const prep = prepareTranscript(s, { model: x.m, list: x.list, triage: x.t })!;
  const b0 = prep.batches[0]!;
  const qi = b0.items.findIndex(i => i.question.startsWith('Made up for Avala OS: question'));
  const qid = [...b0.ids.entries()].find(([, k]) => k === b0.items[qi]!.key)![0];
  s = applyTranscript(s, prep, [{ data: { answers: [{ questionId: qid, value: 'Two percent or five thousand rupees.', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'the tolerance we follow is the policy one' }] }, usage: null }], { model: x.m, at: at(32) });
  const ctx = { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' };
  const review = buildReview(s, ctx);
  let summary = '';
  let after = x.m;
  const r = await saveCall({ s, review, choice: { ticked: new Set(review.answers.filter(a => a.ticked).map(a => a.id)) }, ctx, takenKeys: ['call-1'], keptKey: null, by: { id: 'u-1', name: 'Made-up Analyst' }, endedAt: at(30), at: at(33), date: '12 December 2026' },
    { addSource: async () => { throw new Error('no notes'); }, addTranscript: async () => undefined, apply: async (op, line) => { summary = line; after = op(x.m).model; return { model: after }; } });
  assert.ok(r.ok);
  const read = readCallSummary(summary)!;
  assert.equal(read.asked, callTitle('Made-up Analyst', { day: '12 December 2026', start: '09:00', end: '09:30' }));
  assert.equal(read.transcript, 'call-2');
  assert.equal(read.notes, null);
  const question = b0.items[qi]!.question;
  assert.ok(summary.endsWith(` · ${W.historyTranscript}: ${question}`), summary);
  assert.ok(!summary.includes(HOW_HISTORY.call));
  // The screens' History line keeps it as it is.
  assert.equal(historyLine(summary, answeredIn(x.m, after), 'call'), summary);
});

test('a call\'s answers from its notes and from the transcript are named each under their own words; with none from the transcript, the line is as before', () => {
  const q = gold.openQuestions.filter(o => o.status === 'open');
  const before = gold;
  const after = { ...gold, openQuestions: gold.openQuestions.map(o => (o.id === q[0]!.id ? { ...o, status: 'answered' as const, answer: 'A (from ans-1: "a")' } : o.id === q[1]!.id ? { ...o, status: 'answered' as const, answer: 'B (from call-2: "b")' } : o)) };
  assert.equal(transcriptTail(before, after, 'call-2'), `${HOW_HISTORY.call}: ${q[0]!.question} · ${W.historyTranscript}: ${q[1]!.question}`);
  assert.equal(transcriptTail(before, after, 'call-3'), null, 'nothing from this transcript');
  assert.equal(transcriptTail(before, after, undefined), null);
  // A line with no transcript answer is completed by History as it always was.
  const plain = callSummary('12 December 2026', { answers: 1, kept: 0, left: 0 }, { notes: 'Call notes, 12 December 2026, 09:00 to 09:30' });
  assert.equal(historyLine(plain, [q[0]!.question], 'call'), `${plain} · ${HOW_HISTORY.call}: ${q[0]!.question}`);
});

test('a transcript added once the call is saved names no call of its own', async () => {
  const x = askOnlyCall();
  const saved = afterSaveCall({ ...x.s, askOnly: undefined }, at(40));
  const t = taken(transcriptFromFile(file(), vtt(), at(41)));
  const withT = { ...saved, transcript: t };
  const ctx = { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' };
  const review = buildReview(withT, ctx);
  const edit = callEdit(withT, review, { ticked: new Set() }, { ...ctx, source: null, transcriptKey: 'call-2', date: '12 December 2026' });
  assert.equal(readCallSummary(edit.summary)!.asked, undefined);
  assert.equal(readCallSummary(edit.summary)!.transcript, 'call-2');
});

test('more than three answered from the transcript: History names three and counts the rest, and keeps the call\'s own words', () => {
  const q = gold.openQuestions.filter(o => o.status === 'open').slice(0, 5);
  const after = { ...gold, openQuestions: gold.openQuestions.map(o => (q.some(x => x.id === o.id) ? { ...o, status: 'answered' as const, answer: `X (from call-2: "x")` } : o)) };
  const tail = transcriptTail(gold, after, 'call-2')!;
  assert.equal(tail, `${W.historyTranscript}: ${q.slice(0, 3).map(x => x.question).join('; ')} and 2 more`);
  const line = `${callSummary('12 December 2026', { answers: 5, kept: 0, left: 0 }, { asked: 'Call, 12 December 2026, 09:00 to 09:30', transcript: 'call-2' })} · ${tail}`;
  assert.equal(historyLine(line, q.map(x => x.question), 'call'), line, 'not followed by "Answered from call notes"');
});
