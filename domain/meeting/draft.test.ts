// The words in the call's notes box not yet added as a note (the overnight plan of 13 December 2026, third chat, block
// 1): kept with the call as they are typed, read back from the device, cleared when they become a note, and added as
// the last note at End, so a tab closed or reloaded mid-sentence, or End pressed with words in the box, loses nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDraftAtEnd, addNote, CALL_LIMITS, keepDraft, newCall, readCall, type CallState } from './kept.ts';

const at = '2026-12-13T04:00:00.000Z';
const call = (): CallState => newCall({ processId: 'p1', at, attendees: [{ kind: 'business' }], minutes: 30 });

test('the box\'s words are kept with the call and read back from the device', () => {
  const s = keepDraft(call(), 'Made up: the clerk checks the mand');
  assert.equal(s.draft, 'Made up: the clerk checks the mand');
  assert.equal(readCall(JSON.parse(JSON.stringify(s)), 'p1')!.draft, 'Made up: the clerk checks the mand');
  assert.equal(keepDraft(s, '   ').draft, undefined, 'an empty box keeps nothing');
  assert.equal(readCall({ ...s, draft: 42 }, 'p1')!.draft, undefined, 'what is not text is left out');
  assert.equal(keepDraft(call(), 'x'.repeat(CALL_LIMITS.noteChars + 5)).draft!.length, CALL_LIMITS.noteChars);
});

test('added as a note, the box\'s copy goes; at End, words still in the box are the last note', () => {
  const typed = keepDraft(call(), 'Made up: invoices arrive by email.');
  const added = addNote(typed, { id: 'n-1', at, text: 'Made up: invoices arrive by email.' });
  assert.ok(typeof added !== 'string');
  assert.equal(added.draft, undefined);
  const half = keepDraft(added, 'Made up: exceptions go to the team');
  const ended = addDraftAtEnd(half, '2026-12-13T04:10:00.000Z');
  assert.deepEqual(ended.notes.map(n => n.text), ['Made up: invoices arrive by email.', 'Made up: exceptions go to the team']);
  assert.equal(ended.draft, undefined);
  assert.equal(addDraftAtEnd(added, at), added, 'an empty box adds nothing');
});
