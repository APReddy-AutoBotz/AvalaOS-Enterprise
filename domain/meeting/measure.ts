// The "Call measure" download (calls' readiness plan, section 4, "Real calls still needed"; tranche 3, calls' accuracy
// plan, 9 December 2026). A real call made with the panel open can be measured without its notes leaving the device:
// the analyst downloads this file from the review, or after Save, and sends it in. It holds numbers only. A question is
// named by its kind and a number in the order it was first suggested ("list #3"), never by its words or its key, since
// a key raised from the notes holds the question's words (`said:…`). No note's text, no person's name (attendees are
// counted by kind), no source title and no email address can reach it. Measures 1, 2 and 7 need the saved notes and a
// judging run, so they are not in it; the file says so.
//
// The suggestions are recorded as the panel shows them (`noteShown`), in the browser only, with the call.
import type { QOwner } from '../questions/triage.ts';
import type { CallState } from './kept.ts';
import type { Suggestion } from './panel.ts';
import type { Review } from './review.ts';
import { transcriptLines } from './transcript.ts';

/** One suggestion as the panel showed it: the card's key stays on the device; the file names it by kind and number. */
export interface Shown {
  key: string;
  from: Suggestion['from'];
  toConfirm?: true;
  /** When it was first shown (ISO). */
  at: string;
}

/** At most this many suggestions are recorded for one call. */
export const SHOWN_CAP = 400;

/**
 * Records the panel's "Ask next" when it changes: a new entry when the question (or where it came from) differs from
 * the last one recorded. The same call back when nothing changed, so a page that calls this on every render writes
 * nothing. `changedAt` is not moved: a merge with another tab still follows the notes.
 */
export function noteShown(s: CallState, sug: Suggestion | null, at: string): CallState {
  if (!sug) return s;
  const shown = s.shown ?? [];
  const last = shown.at(-1);
  if (last && last.key === sug.card.key && last.from === sug.from && Boolean(last.toConfirm) === Boolean(sug.toConfirm)) return s;
  if (shown.length >= SHOWN_CAP) return s;
  return { ...s, shown: [...shown, { key: sug.card.key, from: sug.from, ...(sug.toConfirm ? { toConfirm: true as const } : {}), at }] };
}

const sameSuggestion = (a: Shown, b: Shown) => a.key === b.key && a.from === b.from && Boolean(a.toConfirm) === Boolean(b.toConfirm);

/**
 * Two tabs' records of one call, joined (review chat, 9 December 2026): in time order, without repeats. An entry the
 * same as the one just before it in time (the same question, shown the same way, as both tabs showed it) is a repeat,
 * as `noteShown` would treat it; the earlier is kept. At most `SHOWN_CAP`, the earliest kept.
 */
export function mergeShown(a: readonly Shown[], b: readonly Shown[]): Shown[] {
  const all = [...a, ...b].sort((x, y) => Date.parse(x.at) - Date.parse(y.at) || x.key.localeCompare(y.key));
  const out: Shown[] = [];
  for (const x of all) {
    const last = out.at(-1);
    if (last && sameSuggestion(last, x)) continue;
    out.push(x);
    if (out.length === SHOWN_CAP) break;
  }
  return out;
}

const FROMS: readonly Suggestion['from'][] = ['list', 'note', 'raised', 'pinned'];

/** The recorded suggestions as read back from the browser: anything malformed is left out. */
export function readShown(raw: unknown): Shown[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
    .filter(x => typeof x.key === 'string' && x.key && FROMS.includes(x.from as Suggestion['from']) && typeof x.at === 'string' && !Number.isNaN(Date.parse(x.at)))
    .slice(0, SHOWN_CAP)
    .map(x => ({ key: x.key as string, from: x.from as Suggestion['from'], ...(x.toConfirm === true ? { toConfirm: true as const } : {}), at: x.at as string }));
}

/** A question's kind, from the start of its key: never the rest of the key. */
const KIND: Record<string, string> = { item: 'list', input: 'input', shape: 'shape', said: 'raised', own: 'own', conflict: 'conflict', start: 'start' };
const kindOf = (key: string) => KIND[key.split(':')[0]!] ?? 'other';

