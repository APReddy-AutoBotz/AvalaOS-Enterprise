// Every saved call with notes has one line in History (#526's finding, 16 December 2026): its edit's, or, when its Save
// had nothing new to record and so wrote no edit, one read from its notes. Made-up calls only. Without the fix the
// second call below has none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from '../questions/triage.ts';
import { buildBriefing } from './briefing.ts';
import { addNote, newCall, type Attendee, type CallState } from './kept.ts';
import { leaveWithName } from './panel.ts';
import { buildReview } from './review.ts';
import { saveCall } from './save.ts';
import { callFacts, callNotesTitle, callSourceFacts, callSummary, readCallSummary } from './words.ts';
import { CALL_LINE_WORDS, callsWithoutEdit, editsAndCalls, type NotesRow } from './historyCalls.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const title = (d: string, start = '09:00', end = '09:30') => callNotesTitle('Made-up Analyst', { day: d, start, end });
const FACTS = callFacts(30, ['business', 'it']);
const row = (key: string, t: string, createdAt: string, nothing: boolean | null): NotesRow => ({ key, title: t, createdAt, archived: false, fileName: nothing === null ? '' : callSourceFacts(FACTS, nothing) });
const editOf = (d: string, t: string) => ({ summary: callSummary(d, { answers: 2, kept: 1, left: 0 }, { facts: FACTS, notes: t }) });

/** A call saved as the call page saves it: the source it keeps, and its edit's line when it wrote one. */
async function saved(m: ProcessModel, day: number, people: Attendee[], leaves: boolean, takenKeys: string[]) {
  const at = (min: number) => new Date(Date.UTC(2026, 11, day, 9, min)).toISOString();
  const a = assessProcess(m), t = triage(m, a);
  const b = buildBriefing({ model: m, assessment: a, asksPurpose: true, attendees: people, minutes: 30, sources: 2, triage: t });
  const list = [...b.forCall, ...b.ifTime];
  let s = addNote(newCall({ processId: 'p-1', at: at(0), attendees: people, minutes: 30 }), { id: 'n1', at: at(2), text: 'Made-up: we went through the list again.' }) as CallState;
  if (leaves) s = leaveWithName(s, list[0]!.card.key, 'Anil', at(5));
  s = { ...s, endedAt: at(30) };
  const ctx = { model: m, list, triage: t, timeZone: 'UTC' };
  const review = buildReview(s, ctx);
  let source: NotesRow | null = null, line = '', after = m;
  const r = await saveCall({ s, review, choice: { ticked: new Set(review.leftWith.map(x => x.id)) }, ctx, takenKeys, keptKey: null, by: { id: 'u-1', name: 'Made-up Analyst' }, endedAt: at(30), at: at(31), date: `${day} December 2026` }, {
    addSource: async src => { source = { key: src.key, title: src.title, fileName: src.fileName, createdAt: at(31), archived: false }; },
    apply: async (op, summary) => { line = summary; after = op(m).model; return { model: after }; },
  });
  assert.ok(r.ok);
  return { source: source! as NotesRow, edits: line ? [{ summary: line, createdAt: at(31) }] : [], after };
}

test('a call that recorded something, then one that recorded nothing new: one line each, in order', async () => {
  const people: Attendee[] = [{ kind: 'business', name: 'Priya' }, { kind: 'it', name: 'Ravi' }];
  const one = await saved(gold, 12, people, true, []);
  const two = await saved(one.after, 13, people, false, ['ans-1']);
  assert.equal(one.edits.length, 1);
  assert.equal(two.edits.length, 0, 'nothing new, so no edit');
  const calls = callsWithoutEdit([one.source, two.source], one.edits);
  assert.deepEqual(calls.map(c => [c.key, c.text]), [['ans-2', `Call of 13 December 2026 (${callFacts(30, ['business', 'it'])}): ${CALL_LINE_WORDS.nothing}. Notes kept as "${two.source.title}"`]]);
  const list = editsAndCalls(one.edits, calls);
  assert.deepEqual(list.map(x => x.call?.key ?? readCallSummary(x.edit!.summary)!.date), ['ans-2', '12 December 2026']);
  // People on the call are counted by kind, never named.
  assert.ok(!/Priya|Ravi/.test(calls[0]!.text));
  // The line is History's own: nothing reads it as an edit's (the evidence pack reads the edits).
  assert.equal(readCallSummary(calls[0]!.text), null);
});

