// The "Call measure" download (tranche 3, calls' accuracy plan, 9 December 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Card } from '../discovery/card.ts';
import { addNote, mergeCalls, newCall, readCall, type CallState } from './kept.ts';
import type { Suggestion } from './panel.ts';
import type { Review, ReviewAnswer } from './review.ts';
import { callMeasure, measureFileName, measureJson, MEASURE_WORDS, mergeShown, noteShown, readShown, SHOWN_CAP, type Shown } from './measure.ts';

const T0 = '2026-12-09T10:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(T0) + seconds * 1000).toISOString();
const card = (key: string, question: string): Card => ({ key, group: 'decides', origin: { kind: 'gap', gap: 'Not recorded' }, question, why: 'It decides it.', target: { kind: 'meta', field: 'owner' }, updates: [], answer: 'words' } as unknown as Card);
const sug = (key: string, question: string, from: Suggestion['from'] = 'list', toConfirm = false): Suggestion =>
  ({ card: card(key, question), owner: 'business', from, ...(toConfirm ? { toConfirm: { display: 'x', quote: 'x', noteId: 'n1' } } : {}) });

/** A call with names, words and an email address everywhere the file must not reach. */
function call(): CallState {
  let s = newCall({ processId: 'p-1', at: T0, attendees: [{ kind: 'business', name: 'Ruth Okafor' }, { kind: 'it', name: 'Dev Patel' }, { kind: 'business' }], minutes: 30 });
  const notes: [number, string, boolean?][] = [
    [30, 'Ruth Okafor owns onboarding as a whole; write to ruth@example.com'],
    [90, 'About 25 new starters a month', true],
    [200, 'The payroll administrator adds the starter to payroll'],
  ];
  for (const [i, [sec, text, spoken]] of notes.entries()) {
    const r = addNote(s, { id: `n${i + 1}`, at: at(sec), text, ...(spoken ? { spoken: true } : {}), speaker: 'Ruth Okafor' });
    assert.equal(typeof r, 'object'); s = r as CallState;
  }
  s = noteShown(s, sug('item:gap:unknown_value:meta::owner', 'Who owns this process as a whole?'), at(10));
  s = noteShown(s, sug('item:gap:unknown_value:meta::owner', 'Who owns this process as a whole?'), at(20)); // the same: nothing new
  s = noteShown(s, sug('said:who signs off the payroll export for ruth okafor', 'Who signs off the payroll export for Ruth Okafor?', 'raised'), at(100));
  s = noteShown(s, sug('input:volume', 'About how many cases?', 'list', true), at(140));
  s = noteShown(s, sug('said:does dev patel approve the laptop', 'Does Dev Patel approve the laptop?', 'raised'), at(230));
  return {
    ...s, readings: 4, use: { tokens: 42_000, calls: 12 }, asked: ['item:gap:unknown_value:meta::owner', 'input:volume'], skipped: ['said:does dev patel approve the laptop'],
    leftWith: [{ key: 'item:q-3', name: 'Dev Patel' }], dismissed: ['answer:x|n1'], endedAt: at(25 * 60),
  };
}
const answer = (id: string, certainty: 'stated' | 'inferred', more: Partial<ReviewAnswer> = {}): ReviewAnswer => ({
  id: `answer:${id}`, key: id, question: 'Who owns this process as a whole?', display: 'Ruth Okafor', quote: 'Ruth Okafor owns onboarding', noteId: 'n1', time: '10:00',
  certainty, ticked: certainty === 'stated', record: 'Ruth Okafor', input: false, heldBack: false, checkWhole: false, line: null, needsPeriod: false, needsUnit: false, ...more,
});
const review: Review = {
  answers: [answer('owner', 'stated'), answer('volume', 'stated'), answer('role', 'inferred'), answer('objective', 'stated', { checkWhole: true, ticked: false })],
  choose: [], keepOpen: [{ id: 'keep:said:x', key: 'said:x', question: 'Who signs off the payroll export for Ruth Okafor?', asked: true, ticked: true, own: false }],
  own: [], leftWith: [{ id: 'left:item:q-3', key: 'item:q-3', question: 'q', name: 'Dev Patel', ticked: true }], wanted: [], shape: false,
};

