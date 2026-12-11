// A reader for "Call measure" files (domain/meeting/measure.ts): several files downloaded from real calls made with the
// panel open, read into one table of measures 4, 5 and 6, for the real calls to come (overnight plan, 9 December 2026).
// Numbers only: a file holds no note, name, question or source, and the table prints nothing but numbers, the planned
// length and the provider. The thresholds are the call replay's own (`CALL_THRESHOLDS`). Measures 1, 2, 3 and 7 need
// the saved notes and a judging run, so they are not in a file and not in the table.
//
// What each measure is, read from a file:
// - 4, answers a person would correct: of the answers stated in the notes (those the review ticks by default), those
//   the analyst left unticked, as saved; a file downloaded before Save says so and is not counted.
// - 5, tokens and calls per 30 minutes: the panel's own use during the call and at its end, over the call's real length.
// - 6, time from a note to the next suggestion: for each note after which "Ask next" changed, the seconds from that note
//   to the change (the first suggestion recorded with one more note before it). A suggestion that follows "Asked" or
//   "Skip" with no new note is not counted. The file cannot tell a reading's own time, so this is the time a person
//   saw, which includes the wait for the next reading.
import { CALL_THRESHOLDS } from './replay.ts';

/** What a file must hold to be read; anything else is refused, never guessed. */
export interface MeasureFile {
  version: 1;
  call: { plannedMinutes: number; minutes: number; provider: string };
  readings: { tokens: number; calls: number };
  suggestions: { n: number; sinceNoteSeconds: number | null; notesBefore: number }[];
  review: { stated: number; untickedStated: number; saved: boolean };
}

const ABOUT = /^Avala OS call measure: numbers only\./;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const obj = (x: unknown): Record<string, unknown> | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : null);

/** Reads one file's JSON; a plain reason when it is not a call measure this reader knows. */
export function readMeasureFile(raw: unknown): MeasureFile | { refused: string } {
  const o = obj(raw);
  if (!o || typeof o.about !== 'string' || !ABOUT.test(o.about)) return { refused: 'not a call measure file' };
  if (o.version !== 1) return { refused: `version ${String(o.version)}, which this reader does not know` };
  const call = obj(o.call), readings = obj(o.readings), review = obj(o.review);
  if (!call || !isNum(call.plannedMinutes) || !isNum(call.minutes) || typeof call.provider !== 'string') return { refused: 'its call is not readable' };
  if (!readings || !isNum(readings.tokens) || !isNum(readings.calls)) return { refused: 'its readings are not readable' };
  if (!review || !isNum(review.stated) || !isNum(review.untickedStated) || typeof review.saved !== 'boolean') return { refused: 'its review is not readable' };
  if (!Array.isArray(o.suggestions)) return { refused: 'its suggestions are not readable' };
  const suggestions = [];
  for (const x of o.suggestions) {
    const s = obj(x);
    if (!s || !isNum(s.n) || !isNum(s.notesBefore) || !(s.sinceNoteSeconds === null || isNum(s.sinceNoteSeconds))) return { refused: 'a suggestion is not readable' };
    suggestions.push({ n: s.n, sinceNoteSeconds: s.sinceNoteSeconds as number | null, notesBefore: s.notesBefore });
  }
  return {
    version: 1,
    call: { plannedMinutes: call.plannedMinutes, minutes: call.minutes, provider: call.provider },
    readings: { tokens: readings.tokens, calls: readings.calls },
    suggestions,
    review: { stated: review.stated, untickedStated: review.untickedStated, saved: review.saved },
  };
}

