// Package C, pull request C1: a running call as it is kept on the device (revision 2), and the call's cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keysToForget } from '../site/storage.ts';
import { addNote, CALL_KEY_PREFIX, CALL_LIMITS, NEARLY_FULL, notesRoom, callAgeDays, callKey, continueCall, editNote, mergeCalls, newCall, notesFile, notesFileName, readCall, removeNote, STALE_DAYS, unfinishedLine, type CallState } from './kept.ts';
import { CALL_WORDS } from './words.ts';
import { afterCallUse, CALL_CAP, capFor, capReachedDuringCall, roomAtEnd, roomDuringCall } from './limits.ts';

const at = (min: number) => new Date(Date.UTC(2026, 10, 26, 14, 2 + min)).toISOString();
const start = () => newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business', name: 'Priya' }], minutes: 30 });
const add = (s: CallState, id: string, min: number, text: string, speaker?: string): CallState => {
  const r = addNote(s, { id, at: at(min), text, ...(speaker ? { speaker } : {}) });
  assert.equal(typeof r, 'object');
  return r as CallState;
};

test('one key per process, with a prefix sign-out can remove', () => {
  assert.equal(callKey('p-1'), 'avala:call:p-1');
  assert.ok(callKey('p-1').startsWith(CALL_KEY_PREFIX));
  // Since the screens (C3b), sign-out removes a call kept on this device (after asking, journey/TopBar.tsx).
  assert.deepEqual(keysToForget([callKey('p-1')]), [callKey('p-1')]);
});

test('a call survives being written out and read back; anything else is not a call', () => {
  let s = add(start(), 'n1', 1, 'Invoices arrive by email.', 'Priya');
  s = add(s, 'n2', 2, 'About 1,200 a month.');
  assert.deepEqual(readCall(JSON.stringify(s), 'p-1'), s);
  assert.equal(readCall(JSON.stringify(s), 'p-2'), null, 'another process');
  assert.equal(readCall('{not json', 'p-1'), null);
  assert.equal(readCall({ ...s, version: 2 }, 'p-1'), null);
  assert.equal(readCall(null, 'p-1'), null);
  // Entries without the known shape are left out; the rest is kept.
  const junk = { ...s, notes: [...s.notes, { id: 3 }, { id: 'n3', at: 'yesterday', text: 'x' }], found: [{ itemKey: 'k' }], attendees: [{ kind: 'boss', name: ' Ann ' }], minutes: 90 };
  const r = readCall(JSON.stringify(junk), 'p-1')!;
  assert.deepEqual(r.notes.map(n => n.id), ['n1', 'n2']);
  assert.deepEqual(r.found, []);
  assert.deepEqual(r.attendees, [{ kind: 'business', name: 'Ann' }]);
  assert.equal(r.minutes, 30);
});

test('notes: empty refused, the call full at 300 notes or 20,000 characters, an edit or a removal drops what was found in it', () => {
  const s = start();
  assert.equal(addNote(s, { id: 'x', at: at(1), text: '  \n ' }), 'empty');
  let full = s;
  for (let i = 0; i < CALL_LIMITS.notes; i++) full = add(full, `n${i}`, 1, 'a');
  assert.equal(addNote(full, { id: 'more', at: at(2), text: 'b' }), 'full');
  let long = s;
  for (let i = 0; i < 10; i++) long = add(long, `l${i}`, 1, 'x'.repeat(CALL_LIMITS.noteChars));
  assert.equal(addNote(long, { id: 'over', at: at(2), text: 'y' }), 'full');
  // Blank lines inside a note are tidied away.
  assert.equal((addNote(s, { id: 't', at: at(1), text: 'one\n\n\ntwo' }) as CallState).notes[0]!.text, 'one\ntwo');

  let c = add(add(s, 'n1', 1, 'The buyer does the match.'), 'n2', 2, 'Checks in SAP.');
  c = { ...c, read: ['n1', 'n2'], found: [{ itemKey: 'k', question: 'q', display: 'd', quote: 'The buyer', certainty: 'stated', answer: { text: 'd' }, noteId: 'n1', readAt: at(3) }] };
  const edited = editNote(c, 'n1', 'The clerk does the match.', at(4)) as CallState;
  assert.equal(edited.notes[0]!.text, 'The clerk does the match.');
  assert.deepEqual(edited.read, ['n2'], 'an edited note is read again');
  assert.deepEqual(edited.found, []);
  const removed = removeNote(c, 'n1', at(4));
  assert.deepEqual(removed.notes.map(n => n.id), ['n2']);
  assert.deepEqual(removed.removed, ['n1']);
  assert.deepEqual(removed.found, []);
});