test('the file holds numbers and kinds only: no note, name, question, key, title or email address', () => {
  const m = callMeasure(call(), { review, ticked: new Set(['answer:owner']), saved: false, provider: 'azure-openai', at: at(26 * 60) });
  const text = measureJson(m);
  for (const never of ['Ruth', 'Okafor', 'Dev', 'Patel', '@', 'example.com', 'onboarding', 'payroll', 'owns', 'starters', 'signs off', 'laptop', 'Who owns', 'meta::owner', 'said:', 'item:', 'q-3', 'n1', 'p-1']) {
    assert.ok(!text.includes(never), `"${never}" must not be in the file`);
  }
  assert.equal(m.about, MEASURE_WORDS.about);
  assert.equal(m.notInThisFile, MEASURE_WORDS.notInThisFile);
  assert.equal(measureFileName(call()), 'call-measure-2026-12-09.json');
});

test('the call, its notes and its readings, in numbers; per 30 minutes from the minutes it ran', () => {
  const m = callMeasure(call(), { review, ticked: new Set(), saved: true, provider: null, at: at(99 * 60) });
  assert.deepEqual(m.call, { plannedMinutes: 30, minutes: 25, people: { business: 2, it: 1, finance: 0 }, provider: 'platform', askOnly: false });
  assert.deepEqual(m.notes, { count: 3, spoken: 1, characters: call().notes.reduce((t, n) => t + n.text.length, 0) });
  assert.deepEqual(m.readings, { count: 4, tokens: 42_000, calls: 12, perThirtyMinutes: { tokens: 50_400, calls: 14.4 } });
  assert.equal(callMeasure(call(), { review, ticked: new Set(), saved: true, provider: undefined, at: T0 }).call.provider, 'not known');
});

test('each suggestion once, named by kind and number, with its timing against the notes (measure 6)', () => {
  const m = callMeasure(call(), { review, ticked: new Set(), saved: false, provider: null, at: T0 });
  assert.deepEqual(m.suggestions, [
    { n: 1, question: 'list #1', from: 'list', toConfirm: false, atSeconds: 10, sinceNoteSeconds: null, notesBefore: 0, asked: true },
    { n: 2, question: 'raised #1', from: 'raised', toConfirm: false, atSeconds: 100, sinceNoteSeconds: 10, notesBefore: 2, asked: false },
    { n: 3, question: 'input #1', from: 'list', toConfirm: true, atSeconds: 140, sinceNoteSeconds: 50, notesBefore: 2, asked: true },
    { n: 4, question: 'raised #2', from: 'raised', toConfirm: false, atSeconds: 230, sinceNoteSeconds: 30, notesBefore: 3, asked: false },
  ]);
  assert.deepEqual(m.counts, { suggested: 4, questions: 4, asked: 2, skipped: 1, leftWithSomeone: 1, raised: 0, wanted: 0, notRight: 1 });
});

test('the review: found, stated and inferred, ticked as they stand or as saved; unticked stated answers stand in for measure 4', () => {
  const asShown = callMeasure(call(), { review, ticked: new Set(['answer:owner', 'answer:volume']), saved: false, provider: null, at: T0 }).review;
  assert.deepEqual(asShown, { answersFound: 4, stated: 3, inferred: 1, ticked: 2, unticked: 2, untickedStated: 1, checkThisOne: 1, heldBack: 0, choicesToPick: 0, keptOpen: 1, leftWithSomeone: 1, wantedFound: 0, saved: false });
  const saved = callMeasure(call(), { review, ticked: new Set(['answer:owner']), saved: true, provider: null, at: T0 }).review;
  assert.deepEqual([saved.ticked, saved.untickedStated, saved.saved], [1, 2, true]);
});

