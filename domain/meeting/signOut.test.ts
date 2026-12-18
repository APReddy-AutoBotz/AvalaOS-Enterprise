// The question before signing out names what goes, and offers the notes only when there are some (17 December 2026).
// Without the fix it said "removes its notes" for every call. Made-up words only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addNote, keepDraft, newCall, notesFile, readCall, type CallState, type CallTranscript } from './kept.ts';
import { hasNotes, signOutQuestion, withTyped } from './signOut.ts';

const at = '2026-12-17T09:00:00.000Z';
const start = (askOnly: boolean, processId = 'p-1') => newCall({ processId, at, attendees: [{ kind: 'business', name: 'Priya' }], minutes: 30, askOnly });
const transcript: CallTranscript = { title: 'Made-up transcript', fileName: 'made-up.vtt', format: 'vtt', segments: [{ id: 's1', sourceId: 'transcript', kind: 'utterance', text: 'Made up: good morning.', locator: {} }] } as unknown as CallTranscript;
const asked = (s: CallState): CallState => ({ ...s, asked: ['q:1'], leftWith: [{ key: 'q:2', name: 'Meera' }] });
const typed = (s: CallState): CallState => addNote(s, { id: 'n1', at, text: 'Made up: two days.' }) as CallState;
const saved = (s: CallState): CallState => ({ ...asked(s), transcript, afterSave: { savedAt: at } });

test('an "Ask only" call: no notes named, none offered, and the transcript that goes is named', () => {
  const keep = 'To keep it, cancel and continue the call.';
  assert.deepEqual(signOutQuestion([start(true)]), { line: `You have a call that is not finished. Signing out removes it from this device. ${keep}`, download: false });
  assert.deepEqual(signOutQuestion([asked(start(true))]), { line: `You have a call that is not finished. Signing out removes the record of what you asked from this device. ${keep}`, download: false });
  assert.deepEqual(signOutQuestion([{ ...asked(start(true)), transcript }]), { line: `You have a call that is not finished. Signing out removes the record of what you asked and the meeting's transcript you added from this device. ${keep}`, download: false });
});

test('a call with typed notes: the words approved before, unchanged; a transcript added to it is named too', () => {
  assert.deepEqual(signOutQuestion([typed(start(false))]), { line: 'You have a call that is not finished. Signing out removes its notes from this device.', download: true });
  assert.deepEqual(signOutQuestion([asked(typed(start(false)))]), signOutQuestion([typed(start(false))]));
  assert.deepEqual(signOutQuestion([{ ...typed(start(false)), transcript }]), { line: 'You have a call that is not finished. Signing out removes its notes and the meeting\'s transcript you added from this device.', download: true });
});

test('words typed and not yet added count as notes, and are in the download', () => {
  const s = keepDraft(start(false), 'Made up: half a sentence');
  assert.ok(hasNotes(s));
  assert.equal(signOutQuestion([s])!.download, true);
  assert.match(notesFile(withTyped(s), 'UTC'), /Made up: half a sentence/);
  assert.ok(!hasNotes(start(false)), 'a typed call with nothing typed yet has none');
  assert.equal(signOutQuestion([start(false)])!.download, false);
});

test('a transcript added to a call already saved: the call is not called unfinished', () => {
  assert.deepEqual(signOutQuestion([saved(start(true))]), { line: 'The meeting\'s transcript you added to a saved call is not saved yet. Signing out removes it from this device. To keep it, cancel and continue the call.', download: false });
});

test('several calls, one that cannot be read, and none', () => {
  const two = signOutQuestion([typed(start(false)), { ...asked(start(true, 'p-2')), transcript }])!;
  assert.deepEqual(two, { line: 'You have 2 calls that are not finished. Signing out removes their notes, the record of what you asked and the meeting\'s transcript you added from this device.', download: true });
  assert.equal(readCall({ version: 9 }, 'p-3'), null);
  assert.deepEqual(signOutQuestion([], 1), { line: 'You have a call that is not finished. Signing out removes it from this device. To keep it, cancel and continue the call.', download: false });
  assert.equal(signOutQuestion([], 0), null);
});