test('two tabs on one call: merged by note id, a removed note stays removed, the AI used never undercounted', () => {
  const base = add(start(), 'n1', 1, 'Invoices arrive by email.');
  const a = { ...add(base, 'a1', 2, 'From tab A.'), use: { tokens: 9000, calls: 4 } };
  const b = { ...removeNote(add(base, 'b1', 3, 'From tab B.'), 'n1', at(3)), use: { tokens: 5000, calls: 6 } };
  const m = mergeCalls(a, b);
  assert.deepEqual(m.notes.map(n => n.id), ['a1', 'b1']);
  assert.deepEqual(m.use, { tokens: 9000, calls: 6 });
  assert.deepEqual(mergeCalls(b, a).notes.map(n => n.id), ['a1', 'b1'], 'the same either way');
  const e1 = editNote(a, 'n1', 'Invoices arrive by email and post.', at(5)) as CallState;
  assert.equal(mergeCalls(e1, a).notes.find(n => n.id === 'n1')!.text, 'Invoices arrive by email and post.', 'the later edit wins');
});

test('an unfinished call: its line, its age, and after 7 days its list is built again', () => {
  const s = add(start(), 'n1', 1, 'x');
  assert.equal(unfinishedLine(s, at(60), 'UTC'), 'A call from 26 November 2026 at 14:02 was not finished.');
  const later = new Date(Date.parse(s.changedAt) + 9 * 86_400_000).toISOString();
  assert.equal(callAgeDays(s, later), 9);
  assert.equal(unfinishedLine(s, later, 'UTC'), 'A call from 26 November 2026 at 14:02 was not finished, 9 days ago. Its notes are still on this device.');
  const arranged = { ...s, arranged: { order: ['a', 'b'], leftOut: ['c'] }, own: [{ key: 'o', question: 'Mine?' }] };
  assert.equal(continueCall(arranged, at(90)), arranged, 'a recent call continues as it was');
  const old = continueCall(arranged, new Date(Date.parse(s.changedAt) + STALE_DAYS * 86_400_000).toISOString());
  assert.deepEqual(old.arranged, { order: [], leftOut: [] });
  assert.deepEqual(old.own, arranged.own, 'their own questions stay');
  assert.deepEqual(old.notes, arranged.notes, 'the notes stay');
  assert.ok(old.rebuiltAt);
});

test('"Download my notes": one line per note, nothing else', () => {
  let s = add(start(), 'n1', 1, 'Invoices arrive by email.', 'Priya');
  s = add(s, 'n2', 7, 'Two clerks key them in.\nSometimes three.');
  s = { ...s, found: [{ itemKey: 'k', question: 'Secret question?', display: 'd', quote: 'Invoices', certainty: 'stated', answer: { text: 'd' }, noteId: 'n1', readAt: at(8) }] };
  assert.equal(notesFile(s, 'UTC'), '14:03 · Priya: Invoices arrive by email.\n14:09 · Two clerks key them in. Sometimes three.\n');
  assert.ok(!notesFile(s, 'UTC').includes('Secret question'));
  assert.equal(notesFileName('AP: invoices/claims', s, 'UTC'), 'Call notes, AP invoices claims, 26 November 2026.txt');
  assert.equal(notesFile(start()), '');
});

test('the cap scales with the call: 150,000 tokens and 70 calls for each 30 minutes, with the end reading\'s share scaled the same way', () => {
  // The end's share: 4 calls and 23,000 tokens each 30 minutes, with its noticing call (owner, 1 December 2026).
  assert.deepEqual(CALL_CAP, { tokens: 150_000, calls: 70, keptForEnd: { tokens: 23_000, calls: 4 } });
  assert.deepEqual(capFor(30), { tokens: 150_000, calls: 70, keptForEnd: { tokens: 23_000, calls: 4 } });
  assert.deepEqual(capFor(45), { tokens: 225_000, calls: 105, keptForEnd: { tokens: 34_500, calls: 6 } });
  assert.deepEqual(capFor(60), { tokens: 300_000, calls: 140, keptForEnd: { tokens: 46_000, calls: 8 } });
  assert.equal(capFor(10).keptForEnd.calls, 2, 'a 10-minute call keeps 2 calls: the noticing call and one answer call');
  // 30 minutes: readings stop at 127,000 tokens, or when a reading would take the calls past 66.
  assert.ok(roomDuringCall({ tokens: 126_999, calls: 64 }, 2, 30));
  assert.ok(!roomDuringCall({ tokens: 127_000, calls: 0 }, 2, 30));
  assert.ok(!roomDuringCall({ tokens: 0, calls: 65 }, 2, 30));
  assert.ok(capReachedDuringCall({ tokens: 127_000, calls: 0 }, 30));
  // 60 minutes: twice the room.
  assert.ok(roomDuringCall({ tokens: 253_999, calls: 130 }, 2, 60));
  assert.ok(!roomDuringCall({ tokens: 254_000, calls: 0 }, 2, 60));
  assert.ok(!roomDuringCall({ tokens: 0, calls: 131 }, 2, 60));
  // The end reading still runs within the whole cap.
  assert.ok(roomAtEnd({ tokens: 130_000, calls: 67 }, 2, 30));
  assert.ok(!roomAtEnd({ tokens: 150_000, calls: 0 }, 1, 30));
  assert.ok(!roomAtEnd({ tokens: 0, calls: 69 }, 2, 30));
  assert.ok(roomAtEnd({ tokens: 299_999, calls: 138 }, 2, 60));
  assert.deepEqual(afterCallUse({ tokens: 10, calls: 1 }, { input: 100, output: 20 }), { tokens: 130, calls: 2 });
  assert.deepEqual(afterCallUse({ tokens: 10, calls: 1 }, null), { tokens: 10, calls: 2 }, 'a call with no usage still counts as a call');
});