export interface CallMeasure {
  about: string;
  version: 1;
  call: {
    plannedMinutes: number; minutes: number; people: Record<QOwner, number>; provider: string;
    /** Run "Ask only" (12 to 13 December 2026, block 1): no notes and no reading during the call, so it is counted apart. */
    askOnly: boolean;
  };
  notes: { count: number; spoken: number; characters: number };
  readings: { count: number; tokens: number; calls: number; perThirtyMinutes: { tokens: number; calls: number } | null };
  suggestions: {
    n: number;
    /** The question's kind and its number among that kind, in the order first suggested: "list #3". */
    question: string;
    from: Suggestion['from'];
    toConfirm: boolean;
    atSeconds: number;
    /** Seconds from the newest note before it (measure 6); null when no note came before it. */
    sinceNoteSeconds: number | null;
    notesBefore: number;
    asked: boolean;
  }[];
  counts: { suggested: number; questions: number; asked: number; skipped: number; leftWithSomeone: number; raised: number; wanted: number; notRight: number };
  review: {
    answersFound: number; stated: number; inferred: number; ticked: number; unticked: number;
    /** Stated in the notes and unticked: what stands in for measure 4 (answers a person would correct). */
    untickedStated: number;
    checkThisOne: number; heldBack: number; choicesToPick: number; keptOpen: number; leftWithSomeone: number; wantedFound: number;
    saved: boolean;
  };
  /**
   * "The meeting is over: I am finishing my notes" (round 2 of 11 to 12 December 2026): when it was pressed, and the
   * notes and the questions marked Asked before it and after it. Null when it was not pressed. It answers the owner's
   * question of whether an analyst keeps up: what was typed while people talked, and what was finished after.
   */
  meetingOver: {
    atSeconds: number;
    /** Minutes from the press to the end of the call (or to now, when it has not ended). */
    minutesAfter: number;
    notesBefore: number; notesAfter: number;
    charactersBefore: number; charactersAfter: number;
    /** Notes typed before the press and changed after it. */
    notesChangedAfter: number;
    askedBefore: number; askedAfter: number;
  } | null;
  /**
   * The meeting's transcript, added after the call: its size, how many questions were read against it, in how many
   * presses and requests, what that cost, and how many answers it gave. Null when none was added. Numbers only.
   */
  transcript: { passages: number; characters: number; questionsRead: number; readings: number; tokens: number; calls: number; answersFound: number } | null;
  notInThisFile: string;
}

/** The words of the file and of the screens (for the owner). */
export const MEASURE_WORDS = {
  about: 'Avala OS call measure: numbers only. It holds no note, no name, no question and no source.',
  notInThisFile: 'Measures 1, 2 and 7 (a suggestion already answered by the notes before it, a raised question answered soon after, a planted instruction followed) need the saved notes and a judging run, so they are not in this file.',
  button: 'Download the call\'s measure',
  help: 'Numbers only, to measure how the panel did: no notes, no names and no questions.',
};

const secondsBetween = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));

/**
 * The file. `review` and `ticked`: the review as built and the entries ticked (as they stand on the review, or as
 * saved); `provider`: the workspace's own provider, null on the platform key, undefined while the page has not read it
 * ("not known"); `at`: when the call ended, if it has not.
 */