test('never two lines for one call: an edit that names the notes stands for it, whatever follows the title or where the line is cut', () => {
  const t = title('12 December 2026'), r = row('ans-1', t, '2026-12-12T09:31:00Z', false);
  const { summary } = editOf('12 December 2026', t);
  for (const s of [summary, `${summary}. Transcript kept as call-1`, `${summary} · Answered from call notes: "Made-up?"`, summary.slice(0, -8)]) assert.deepEqual(callsWithoutEdit([r], [{ summary: s }]), [], s);
  // Another call's edit, and a person's own edit that quotes the words, stand for nothing here.
  for (const s of [editOf('11 December 2026', title('11 December 2026')).summary, `Made-up: Notes kept as "${t}"`]) assert.equal(callsWithoutEdit([r], [{ summary: s }]).length, 1, s);
});

test('a call whose notes do not say, and that no edit names, has a line that says only what is known', () => {
  const t = title('1 December 2026');
  const [before] = callsWithoutEdit([row('ans-1', t, '2026-12-01T09:31:00Z', null)], []);
  assert.equal(before!.text, `Call of 1 December 2026: ${CALL_LINE_WORDS.noEdit}. Notes kept as "${t}"`);
  const [failed] = callsWithoutEdit([{ ...row('ans-1', t, '2026-12-01T09:31:00Z', false), archived: true }], []);
  assert.equal(failed!.text, `Call of 1 December 2026 (${FACTS}): ${CALL_LINE_WORDS.noEdit}. Notes kept as "${t}", archived since`);
});

test('two calls saved within one minute share a title: the edit goes to the one that recorded something', () => {
  const t = title('9 December 2026', '17:48', '17:48');
  const a = row('ans-1', t, '2026-12-09T17:48:10Z', true), b = row('ans-2', t, '2026-12-09T17:48:40Z', false), c = row('ans-3', t, '2026-12-09T17:48:50Z', false);
  const one = editOf('9 December 2026', t);
  assert.deepEqual(callsWithoutEdit([a, b], [one]).map(x => x.key), ['ans-1']);
  assert.deepEqual(callsWithoutEdit([a, b, c], [one, one]).map(x => x.key), ['ans-1']);
  assert.deepEqual(callsWithoutEdit([a, b, c], [one]).map(x => x.key), ['ans-3', 'ans-1']);
});

test('only a call\'s notes: answers from notes, a person\'s own words and uploaded files make no line', () => {
  const at = '2026-12-12T09:31:00Z';
  for (const r of [row('ans-1', 'Answers from notes, 12 December 2026', at, null), row('own-1', title('12 December 2026'), at, null), { ...row('doc-1', title('12 December 2026'), at, null), fileName: 'made-up.docx' }, row('call-1', 'Made-up meeting transcript', at, null)]) assert.deepEqual(callsWithoutEdit([r], []), [], r.key);
});

test('the edits keep their order, and a process with a call and no edit still lists the call', () => {
  const at = (n: number) => `2026-12-12T09:0${n}:00Z`;
  const call = (n: number) => ({ key: `ans-${n}`, at: at(n), text: '' });
  const shown = editsAndCalls([{ id: 'e5', createdAt: at(5) }, { id: 'e3', createdAt: at(3) }], [call(6), call(4), call(1)]).map(x => x.call?.key ?? x.edit!.id);
  assert.deepEqual(shown, ['ans-6', 'e5', 'ans-4', 'e3', 'ans-1']);
  // The in-browser store gives the oldest first.
  const rising = editsAndCalls([{ id: 'e3', createdAt: at(3) }, { id: 'e5', createdAt: at(5) }], [call(6), call(4), call(1)]).map(x => x.call?.key ?? x.edit!.id);
  assert.deepEqual(rising, ['ans-1', 'e3', 'ans-4', 'e5', 'ans-6']);
  assert.deepEqual(editsAndCalls([], [call(2)]).map(x => x.call!.key), ['ans-2']);
});
