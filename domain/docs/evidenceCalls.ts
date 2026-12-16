// "Calls" in the evidence pack (readiness plan `claude/ba-assistant-readiness-plan-6-dec.md`, item 3.3; tranche 2,
// owner, 7 December 2026, the short form): one block for each call whose notes were saved, with its facts and counts.
// The answers themselves are rows of "Questions answered" (answeredQuestions.ts), which this section points to.
// Read only from the record: the notes' title (when, who saved it), History's line for the call's Save (what was
// planned, the kinds of people, the counts at Save), and who, when and how on each question (item 3.1). Nothing is
// stored for it and nothing is sent to AI. People on the call are counted by kind, never named; who saved the call is
// the name in the title, never an email address.
import type { ProcessModel } from '../processModel/types.ts';
import { readCallNotesTitle, readCallSourceFacts, readCallSummary, readCallTitle, callMinutes, type CallLine } from '../meeting/words.ts';
import { answerParts } from './answeredQuestions.ts';
import type { Cell, DocBuilder } from './tree.ts';

const NOT_RECORDED = 'Not recorded';
const missing = (): Cell => ({ text: NOT_RECORDED, missing: true });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A source as the pack lists it. */
export interface CallSourceRow { key: string; title: string; createdAt: string; archived: boolean; /** What the notes keep about the call (`callSourceFacts`); empty for calls saved before 10 December 2026. */ fileName?: string }

/** One call, read from the record. */
export interface CallBlock {
  key: string;
  title: string;
  archived: boolean;
  by: string | null;
  day: string;
  start: string;
  end: string;
  minutes: number;
  /** What History's line for its Save said; null when no line names these notes. */
  line: CallLine | null;
  /** What was planned and who took part: kept with the notes, else read from History's line; null when neither says. */
  facts: string | null;
  /** The notes say Save recorded nothing in the process, so no History line is expected. */
  nothingRecorded: boolean;
  /**
   * Questions this call answered or left with someone, as the record stands now. Null when the record cannot tell:
   * the call has no quoted answer, so no time to tie by, and the record holds what only a time could tie to it
   * (review chat, 8 December 2026).
   */
  answered: number | null;
  left: number | null;
  /** A call asked without notes ("Ask only"), read from History's line for its Save; its `key` is its transcript's, or empty. */
  askedOnly?: true;
  /** The key the meeting's transcript was kept under, when the call kept one. */
  transcript?: string;
}

/** A call's notes: an answering session's key (`ans-N`) whose title is the call's own. */
const callOf = (s: CallSourceRow) => (/^ans-\d+$/.test(s.key) ? readCallNotesTitle(s.title) : null);

/**
 * The calls, oldest first, each with what the record ties to it. An answer is the call's when it quotes the call's
 * notes ("from ans-N") and was answered on a call (or before "how" was kept). An answer saved by a call that quotes no
 * note (a picked choice, an input) has no source to tie it by, and nor has a question left with someone: each is tied
 * by the time it shares with that call's other answers, since one Save stamps them all with one time (review chat,
 * 7 December 2026). With only one call, a call's answer is that call's. What cannot be tied is counted apart.
 */
