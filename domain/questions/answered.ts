// Who answered a question, when and how (readiness plan for Discovery and Closing the gaps, item 3.1; tranche 2
// of claude/ba-assistant-readiness-review-6-dec.md, owner, 7 December 2026). Every screen that answers a question
// or leaves it with someone saves through one edit; that edit is wrapped here, so the questions it answered or set
// aside carry `answeredBy` (an id, never an email address), `answeredAt` and, for an answer, `answeredHow`.
// The model is JSON, so no database change; the released site keeps the keys through its own edits (compat test).
import type { AnsweredHow, OpenQuestion, ProcessModel } from '../processModel/types.ts';
import { markAnswered, type OpResult } from '../processModel/patch.ts';

export type Op = ((m: ProcessModel) => OpResult) & { how?: AnsweredHow };

/** Says how an edit answers: the screen that builds it knows (typed, spoken, read from notes …). */
export const answeredHow = (op: (m: ProcessModel) => OpResult, how: AnsweredHow): Op => Object.assign((m: ProcessModel) => op(m), { how });

/** The way an answer's words reached the box, for the screens: spoken when any of them came from the microphone. */
export const wordsHow = (spoken: boolean, readByAi: boolean): AnsweredHow => (spoken ? 'spoken' : readByAi ? 'notes' : 'typed');

export interface Mark { by: string | null; at: string; how?: AnsweredHow }

const closed = (q: OpenQuestion) => q.status === 'answered' || q.status === 'deferred';
const hasMark = (q: OpenQuestion) => q.answeredBy !== undefined || q.answeredAt !== undefined || q.answeredHow !== undefined;

/**
 * The questions an edit answered or set aside: new and closed, or closed now with a status, answer or owner that
 * differs from before. A question it reopened (closed before, open now) loses its record.
 */
export function touchedQuestions(before: ProcessModel, after: ProcessModel): { stamp: string[]; clear: string[] } {
  const was = new Map(before.openQuestions.map(q => [q.id, q]));
  const stamp: string[] = [], clear: string[] = [];
  for (const q of after.openQuestions) {
    const b = was.get(q.id);
    if (closed(q) && (!b || b.status !== q.status || (b.answer ?? '') !== (q.answer ?? '') || (b.owner ?? null) !== (q.owner ?? null))) stamp.push(q.id);
    else if (!closed(q) && b && closed(b) && hasMark(q)) clear.push(q.id);
  }
  return { stamp, clear };
}

/** Runs the edit, then records who, when and how on what it answered or set aside, as part of the same edit. */
export function stampAnswered(op: (m: ProcessModel) => OpResult, mark: Mark): (m: ProcessModel) => OpResult {
  const how = (op as Op).how ?? mark.how;
  return m => {
    const r = op(m);
    const { stamp, clear } = touchedQuestions(m, r.model);
    if (!stamp.length && !clear.length) return r;
    const by = mark.by && !mark.by.includes('@') ? mark.by : null;
    const s = markAnswered(r.model, { marks: [...stamp.map(questionId => ({ questionId, by, at: mark.at, ...(how ? { how } : {}) })), ...clear.map(questionId => ({ questionId }))] });
    return { model: s.model, patch: [...r.patch, ...s.patch] };
  };
}

/** What the record says about one question, for the evidence pack and History (3.2, 3.3). Null when nothing is recorded. */
export function answeredRecord(q: OpenQuestion): { by: string | null; at: string | null; how: AnsweredHow | null } | null {
  if (!closed(q) || !hasMark(q)) return null;
  return { by: q.answeredBy ?? null, at: q.answeredAt ?? null, how: q.status === 'answered' ? q.answeredHow ?? null : null };
}

/** Read by AI: every way but typed or picked. */
export const readByAi = (how: AnsweredHow | null | undefined): boolean => Boolean(how && how !== 'typed');

/** History's words for how an edit answered (tranche 2, item 3.3; words for the owner). */
export const HOW_HISTORY: Record<AnsweredHow | 'none', string> = {
  none: 'Answered',
  typed: 'Answered',
  spoken: 'Answered by voice',
  notes: 'Answered from notes',
  call: 'Answered from call notes',
  source: 'Answered from a source, as suggested',
  found: 'Answered from the sources, as found',
};
const HISTORY_MAX = 500;
const NAMED = 3;

/**
 * History's line for an edit that answered questions: it names them and says how (3.3), e.g.
 * "Answered from call notes: Who owns this process as a whole?". The screens' own line is kept where it says more
 * than "Answered …" (a call's Save, a role added): then how and the questions follow it. The questions are named
 * once, at most three, then "and N more"; the line fits the 500 characters the record keeps.
 */
export function historyLine(summary: string, questions: readonly string[], how?: AnsweredHow): string {
  if (!questions.length) return summary;
  const lead = HOW_HISTORY[how ?? 'none'];
  const s = summary.trim();
  const generic = /^Answered(:| \d+ questions?\b)/.test(s);
  if (!generic && (s.includes(' · Answered ') || questions.every(q => s.includes(q)))) return fit(s); // a line that already says how (a call's, with its transcript) is kept
  // One question with the screens' "Answered: …": only the first word changes, so what follows ("role added") stays.
  if (questions.length === 1 && s.startsWith('Answered: ')) return fit(`${lead}${s.slice('Answered'.length)}`);
  const key = /\(((?:ans|own|call)-\d+)\)$/.exec(s)?.[1];
  const named = questions.slice(0, NAMED).join('; ') + (questions.length > NAMED ? ` and ${questions.length - NAMED} more` : '');
  const tail = `${lead}${key ? ` (${key})` : ''}: ${named}`;
  return fit(generic ? tail : `${s} · ${tail}`);
}
const fit = (line: string) => (line.length > HISTORY_MAX ? `${line.slice(0, HISTORY_MAX - 1).trimEnd()}…` : line);

/** The questions an edit answered (not those it left with someone), in the record's order, for History. */
export function answeredIn(before: ProcessModel, after: ProcessModel): string[] {
  const ids = new Set(touchedQuestions(before, after).stamp);
  return after.openQuestions.filter(q => ids.has(q.id) && q.status === 'answered').map(q => q.question);
}
