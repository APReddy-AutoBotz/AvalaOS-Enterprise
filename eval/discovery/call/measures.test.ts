// The reader for "Call measure" files, on made-up files only (overnight plan, 9 December 2026). No AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addNote, newCall, type CallState } from '../../../domain/meeting/kept.ts';
import { callMeasure, measureJson, MEASURE_WORDS, noteShown } from '../../../domain/meeting/measure.ts';
import type { Card } from '../../../domain/discovery/card.ts';
import type { Suggestion } from '../../../domain/meeting/panel.ts';
import type { Review } from '../../../domain/meeting/review.ts';
import { CALL_THRESHOLDS } from './replay.ts';
import { measureTable, noteToSuggestion, readMeasureFile, tableText, type MeasureFile } from './measures.ts';

/** A made-up file: only the fields the reader reads, with the file's own opening line. */
function file(a: { planned?: number; minutes: number; tokens: number; calls: number; stated: number; unticked: number; saved?: boolean; sug: [number, number | null][] }) {
  return {
    about: MEASURE_WORDS.about, version: 1,
    call: { plannedMinutes: a.planned ?? 30, minutes: a.minutes, people: { business: 1, it: 0, finance: 0 }, provider: 'platform' },
    notes: { count: 3, spoken: 0, characters: 120 },
    readings: { count: 4, tokens: a.tokens, calls: a.calls, perThirtyMinutes: null },
    suggestions: a.sug.map(([notesBefore, since], i) => ({ n: i + 1, question: `list #${i + 1}`, from: 'list', toConfirm: false, atSeconds: i * 30, sinceNoteSeconds: since, notesBefore, asked: false })),
    counts: { suggested: a.sug.length, questions: a.sug.length, asked: 0, skipped: 0, leftWithSomeone: 0, raised: 0, wanted: 0, notRight: 0 },
    review: { answersFound: a.stated, stated: a.stated, inferred: 0, ticked: a.stated - a.unticked, unticked: a.unticked, untickedStated: a.unticked, checkThisOne: 0, heldBack: 0, choicesToPick: 0, keptOpen: 0, leftWithSomeone: 0, wantedFound: 0, saved: a.saved ?? true },
    notInThisFile: MEASURE_WORDS.notInThisFile,
  };
}

test('measure 6: for each note after which "Ask next" changed, the seconds to that change; one after "Asked" with no new note is not counted', () => {
  const f = readMeasureFile(file({ minutes: 10, tokens: 0, calls: 0, stated: 0, unticked: 0, sug: [[0, null], [1, 8], [1, 70], [2, 12], [4, 30], [4, 90]] })) as MeasureFile;
  assert.deepEqual(noteToSuggestion(f), [8, 12, 30]);
});

test('the table across three calls: measures 4, 5 and 6 with the replay\'s own thresholds', () => {
  const t = measureTable([
    { name: 'a.json', json: file({ minutes: 30, tokens: 90_000, calls: 30, stated: 6, unticked: 1, sug: [[1, 10], [2, 14]] }) },
    { name: 'b.json', json: file({ planned: 45, minutes: 60, tokens: 150_000, calls: 50, stated: 4, unticked: 0, sug: [[1, 20], [3, 40]] }) },
    { name: 'c.json', json: file({ minutes: 15, tokens: 30_000, calls: 10, stated: 3, unticked: 3, saved: false, sug: [[1, 9]] }) },
  ]);
  assert.equal(t.rows.length, 3);
  assert.deepEqual(t.rows.map(r => r.corrected), [{ rejected: 1, stated: 6 }, { rejected: 0, stated: 4 }, null]);
  assert.deepEqual(t.rows.map(r => [r.tokensPer30, r.callsPer30]), [[90_000, 30], [75_000, 25], [60_000, 20]]);
  assert.deepEqual(t.rows.map(r => [r.medianSeconds, r.times]), [[12, 2], [30, 2], [9, 1]]);
  // Across the calls: by the total minutes, not an average of averages.
  assert.equal(t.all.minutes, 105);
  assert.equal(t.all.tokensPer30, Math.round((270_000 * 30) / 105));
  assert.equal(t.all.callsPer30, Math.round(((90 * 30) / 105) * 10) / 10);
  assert.deepEqual(t.all.corrected, { rejected: 1, stated: 10, share: 0.1, notSaved: 1 });
  assert.equal(t.all.medianSeconds, 14);
  assert.equal(t.all.slowestSeconds, 40);
  assert.deepEqual(t.all.passed, { corrected: true, tokens: true, calls: true, time: true });
  const text = tableText(t);
  assert.match(text, /^Call measures from 3 calls, 105 minutes in all\. Numbers only\./);
  assert.ok(text.includes('| a.json | 30 | 30 | platform | 1 of 6 | 90000 | 30 | 12 (2) |'));
  assert.ok(text.includes('| c.json | 30 | 15 | platform | not saved |'));
  assert.ok(text.includes('4. Answers a person would correct, among those stated in the notes: 1 of 10 (10%; working threshold 20% or fewer): met. Not counted: 1 file downloaded before Save.'));
  assert.ok(text.includes(`working threshold ${CALL_THRESHOLDS.medianSeconds} or less): met; slowest 40 seconds.`));
});