export function callBlocks(m: ProcessModel, sources: readonly CallSourceRow[], history: readonly { summary: string }[] | undefined): { calls: CallBlock[]; untied: number } {
  const found = sources
    .map(s => ({ s, t: callOf(s) }))
    .filter((x): x is { s: CallSourceRow; t: NonNullable<ReturnType<typeof callOf>> } => x.t !== null)
    .sort((a, z) => a.s.createdAt.localeCompare(z.s.createdAt) || a.s.key.localeCompare(z.s.key, undefined, { numeric: true }));
  const lines = (history ?? []).map(h => readCallSummary(h.summary)).filter((l): l is CallLine => l !== null);
  // Calls asked without notes (block 3 of the review of 12 December 2026's second pass): read from History's line,
  // each once by its title. Their answers quote the meeting's transcript, which ties them to the call.
  const asked = [...new Map(lines.filter(l => l.asked && readCallTitle(l.asked)).map(l => [l.asked!, l])).values()];
  // Which call a quoted source belongs to: a call's notes are its own; a transcript the call's History line names is its.
  const callOfKey = new Map<string, string>(found.map(x => [x.s.key, x.s.key]));
  for (const l of lines) if (l.transcript && l.notes) { const n = found.find(x => x.s.title === l.notes); if (n) callOfKey.set(l.transcript, n.s.key); }
  for (const l of asked) if (l.transcript) callOfKey.set(l.transcript, askedKey(l));
  const callCount = found.length + asked.length;

  const answered = new Map<string, number>(), left = new Map<string, number>(), times = new Map<string, Set<string>>();
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  const onCall = (how: string | undefined) => how === undefined || how === 'call';
  const rest: { at: string | undefined; kind: 'answered' | 'left'; onCall: boolean }[] = [];

  for (const q of m.openQuestions) {
    if (q.status === 'answered' && onCall(q.answeredHow)) {
      const from = answerParts(q.answer).from;
      const call = from ? callOfKey.get(from) : undefined;
      if (call) {
        add(answered, call);
        if (q.answeredAt) { const t = times.get(call) ?? new Set<string>(); t.add(q.answeredAt); times.set(call, t); }
      } else if (q.answeredHow === 'call') rest.push({ at: q.answeredAt, kind: 'answered', onCall: true });
    } else if (q.status === 'deferred' && q.answeredAt) rest.push({ at: q.answeredAt, kind: 'left', onCall: q.answeredHow === 'call' });
  }
  let untied = 0, untiedLeft = 0;
  for (const r of rest) {
    const byTime = r.at ? [...times].filter(([, t]) => t.has(r.at!)).map(([k]) => k) : [];
    // With only one call, what a call recorded is that call's: an answer, and since block 2 of 10 December 2026 a
    // question left with someone whose record says a call left it.
    const only = callCount === 1 ? (found[0]?.s.key ?? askedKey(asked[0]!)) : null;
    const key = byTime.length === 1 ? byTime[0] : r.onCall && only ? only : null;
    if (key) add(r.kind === 'answered' ? answered : left, key);
    else if (r.kind === 'answered') untied++;
    else untiedLeft++;
  }

  // A call with no time to tie by cannot be given what only a time could tie to it: its count is not told.
  const noTime = (key: string) => !times.get(key)?.size;
  // History's line names the notes by their title. A Save that recorded nothing writes no line, so it never takes
  // one; and where two calls that wrote a line share a title (both saved within the same minute, night 2), a line
  // could be either's, so neither takes one unless their lines say the same.
  const needsLine = found.filter(x => !readCallSourceFacts(x.s.fileName)?.nothingRecorded);
  const lineFor = (title: string): CallLine | null => {
    const same = lines.filter(l => l.notes === title);
    if (needsLine.filter(x => x.s.title === title).length <= 1) return same[0] ?? null;
    return same.length && same.every(l => JSON.stringify(l) === JSON.stringify(same[0])) ? same[0]! : null;
  };
  const calls: CallBlock[] = found.map(({ s, t }) => {
    const kept = readCallSourceFacts(s.fileName);
    const line = kept?.nothingRecorded ? null : lineFor(s.title);
    return {
    key: s.key, title: s.title, archived: s.archived, by: t.by, day: t.day, start: t.start, end: t.end, minutes: callMinutes(t.start, t.end),
    line,
    facts: kept?.facts ?? line?.facts ?? null,
    nothingRecorded: Boolean(kept?.nothingRecorded),
    answered: noTime(s.key) && untied ? null : answered.get(s.key) ?? 0,
    left: noTime(s.key) && untiedLeft ? null : left.get(s.key) ?? 0,
    ...(line?.transcript ? { transcript: line.transcript } : {}),
  };
  });
  for (const l of asked) {
    const t = readCallTitle(l.asked!)!;
    const k = askedKey(l);
    const transcript = l.transcript ? sources.find(x => x.key === l.transcript) : undefined;
    calls.push({
      key: l.transcript ?? '', title: l.asked!, archived: Boolean(transcript?.archived), by: t.by, day: t.day, start: t.start, end: t.end, minutes: callMinutes(t.start, t.end),
      line: l, facts: l.facts, nothingRecorded: false,
      answered: noTime(k) && untied ? null : answered.get(k) ?? 0,
      left: noTime(k) && untiedLeft ? null : left.get(k) ?? 0,
      askedOnly: true, ...(l.transcript ? { transcript: l.transcript } : {}),
    });
  }
  // In the order the calls were held: by day, then start; calls of the same day and start keep the order they had.
  const dayOf = (d: string) => Date.parse(d) || 0;
  calls.sort((a, b) => dayOf(a.day) - dayOf(b.day) || a.start.localeCompare(b.start));
  return { calls, untied };
}

