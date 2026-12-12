// "The meeting is over: I am finishing my notes" (round 2 of the night of 11 to 12 December 2026, third chat, block 2).
// The press keeps a time and the questions marked Asked by then, and changes nothing else; the call's measure then
// counts the notes and the Asked marks before it and after it, as numbers. Made-up call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addNote, editNote, meetingIsOver, mergeCalls, newCall, readCall, type CallState } from './kept.ts';
import { callMeasure, measureJson } from './measure.ts';
import { CALL_WORDS } from './words.ts';
import type { Review } from './review.ts';

const T0 = '2026-12-12T09:00:00.000Z';
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();
const note = (s: CallState, id: string, minutes: number, text: string) => { const r = addNote(s, { id, at: at(minutes), text }); assert.equal(typeof r, 'object'); return r as CallState; };
const review: Review = { answers: [], choose: [], keepOpen: [], own: [], leftWith: [], wanted: [], shape: false };

/** A made-up 40-minute call: three notes while people talk, the meeting over at minute 30, two more notes and one changed after. */
function call(): CallState {
  let s = newCall({ processId: 'p-1', at: T0, attendees: [{ kind: 'business', name: 'Made-up Person' }], minutes: 45 });
  s = note(s, 'n1', 5, 'Made up: invoices come by email');
  s = note(s, 'n2', 12, 'Made up: AP checks');
  s = { ...s, asked: ['item:q-1', 'item:q-2'] };
  s = note(s, 'n3', 25, 'Made up: approval over a limit');
  s = meetingIsOver(s, at(30));
  s = note(s, 'n4', 33, 'Made up: the limit is set by finance, it was said near the end of the call');
  s = note(s, 'n5', 36, 'Made up: exceptions go to the AP lead');
  const e = editNote(s, 'n2', 'Made up: AP checks the PO, the receipt and the invoice', at(38));
  assert.equal(typeof e, 'object');
  s = { ...(e as CallState), asked: [...s.asked, 'item:q-3'], endedAt: at(40) };
  return s;
}

test('the press keeps a time and the questions asked by then, and nothing else; a second press keeps the first', () => {
  const before = note(note(newCall({ processId: 'p-1', at: T0, attendees: [], minutes: 30 }), 'n1', 5, 'Made up: a note'), 'n2', 6, 'Made up: another');
  const asked = { ...before, asked: ['item:q-1'] };
  const after = meetingIsOver(asked, at(20));
  assert.deepEqual(after.meetingOver, { at: at(20), asked: ['item:q-1'] });
  const { meetingOver: _m, ...rest } = after;
  assert.deepEqual(rest, asked, 'nothing else changes, not even when the call last changed');
  assert.equal(meetingIsOver(after, at(25)), after, 'a second press keeps the first');
  assert.equal(meetingIsOver({ ...asked, endedAt: at(21) }, at(22)).meetingOver, undefined, 'not after the call has ended');
});

test('the call\'s measure: the notes and Asked marks before and after the press, as numbers', () => {
  const m = callMeasure(call(), { review, ticked: new Set(), saved: false, provider: null, at: at(41) });
  assert.deepEqual(m.meetingOver, {
    atSeconds: 30 * 60, minutesAfter: 10,
    notesBefore: 3, notesAfter: 2,
    charactersBefore: 'Made up: invoices come by email'.length + 'Made up: AP checks the PO, the receipt and the invoice'.length + 'Made up: approval over a limit'.length,
    charactersAfter: 'Made up: the limit is set by finance, it was said near the end of the call'.length + 'Made up: exceptions go to the AP lead'.length,
    notesChangedAfter: 1,
    askedBefore: 2, askedAfter: 1,
  });
  // Numbers only: no word of a note, no question's key.
  const text = measureJson(m);
  for (const never of ['Made up', 'invoices', 'item:', 'q-3', 'Person']) assert.ok(!text.includes(never), never);
  // Not pressed: null, so a call without it is told apart from one finished at once.
  const { meetingOver: _m, ...unpressed } = call();
  assert.equal(callMeasure(unpressed, { review, ticked: new Set(), saved: false, provider: null, at: at(41) }).meetingOver, null);
});

test('the press is kept on the device and read back, and two tabs keep the earlier press', () => {
  const s = call();
  assert.deepEqual(readCall(JSON.parse(JSON.stringify(s)), 'p-1')?.meetingOver, s.meetingOver);
  assert.equal(readCall({ ...JSON.parse(JSON.stringify(s)), meetingOver: { at: 'not a time', asked: [] } }, 'p-1')?.meetingOver, undefined);
  const { meetingOver: _m, ...other } = s;
  const later = { ...s, meetingOver: { at: at(34), asked: [] }, changedAt: at(39) };
  assert.deepEqual(mergeCalls(other as CallState, s).meetingOver, s.meetingOver, 'from either tab');
  assert.deepEqual(mergeCalls(later, s).meetingOver, s.meetingOver, 'the earlier press');
});

test('the words', () => {
  assert.equal(CALL_WORDS.meetingOverButton, 'The meeting is over: I am finishing my notes');
  assert.equal(CALL_WORDS.meetingOverLine('09:30'), 'The meeting ended at 09:30. Finish your notes, then end the call.');
});