test('how far each question was read is kept, read back without trusting it, and merged by the lesser of two copies', () => {
  const at = (m: number) => new Date(Date.UTC(2026, 10, 27, 10, m)).toISOString();
  let s = newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }], minutes: 30 });
  for (const [i, text] of ['Made-up note one.', 'Made-up note two.', 'Made-up note three.'].entries()) s = addNote(s, { id: `n${i + 1}`, at: at(i + 1), text }) as CallState;
  s = { ...s, readThrough: { a: 3, b: 1 }, lastCatchUpAt: at(3), lastFailed: true };
  assert.deepEqual(readCall(JSON.stringify(s), 'p-1'), s);
  const odd = readCall(JSON.stringify({ ...s, readThrough: { a: 99, b: 'x', c: -2, d: 2.7 }, lastCatchUpAt: 'never', lastFailed: 'yes' }), 'p-1')!;
  assert.deepEqual(odd.readThrough, { a: 3, d: 2 }, 'never past the notes kept; anything not a count is left out');
  assert.ok(!('lastCatchUpAt' in odd) && !('lastFailed' in odd));
  const other = { ...s, changedAt: at(9), readThrough: { a: 2, c: 3 } };
  assert.deepEqual(mergeCalls(s, other).readThrough, { a: 2, b: 1, c: 3 });
  assert.deepEqual(newCall({ processId: 'p-1', at: at(0), attendees: [], minutes: 30 }).readThrough, {});
});

test('two copies merged: a note only one copy had is never counted as read by the other\'s questions', () => {
  const at = (m: number) => new Date(Date.UTC(2026, 10, 27, 10, m)).toISOString();
  let mine = newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }], minutes: 30 });
  mine = addNote(mine, { id: 'n1', at: at(1), text: 'Made-up note one.' }) as CallState;
  mine = addNote(mine, { id: 'n3', at: at(3), text: 'Made-up note three.' }) as CallState;
  mine = { ...mine, read: ['n1', 'n3'], readThrough: { q: 2 }, changedAt: at(4) };
  // The other tab typed a note at 10:02 that this copy never had, and read nothing.
  let theirs = newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }], minutes: 30 });
  theirs = addNote(theirs, { id: 'n1', at: at(1), text: 'Made-up note one.' }) as CallState;
  theirs = addNote(theirs, { id: 'n2', at: at(2), text: 'Made-up note two, from the other tab.' }) as CallState;
  theirs = { ...theirs, changedAt: at(5) };
  const m = mergeCalls(mine, theirs);
  assert.deepEqual(m.notes.map(n => n.id), ['n1', 'n2', 'n3']);
  assert.deepEqual(m.readThrough, { q: 1 }, 'read through n1 only: n2 came from the other copy');
  // A note changed in the other copy is not read either.
  const changed = { ...theirs, notes: [theirs.notes[0]!, { ...mine.notes[1]!, text: 'Made-up note three, changed.', editedAt: at(6) }], changedAt: at(6) };
  assert.deepEqual(mergeCalls(mine, changed).readThrough, { q: 1 });
  // With nothing new from the other copy, nothing changes.
  assert.deepEqual(mergeCalls(mine, { ...mine, changedAt: at(7) }).readThrough, { q: 2 });
});

// Readiness plan 5.1 (owner, 6 December 2026): from 80% of either limit the panel says what is left.
test('notesRoom: nothing below 80% of the characters and of the notes; from there, what is left', () => {
  const start = newCall({ processId: 'p', at: at(0), attendees: [], minutes: 30 });
  const fill = (chars: number, count: number) => ({ ...start, notes: Array.from({ length: count }, (_, i) => ({ id: `n${i}`, at: at(1), text: 'x'.repeat(Math.floor(chars / count)) })) });
  assert.equal(NEARLY_FULL, 0.8);
  assert.equal(notesRoom(fill(15_990, 10)), null);
  assert.deepEqual(notesRoom(fill(16_000, 10)), { chars: 4_000, notes: 290 });
  assert.deepEqual(notesRoom(fill(2_400, 240)), { chars: 17_600, notes: 60 }, 'the notes\' count alone');
  assert.equal(notesRoom(fill(2_390, 239)), null);
  assert.equal(CALL_WORDS.nearlyFull(4_000, 290), 'Your notes are nearly full: 4,000 characters or 290 notes left. End the call before then to keep them all.');
  assert.equal(CALL_LIMITS.chars, 20_000);
});

// Readiness plan 1.1: two or more readings failed in a row, with when the last good one was.
test('readFailedRow: with and without a good reading before', () => {
  assert.equal(CALL_WORDS.readFailedRow(2, '10:14'), '2 readings in a row have failed; the last one that worked was at 10:14. Your notes are kept, and you can carry on from the list.');
  assert.equal(CALL_WORDS.readFailedRow(3, null), '3 readings in a row have failed, and none has worked yet on this call. Your notes are kept, and you can carry on from the list.');
});