/** The key a call asked without notes is counted under: its title, which no source key can be. */
const askedKey = (l: CallLine) => `asked:${l.asked}`;

/** The words of the section (for the owner). */
export const CALLS_WORDS = {
  title: 'Calls',
  intro: (answeredSection: string) => `Each call whose notes were saved: when it was, who saved it, what was planned and who took part, and what it recorded. The answers themselves are listed under "Questions answered" (section ${answeredSection}). Times are as the person who saved the call wrote them, on their own clock. People on a call are counted by kind, never named.`,
  none: 'No call\'s notes were saved.',
  /** Said after the intro when a call asked without notes is listed (block 3 of 12 December 2026's second pass). */
  askedIntro: 'A call asked without notes ("Ask only") is listed from History\'s line for its Save: its notes are "None", and the meeting\'s transcript is named when one was kept.',
  askedNotes: (transcript: string | undefined) => `None: asked without notes${transcript ? `; the meeting's transcript is kept as ${transcript}` : ''}`,
  /** Save had nothing to record in the process: the notes were kept, and no edit was written. */
  nothingRecorded: 'Nothing in the process; the notes were kept as a source',
  saveCounts: (l: CallLine) => `${plural(l.answers, 'answer')}, ${plural(l.kept, 'question')} kept open, ${l.left} left with someone, ${plural(l.wanted, 'change')} wanted kept`,
  notTold: 'Cannot be told from the record: no answer quotes this call\'s notes, so nothing ties to it by time',
  /** Save's count of answers and the record's differ (the review chat's walk of 10 December 2026). */
  differ: (saved: number, held: number) => `Save counted ${plural(saved, 'answer')}; the record now shows ${plural(held, 'question')} answered on this call. They can differ: Save also counts a choice or a figure picked on the call, which the process keeps without a question; an answer may since have been changed or its question reopened; and an answer read later from this call's notes counts here too.`,
  untied: (n: number) => `${plural(n, 'answer')} recorded from a call could not be tied to one call: they quote no note, and share no time with a call's other answers. They are listed under "Questions answered".`,
};

/** A count, or the pack's own words when the record cannot tell it. */
const told = (n: number | null): Cell => (n === null ? { text: CALLS_WORDS.notTold, missing: true } : { text: String(n) });

/** Who saved the call: the name in the title, never an email address. */
const savedBy = (by: string | null): Cell => (by && by.trim() && !by.includes('@') ? { text: by.trim() } : missing());

/** The section, at the number given; `answeredSection` is the number of "Questions answered". */
export function callsSection(b: DocBuilder, number: string, answeredSection: string, m: ProcessModel, sources: readonly CallSourceRow[], history: readonly { summary: string }[] | undefined): void {
  const { calls, untied } = callBlocks(m, sources, history);
  b.section(number, CALLS_WORDS.title, 1);
  if (!calls.length) { b.paragraph(CALLS_WORDS.none); return; }
  b.paragraph(CALLS_WORDS.intro(answeredSection));
  if (calls.some(c => c.askedOnly)) b.paragraph(CALLS_WORDS.askedIntro);
  for (const c of calls) {
    b.keyValue(c.title, [
      ['When', `${c.day}, ${c.start} to ${c.end} (${plural(c.minutes, 'minute')})`],
      ['Saved by', savedBy(c.by)],
      ['Notes', c.askedOnly ? `${CALLS_WORDS.askedNotes(c.transcript)}${c.archived ? ', archived' : ''}` : `${c.key}${c.archived ? ', archived' : ''}`],
      ...(c.transcript && !c.askedOnly ? [['Meeting transcript', c.transcript] as [string, string]] : []),
      ['Planned, and who took part', c.facts ?? missing()],
      ['Recorded at Save', c.line ? CALLS_WORDS.saveCounts(c.line) : c.nothingRecorded ? CALLS_WORDS.nothingRecorded : missing()],
      ['Answered on this call, as the record stands', told(c.answered)],
      ['Left with someone on this call, as the record stands', told(c.left)],
      ...(c.line && c.answered !== null && c.line.answers !== c.answered ? [['Why the two answer counts differ', CALLS_WORDS.differ(c.line.answers, c.answered)] as [string, string]] : []),
    ]);
  }
  if (untied) b.paragraph(CALLS_WORDS.untied(untied));
}