test('recording: nothing for no suggestion or the same one; a new entry when it comes from elsewhere or turns to confirming; a cap', () => {
  const s = newCall({ processId: 'p', at: T0, attendees: [], minutes: 30 });
  assert.equal(noteShown(s, null, T0), s);
  const one = noteShown(s, sug('input:volume', 'q'), T0);
  assert.equal(noteShown(one, sug('input:volume', 'q'), at(5)), one);
  assert.equal(noteShown(one, sug('input:volume', 'q', 'list', true), at(5)).shown!.length, 2);
  assert.equal(noteShown(one, sug('input:volume', 'q', 'pinned'), at(5)).shown!.length, 2);
  assert.equal(one.changedAt, s.changedAt, 'a merge with another tab still follows the notes');
  let full = s;
  for (let i = 0; i < SHOWN_CAP + 5; i++) full = noteShown(full, sug(`input:k${i}`, 'q'), at(i));
  assert.equal(full.shown!.length, SHOWN_CAP);
});

test('kept with the call: read back from the browser, malformed entries left out, and kept through a merge', () => {
  const s = call();
  const back = readCall(JSON.parse(JSON.stringify(s)), 'p-1')!;
  assert.deepEqual(back.shown, s.shown);
  assert.deepEqual(readShown([{ key: 'input:volume', from: 'list', at: T0 }, { key: '', from: 'list', at: T0 }, { key: 'x', from: 'elsewhere', at: T0 }, { key: 'x', from: 'list', at: 'not a time' }, null, 'x']),
    [{ key: 'input:volume', from: 'list', at: T0 }]);
  assert.equal(readCall(JSON.parse(JSON.stringify({ ...s, shown: undefined })), 'p-1')!.shown, undefined);
  const older = { ...s, changedAt: T0 };
  assert.deepEqual(mergeCalls(older, { ...s, changedAt: at(9999) }).shown, s.shown);
});

test('two tabs: the merge joins both records in time order, without repeats, whichever tab holds the newer note', () => {
  // The review chat's case (9 December 2026): each tab recorded suggestions; the other tab then took a newer note.
  const start = newCall({ processId: 'p', at: T0, attendees: [], minutes: 30 });
  let mine = noteShown(start, sug('input:volume', 'q'), at(10));
  mine = noteShown(mine, sug('item:q-1', 'q'), at(40));
  let theirs = noteShown(start, sug('input:volume', 'q'), at(12)); // the same suggestion, shown in the other tab too
  theirs = noteShown(theirs, sug('shape:start', 'q'), at(25));
  theirs = addNote(theirs, { id: 'n9', at: at(50), text: 'a newer note' }) as CallState;
  const want: Shown[] = [{ key: 'input:volume', from: 'list', at: at(10) }, { key: 'shape:start', from: 'list', at: at(25) }, { key: 'item:q-1', from: 'list', at: at(40) }];
  assert.deepEqual(mergeCalls(mine, theirs).shown, want);
  assert.deepEqual(mergeCalls(theirs, mine).shown, want);
  // Shown again later, after something else: not a repeat, so it stays.
  assert.equal(mergeShown(want, [{ key: 'input:volume', from: 'list', at: at(60) }]).length, 4);
  // Turning to confirm, or coming from elsewhere, is a new entry.
  assert.equal(mergeShown(want, [{ key: 'item:q-1', from: 'list', toConfirm: true, at: at(41) }]).length, 4);
  // Neither tab recorded any: no list at all.
  assert.equal(mergeCalls(start, theirs.shown ? { ...theirs, shown: undefined } : theirs).shown, undefined);
  // The cap holds across both.
  const many = (from: number) => Array.from({ length: SHOWN_CAP }, (_, i) => ({ key: `input:k${from + i}`, from: 'list' as const, at: at(from + i) }));
  assert.equal(mergeShown(many(0), many(SHOWN_CAP)).length, SHOWN_CAP);
});
