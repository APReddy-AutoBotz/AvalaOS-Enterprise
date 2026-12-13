// "Questions answered" in the evidence pack (tranche 2, item 3.2; owner, 7 December 2026): every question a
// person answered, with the answer, who, when, how and the words it was read from; then every question left
// with someone, with who left it and when. Read only from the record (`answeredBy`, `answeredAt`,
// `answeredHow`, item 3.1, and the answer's own words). People by name from the workspace's list, never an
// email address; what the record does not hold says "Not recorded".
import type { AnsweredHow, OpenQuestion, ProcessModel } from '../processModel/types.ts';
import { answeredRecord } from '../questions/answered.ts';
import type { Cell, DocBuilder } from './tree.ts';

/** How it was answered, in words (for the owner). Every way but typed or picked says the AI read it. */
export const HOW_WORDS: Record<AnsweredHow, string> = {
  typed: 'Typed or chosen by a person',
  spoken: 'Spoken; turned into text and read by AI',
  notes: 'Read by AI from what the person wrote',
  call: 'From call notes, read by AI and ticked by a person',
  source: 'Suggested by AI from a source, confirmed by a person',
  found: 'Found by AI in the sources, confirmed by a person',
};

/**
 * How an answer a call's review read from the meeting's transcript is said (third chat, block 2 of the review of
 * 12 December 2026): it is recorded as a call's ("call"), so the call's counts keep it, but it quotes the transcript,
 * kept under a transcript's key (`call-N`, domain/meeting/transcript.ts), not the call's notes.
 */
export const HOW_TRANSCRIPT = 'From the meeting\'s transcript, read by AI and ticked by a person';
/** How in words, for an answer quoting `from`. */
export const howWords = (how: AnsweredHow, from: string | null): string => (how === 'call' && from && /^call-\d+$/.test(from) ? HOW_TRANSCRIPT : HOW_WORDS[how]);

/**
 * An answer as recorded holds its words, then in brackets where they came from: `from <source key>: "<quote>"`
 * or `in their words: "<quote>"` (domain/questions/answer.ts, interview.ts, domain/meeting/review.ts). Split.
 */
export function answerParts(answer: string | undefined): { said: string; quote: string | null; from: string | null } {
  const a = (answer ?? '').trim();
  const m = /^([\s\S]*?)\s*\((?:from ([^:()"]+): |in their words: )"([\s\S]*)"\)$/.exec(a);
  if (!m) return { said: a, quote: null, from: null };
  return { said: m[1]!.trim(), quote: m[3]!.trim() || null, from: m[2]?.trim() ?? null };
}

const missing = (text = 'Not recorded'): Cell => ({ text, missing: true });

/** Who answered, when their id is on the record but they are no longer a member (owner, 7 December 2026). */
export const GONE_MEMBER = 'No longer in this workspace';
const byTime = (a: OpenQuestion, b: OpenQuestion) => (a.answeredAt ?? '￿').localeCompare(b.answeredAt ?? '￿') || a.question.localeCompare(b.question);

export interface AnsweredRows { answered: Cell[][]; left: Cell[][]; recorded: number; total: number }

/** The two tables' rows. `person` names an id (or gives "Not recorded"); `date` writes a time; `source` titles a key. */
export function answeredRows(m: ProcessModel, ctx: { person: (id: string | null) => Cell; date: (iso: string | null) => string; source: (key: string) => string | null }): AnsweredRows {
  const when = (iso: string | null): Cell => (iso ? { text: ctx.date(iso) } : missing());
  const answered = m.openQuestions.filter(q => q.status === 'answered').sort(byTime);
  const left = m.openQuestions.filter(q => q.status === 'deferred').sort(byTime);
  const rows = answered.map(q => {
    const r = answeredRecord(q);
    const p = answerParts(q.answer);
    const title = p.from ? ctx.source(p.from) : null;
    const quote: Cell = p.quote ? { text: `“${p.quote}” (${p.from ? (title ? `${title}, ${p.from}` : p.from) : 'their words'})` } : { text: 'None' };
    return [{ text: q.question }, { text: p.said || (q.answer ?? '') }, r ? ctx.person(r.by) : missing(), when(r?.at ?? null), r?.how ? { text: howWords(r.how, p.from) } : missing(), quote];
  });
  const leftRows = left.map(q => {
    const r = answeredRecord(q);
    return [{ text: q.question }, q.owner ? { text: q.owner } : missing(), r ? ctx.person(r.by) : missing(), when(r?.at ?? null)];
  });
  return { answered: rows, left: leftRows, recorded: [...answered, ...left].filter(q => answeredRecord(q)).length, total: answered.length + left.length };
}

/** The section, at the number given. */
export function questionsAnsweredSection(b: DocBuilder, number: string, m: ProcessModel, ctx: Parameters<typeof answeredRows>[1]): void {
  const rows = answeredRows(m, ctx);
  b.section(number, 'Questions answered', 1);
  b.paragraph('Every question a person answered or left with someone: the answer, who, when and how, and the words it was read from. Where the record does not hold who, when or how, the cell says "Not recorded": for a question answered before Avala OS kept them, or closed by a reading of the sources. "No longer in this workspace" is a person on the record who has since left it.');
  b.table('Answered', ['Question', 'Answer', 'Who', 'When', 'How', 'Words it was read from'], rows.answered, 'No question has been answered yet.');
  b.table('Left with someone', ['Question', 'Left with', 'Who left it', 'When'], rows.left, 'No question is left with anyone.');
}

/** The id of "Questions answered" in the pack, for a link to it: section 7, or 4 in the pack of a process documented as it is. */
export const answeredSectionId = (asIs: boolean) => (asIs ? 's-4' : 's-7');
