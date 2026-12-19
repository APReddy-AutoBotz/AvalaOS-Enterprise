// The approval window's count of questions answered since the version before (tranche 2, item 3.4; owner,
// 7 December 2026): "N questions answered since version K, M of them read by AI", with a link to the evidence
// pack's "Questions answered". Counted from the two records: a question answered now that was open, left with
// someone or answered differently in version K. Read by AI is every way but typed (item 3.1).
import type { ProcessModel } from '../processModel/types.ts';
import { readByAi } from './answered.ts';

export interface AnsweredSince { version: number; answered: number; readByAi: number; howUnknown: number }

/** Null for the first version, or when version K's record could not be read: then the window says nothing of it. */
export function answeredSince(before: ProcessModel | null, now: ProcessModel, version: number): AnsweredSince | null {
  if (!before || version < 1) return null;
  const was = new Map(before.openQuestions.filter(q => q.status === 'answered').map(q => [q.id, q.answer ?? '']));
  const fresh = now.openQuestions.filter(q => q.status === 'answered' && was.get(q.id) !== (q.answer ?? ''));
  return { version, answered: fresh.length, readByAi: fresh.filter(q => readByAi(q.answeredHow)).length, howUnknown: fresh.filter(q => !q.answeredHow).length };
}

/** The link's words after the line: "it" for one question (the review chat's walk of 8 December 2026). */
export const answeredLinkWords = (c: AnsweredSince | null): string => (c?.answered === 1 ? 'See it in the evidence pack' : 'See them in the evidence pack');

/** The line (words for the owner). */
export function answeredSinceLine(c: AnsweredSince | null): string | null {
  if (!c) return null;
  const K = `version ${c.version}`;
  if (c.answered === 0) return `No question was answered since ${K}.`;
  const unknown = c.howUnknown;
  if (c.answered === 1) return `1 question answered since ${K}; ${unknown ? 'how is not recorded' : c.readByAi ? 'it was read by AI' : 'it was not read by AI'}.`;
  const known = `${c.answered} questions answered since ${K}, ${c.readByAi} of them read by AI.`;
  return unknown ? `${known} How ${unknown} of them ${unknown === 1 ? 'was' : 'were'} answered is not recorded.` : known;
}