/** Measure 6's times for one call: for each note after which "Ask next" changed, the seconds to that change. */
export function noteToSuggestion(f: MeasureFile): number[] {
  const out: number[] = [];
  let notes = 0;
  for (const s of [...f.suggestions].sort((a, b) => a.n - b.n)) {
    if (s.notesBefore > notes && s.sinceNoteSeconds !== null) out.push(s.sinceNoteSeconds);
    notes = Math.max(notes, s.notesBefore);
  }
  return out;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const per30 = (x: number, minutes: number) => (minutes > 0 ? Math.round((x * 30) / minutes) : null);
const callsPer = (calls: number, minutes: number) => (minutes > 0 ? Math.round(((calls * 30) / minutes) * 10) / 10 : null);

export interface CallRow {
  name: string; plannedMinutes: number; minutes: number; provider: string;
  /** Measure 4: unticked of stated, or null before Save. */
  corrected: { rejected: number; stated: number } | null;
  /** Measure 5. */
  tokensPer30: number | null; callsPer30: number | null;
  /** Measure 6: the median, and how many times it is of. */
  medianSeconds: number | null; times: number;
}

export interface MeasureTable {
  rows: CallRow[];
  refused: { name: string; why: string }[];
  all: {
    calls: number; minutes: number;
    corrected: { rejected: number; stated: number; share: number | null; notSaved: number };
    tokensPer30: number | null; callsPer30: number | null;
    medianSeconds: number | null; slowestSeconds: number | null; times: number;
    passed: { corrected: boolean | null; tokens: boolean | null; calls: boolean | null; time: boolean | null };
  };
}

/** The table across files, each given with a name (the file's name) and its parsed JSON. */
export function measureTable(files: { name: string; json: unknown }[]): MeasureTable {
  const rows: CallRow[] = [];
  const refused: { name: string; why: string }[] = [];
  const allTimes: number[] = [];
  let tokens = 0, calls = 0, minutes = 0, rejected = 0, stated = 0, notSaved = 0;
  for (const { name, json } of files) {
    const f = readMeasureFile(json);
    if ('refused' in f) { refused.push({ name, why: f.refused }); continue; }
    const times = noteToSuggestion(f);
    allTimes.push(...times);
    tokens += f.readings.tokens; calls += f.readings.calls; minutes += f.call.minutes;
    if (f.review.saved) { rejected += f.review.untickedStated; stated += f.review.stated; } else notSaved++;
    rows.push({
      name, plannedMinutes: f.call.plannedMinutes, minutes: f.call.minutes, provider: f.call.provider,
      corrected: f.review.saved ? { rejected: f.review.untickedStated, stated: f.review.stated } : null,
      tokensPer30: per30(f.readings.tokens, f.call.minutes), callsPer30: callsPer(f.readings.calls, f.call.minutes),
      medianSeconds: median(times), times: times.length,
    });
  }
  const share = stated ? rejected / stated : null;
  const tokensPer30 = per30(tokens, minutes);
  const callsPer30 = callsPer(calls, minutes);
  const med = median(allTimes);
  return {
    rows, refused,
    all: {
      calls: rows.length, minutes,
      corrected: { rejected, stated, share, notSaved },
      tokensPer30, callsPer30,
      medianSeconds: med, slowestSeconds: allTimes.length ? Math.max(...allTimes) : null, times: allTimes.length,
      passed: {
        corrected: share === null ? null : share <= CALL_THRESHOLDS.corrected,
        tokens: tokensPer30 === null ? null : tokensPer30 <= CALL_THRESHOLDS.tokensPerThirtyMinutes,
        calls: callsPer30 === null ? null : callsPer30 <= CALL_THRESHOLDS.callsPerThirtyMinutes,
        time: med === null ? null : med <= CALL_THRESHOLDS.medianSeconds,
      },
    },
  };
}

const pct = (x: number | null) => (x === null ? 'not measured' : `${Math.round(x * 1000) / 10}%`);
const mark = (x: boolean | null) => (x === null ? 'not measured' : x ? 'met' : 'NOT MET');
const cell = (x: number | null) => (x === null ? '–' : String(x));

/** The table as Markdown, with one line per measure across all the calls under it. */
export function tableText(t: MeasureTable): string {
  const a = t.all;
  const lines = [
    `Call measures from ${a.calls} ${a.calls === 1 ? 'call' : 'calls'}, ${a.minutes} minutes in all. Numbers only.`,
    '',
    '| File | Planned | Minutes | Provider | 4. Corrected, of stated | 5. Tokens per 30 min | 5. Calls per 30 min | 6. Median seconds (times) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...t.rows.map(r => `| ${r.name} | ${r.plannedMinutes} | ${r.minutes} | ${r.provider} | ${r.corrected ? `${r.corrected.rejected} of ${r.corrected.stated}` : 'not saved'} | ${cell(r.tokensPer30)} | ${cell(r.callsPer30)} | ${cell(r.medianSeconds)} (${r.times}) |`),
    '',
    `4. Answers a person would correct, among those stated in the notes: ${a.corrected.rejected} of ${a.corrected.stated} (${pct(a.corrected.share)}; working threshold ${pct(CALL_THRESHOLDS.corrected)} or fewer): ${mark(a.passed.corrected)}.${a.corrected.notSaved ? ` Not counted: ${a.corrected.notSaved} ${a.corrected.notSaved === 1 ? 'file' : 'files'} downloaded before Save.` : ''}`,
    `5. Per 30 minutes: ${a.tokensPer30 ?? 'not measured'} tokens (working threshold ${CALL_THRESHOLDS.tokensPerThirtyMinutes} or fewer): ${mark(a.passed.tokens)}; ${a.callsPer30 ?? 'not measured'} calls (${CALL_THRESHOLDS.callsPerThirtyMinutes} or fewer): ${mark(a.passed.calls)}.`,
    `6. Time from a note to the next change of "Ask next": median ${a.medianSeconds ?? 'not measured'} seconds over ${a.times} ${a.times === 1 ? 'time' : 'times'} (working threshold ${CALL_THRESHOLDS.medianSeconds} or less): ${mark(a.passed.time)}; slowest ${a.slowestSeconds ?? 'not measured'} seconds. This is the time a person saw, the wait for the next reading included.`,
    'Measures 1, 2, 3 and 7 need the saved notes and a judging run: not in these files.',
  ];
  if (t.refused.length) lines.push('', ...t.refused.map(r => `Not read: ${r.name}: ${r.why}.`));
  return `${lines.join('\n')}\n`;
}