test('over a threshold says NOT MET; nothing to measure says so', () => {
  const t = measureTable([{ name: 'slow.json', json: file({ minutes: 20, tokens: 160_000, calls: 60, stated: 5, unticked: 2, sug: [[1, 45]] }) }]);
  assert.deepEqual(t.all.passed, { corrected: false, tokens: false, calls: false, time: false });
  assert.ok(tableText(t).includes('NOT MET'));
  const none = measureTable([]);
  assert.deepEqual(none.all.passed, { corrected: null, tokens: null, calls: null, time: null });
  assert.ok(tableText(none).includes('not measured'));
});

test('a file that is not a call measure, or of another version, is named and not read; nothing is guessed', () => {
  const t = measureTable([
    { name: 'other.json', json: { hello: 1 } },
    { name: 'broken.json', json: null },
    { name: 'v2.json', json: { ...file({ minutes: 1, tokens: 0, calls: 0, stated: 0, unticked: 0, sug: [] }), version: 2 } },
    { name: 'bad.json', json: { ...file({ minutes: 1, tokens: 0, calls: 0, stated: 0, unticked: 0, sug: [] }), readings: { tokens: -1, calls: 0 } } },
  ]);
  assert.equal(t.rows.length, 0);
  assert.deepEqual(t.refused, [
    { name: 'other.json', why: 'not a call measure file' },
    { name: 'broken.json', why: 'not a call measure file' },
    { name: 'v2.json', why: 'version 2, which this reader does not know' },
    { name: 'bad.json', why: 'its readings are not readable' },
  ]);
  assert.ok(tableText(t).includes('Not read: v2.json: version 2, which this reader does not know.'));
});

test('a file as the product writes it is read: the reader and the download agree', () => {
  const T0 = '2026-12-09T10:00:00.000Z';
  const at = (sec: number) => new Date(Date.parse(T0) + sec * 1000).toISOString();
  const card = (key: string) => ({ key, group: 'decides', origin: { kind: 'gap', gap: 'x' }, question: 'q', why: 'w', target: { kind: 'meta', field: 'owner' }, updates: [], answer: 'words' }) as unknown as Card;
  const sug = (key: string): Suggestion => ({ card: card(key), owner: 'business', from: 'list' });
  let s = newCall({ processId: 'p-1', at: T0, attendees: [{ kind: 'business' }], minutes: 30 });
  s = noteShown(s, sug('item:a'), at(5));
  s = addNote(s, { id: 'n1', at: at(60), text: 'A made-up note.' }) as CallState;
  s = noteShown(s, sug('item:b'), at(71));
  s = { ...s, use: { tokens: 20_000, calls: 6 }, endedAt: at(10 * 60) };
  const review: Review = { answers: [], choose: [], keepOpen: [], own: [], leftWith: [], wanted: [], shape: false } as unknown as Review;
  const json = JSON.parse(measureJson(callMeasure(s, { review, ticked: new Set(), saved: true, provider: null, at: at(10 * 60) })));
  const t = measureTable([{ name: 'call-measure-2026-12-09.json', json }]);
  assert.deepEqual(t.refused, []);
  assert.deepEqual([t.rows[0]!.minutes, t.rows[0]!.tokensPer30, t.rows[0]!.callsPer30, t.rows[0]!.medianSeconds], [10, 60_000, 18, 11]);
});
