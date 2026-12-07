// "Calls" in the evidence pack (readiness plan `claude/ba-assistant-readiness-plan-6-dec.md`, item 3.3; tranche 2,
// owner, 7 December 2026, the short form): one block for each call whose notes were saved, with its facts and counts.
// The answers themselves are rows of "Questions answered" (answeredQuestions.ts), which this section points to.
// Read only from the record: the notes' title (when, who saved it), History's line for the call's Save (what was
// planned, the kinds of people, the counts at Save), and who, when and how on each question (item 3.1). Nothing is
// stored for it and nothing is sent to AI. People on the call are counted by kind, never named; who saved the call is
// the name in the title, never an email address.
import type { ProcessModel } from '../processModel/types.ts';
import { readCallNotesTitle, readCallSummary, callMinutes, type CallLine } from '../meeting/words.ts';
import { answerParts } from './answeredQuestions.ts';
import type { Cell, DocBuilder } from './tree.ts';

const NOT_RECORDED = 'Not recorded';
const missing = (): Cell => ({ text: NOT_RECORDED, missing: true });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A source as the pack lists it. */
export interface CallSourceRow { key: string; title: string; createdAt: string; archived: boolean }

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
  /** Questions this call answered or left with someone, as the record stands now. */
  answered: number;
  left: number;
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
  const keys = new Set(found.map(x => x.s.key));
  const lines = (history ?? []).map(h => readCallSummary(h.summary)).filter((l): l is CallLine => l !== null);

  const answered = new Map<string, number>(), left = new Map<string, number>(), times = new Map<string, Set<string>>();
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  const onCall = (how: string | undefined) => how === undefined || how === 'call';
  const rest: { at: string | undefined; kind: 'answered' | 'left' }[] = [];

  for (const q of m.openQuestions) {
    if (q.status === 'answered' && onCall(q.answeredHow)) {
      const from = answerParts(q.answer).from;
      if (from && keys.has(from)) {
        add(answered, from);
        if (q.answeredAt) { const t = times.get(from) ?? new Set<string>(); t.add(q.answeredAt); times.set(from, t); }
      } else if (q.answeredHow === 'call') rest.push({ at: q.answeredAt, kind: 'answered' });
    } else if (q.status === 'deferred' && q.answeredAt) rest.push({ at: q.answeredAt, kind: 'left' });
  }
  let untied = 0;
  for (const r of rest) {
    const byTime = r.at ? [...times].filter(([, t]) => t.has(r.at!)).map(([k]) => k) : [];
    const key = byTime.length === 1 ? byTime[0] : r.kind === 'answered' && found.length === 1 ? found[0]!.s.key : null;
    if (key) add(r.kind === 'answered' ? answered : left, key);
    else if (r.kind === 'answered') untied++;
  }

  const calls = found.map(({ s, t }) => ({
    key: s.key, title: s.title, archived: s.archived, by: t.by, day: t.day, start: t.start, end: t.end, minutes: callMinutes(t.start, t.end),
    line: lines.find(l => l.notes === s.title) ?? null,
    answered: answered.get(s.key) ?? 0, left: left.get(s.key) ?? 0,
  }));
  return { calls, untied };
}

/** The words of the section (for the owner). */
export const CALLS_WORDS = {
  title: 'Calls',
  intro: (answeredSection: string) => `Each call whose notes were saved: when it was, who saved it, what was planned and who took part, and what it recorded. The answers themselves are listed under "Questions answered" (section ${answeredSection}). Times are as the person who saved the call wrote them, on their own clock. People on a call are counted by kind, never named.`,
  none: 'No call\'s notes were saved.',
  saveCounts: (l: CallLine) => `${plural(l.answers, 'answer')}, ${plural(l.kept, 'question')} kept open, ${l.left} left with someone, ${plural(l.wanted, 'change')} wanted kept`,
  untied: (n: number) => `${plural(n, 'answer')} recorded from a call could not be tied to one call: they quote no note, and share no time with a call's other answers. They are listed under "Questions answered".`,
};

/** Who saved the call: the name in the title, never an email address. */
const savedBy = (by: string | null): Cell => (by && by.trim() && !by.includes('@') ? { text: by.trim() } : missing());

/** The section, at the number given; `answeredSection` is the number of "Questions answered". */
export function callsSection(b: DocBuilder, number: string, answeredSection: string, m: ProcessModel, sources: readonly CallSourceRow[], history: readonly { summary: string }[] | undefined): void {
  const { calls, untied } = callBlocks(m, sources, history);
  b.section(number, CALLS_WORDS.title, 1);
  if (!calls.length) { b.paragraph(CALLS_WORDS.none); return; }
  b.paragraph(CALLS_WORDS.intro(answeredSection));
  for (const c of calls) {
    b.keyValue(c.title, [
      ['When', `${c.day}, ${c.start} to ${c.end} (${plural(c.minutes, 'minute')})`],
      ['Saved by', savedBy(c.by)],
      ['Notes', `${c.key}${c.archived ? ', archived' : ''}`],
      ['Planned, and who took part', c.line?.facts ? c.line.facts : missing()],
      ['Recorded at Save', c.line ? CALLS_WORDS.saveCounts(c.line) : missing()],
      ['Answered on this call, as the record stands', String(c.answered)],
      ['Left with someone on this call, as the record stands', String(c.left)],
    ]);
  }
  if (untied) b.paragraph(CALLS_WORDS.untied(untied));
}