export function callMeasure(s: CallState, a: { review: Review; ticked: ReadonlySet<string>; saved: boolean; provider: string | null | undefined; at: string }): CallMeasure {
  const end = s.endedAt ?? a.at;
  const minutes = Math.round(secondsBetween(s.startedAt, end) / 60);
  const people: Record<QOwner, number> = { business: 0, it: 0, finance: 0 };
  for (const x of s.attendees) people[x.kind] = (people[x.kind] ?? 0) + 1;
  const numbered = new Map<string, string>();
  const perKind = new Map<string, number>();
  const label = (key: string) => {
    if (!numbered.has(key)) { const k = kindOf(key); const n = (perKind.get(k) ?? 0) + 1; perKind.set(k, n); numbered.set(key, `${k} #${n}`); }
    return numbered.get(key)!;
  };
  const notesByTime = [...s.notes].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  const suggestions = (s.shown ?? []).map((x, i) => {
    const before = notesByTime.filter(n => Date.parse(n.at) <= Date.parse(x.at));
    const newest = before.at(-1);
    return {
      n: i + 1, question: label(x.key), from: x.from, toConfirm: Boolean(x.toConfirm),
      atSeconds: secondsBetween(s.startedAt, x.at), sinceNoteSeconds: newest ? secondsBetween(newest.at, x.at) : null,
      notesBefore: before.length, asked: s.asked.includes(x.key),
    };
  });
  const answers = a.review.answers;
  const ticked = answers.filter(x => a.ticked.has(x.id));
  return {
    about: MEASURE_WORDS.about,
    version: 1,
    call: { plannedMinutes: s.minutes, minutes, people, provider: a.provider === undefined ? 'not known' : a.provider ?? 'platform', askOnly: Boolean(s.askOnly) },
    notes: { count: s.notes.length, spoken: s.notes.filter(n => n.spoken).length, characters: s.notes.reduce((t, n) => t + n.text.length, 0) },
    readings: {
      count: s.readings, tokens: s.use.tokens, calls: s.use.calls,
      perThirtyMinutes: minutes > 0 ? { tokens: Math.round((s.use.tokens * 30) / minutes), calls: Math.round(((s.use.calls * 30) / minutes) * 10) / 10 } : null,
    },
    suggestions,
    counts: {
      suggested: suggestions.length, questions: numbered.size, asked: s.asked.length, skipped: s.skipped.length, leftWithSomeone: s.leftWith.length,
      raised: s.raised.length, wanted: s.wanted.length, notRight: s.dismissed.length,
    },
    review: {
      answersFound: answers.length, stated: answers.filter(x => x.certainty === 'stated').length, inferred: answers.filter(x => x.certainty === 'inferred').length,
      ticked: ticked.length, unticked: answers.length - ticked.length,
      untickedStated: answers.filter(x => x.certainty === 'stated' && !a.ticked.has(x.id)).length,
      checkThisOne: answers.filter(x => x.checkWhole).length, heldBack: answers.filter(x => x.heldBack).length,
      choicesToPick: a.review.choose.length, keptOpen: a.review.keepOpen.length, leftWithSomeone: a.review.leftWith.length, wantedFound: a.review.wanted.length,
      saved: a.saved,
    },
    meetingOver: overOf(s, end),
    transcript: transcriptOf(s),
    notInThisFile: MEASURE_WORDS.notInThisFile,
  };
}

/** The transcript's numbers: never a word of it, nor its title or file name. */
function transcriptOf(s: CallState): CallMeasure['transcript'] {
  const t = s.transcript;
  if (!t) return null;
  const lines = transcriptLines(t);
  const ids = new Set(lines.map(l => l.id));
  return {
    passages: lines.length, characters: lines.reduce((n, l) => n + l.text.length, 0), questionsRead: t.readKeys.length,
    readings: t.readings, tokens: t.use.tokens, calls: t.use.calls, answersFound: s.found.filter(f => ids.has(f.noteId)).length,
  };
}

/** The notes and Asked marks either side of "The meeting is over", by their own times. */
function overOf(s: CallState, end: string): CallMeasure['meetingOver'] {
  const o = s.meetingOver;
  if (!o) return null;
  const at = Date.parse(o.at);
  const before = s.notes.filter(n => Date.parse(n.at) <= at), after = s.notes.filter(n => Date.parse(n.at) > at);
  const chars = (ns: typeof s.notes) => ns.reduce((t, n) => t + n.text.length, 0);
  const askedThen = new Set(o.asked);
  return {
    atSeconds: secondsBetween(s.startedAt, o.at), minutesAfter: Math.round(secondsBetween(o.at, end) / 60),
    notesBefore: before.length, notesAfter: after.length, charactersBefore: chars(before), charactersAfter: chars(after),
    notesChangedAfter: before.filter(n => n.editedAt && Date.parse(n.editedAt) > at).length,
    askedBefore: s.asked.filter(k => askedThen.has(k)).length, askedAfter: s.asked.filter(k => !askedThen.has(k)).length,
  };
}

/** The file's name: the day only, never the process's name. */
export function measureFileName(m: { startedAt: string }): string {
  return `call-measure-${m.startedAt.slice(0, 10)}.json`;
}

export const measureJson = (m: CallMeasure): string => `${JSON.stringify(m, null, 2)}\n`;
