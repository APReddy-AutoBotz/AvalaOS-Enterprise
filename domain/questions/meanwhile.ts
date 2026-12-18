// Two people on one question (readiness plan `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, item 1.4;
// overnight plan of 9 December 2026, second chat, item 3). When the draft moved on while a person was answering, their
// edit is applied again to the newer draft. If someone else answered or set aside the same question in between, the
// second answer is not written over the first: the person is told, and shown the answer already given. Only stored
// questions carry an answer to show (a gap's answer is the model itself), so the check is on them. Pure: no I/O.
import type { OpenQuestion, ProcessModel } from '../processModel/types.ts';
import type { OpResult } from '../processModel/patch.ts';
import { touchedQuestions } from './answered.ts';

const closed = (q: OpenQuestion | undefined) => Boolean(q && (q.status === 'answered' || q.status === 'deferred'));

/**
 * The questions this edit answers or sets aside on the draft the person saw that were closed in the newer draft
 * since. None when the edit cannot be applied to what they saw.
 */
export function answeredMeanwhile(seen: ProcessModel, now: ProcessModel, edit: (m: ProcessModel) => OpResult): OpenQuestion[] {
  let after: ProcessModel;
  try { after = edit(seen).model; } catch { return []; }
  const { stamp } = touchedQuestions(seen, after);
  return stamp
    .filter(id => { const was = seen.openQuestions.find(q => q.id === id); return was !== undefined && !closed(was); })
    .map(id => now.openQuestions.find(q => q.id === id))
    .filter((q): q is OpenQuestion => closed(q));
}

/** How many questions an edit answers or sets aside on the draft the person saw (1 when it cannot be applied). */
export function answeringCount(seen: ProcessModel, edit: (m: ProcessModel) => OpResult): number {
  try { return Math.max(1, touchedQuestions(seen, edit(seen).model).stamp.length); } catch { return 1; }
}

/**
 * What the person is told: the answer already given, and that theirs was not saved. `answering` is how many questions
 * the person's save answered: a save of several answers ("Answer several") is one edit, so none of them was saved, and
 * the line says so (review of 10 December 2026: it named one question and said only "Your answer was not saved").
 */
export function meanwhileLine(questions: readonly OpenQuestion[], answering = 1): string {
  const q = questions[0];
  if (!q) return '';
  const given = q.status === 'deferred'
    ? `"${q.question}" was left with ${q.owner ? q.owner : 'someone'} a moment ago, in another window or by someone else.`
    : `"${q.question}" was answered a moment ago, in another window or by someone else${q.answer ? `: "${clip(q.answer)}"` : ''}.`;
  const others = questions.length - 1;
  const more = others === 0 ? '' : others === 1 ? ' One more of the questions you answered was too.' : ` ${others} more of the questions you answered were too.`;
  if (answering <= 1) return `${given}${more} Your answer was not saved, so the first one stands.`;
  // Several answers saved together (review of 10 December 2026): when every one was taken, none is left to save again.
  const stand = questions.length > 1 ? 'the answers given first stand' : 'the first one stands';
  const left = Math.max(0, answering - questions.length);
  const still = left === 0 ? '' : left === 1 ? ' The other one is still here to save again.' : ` The other ${left} are still here to save again.`;
  return `${given}${more} None of the ${answering} answers you saved together was saved, so ${stand}.${still}`;
}

const clip = (s: string, n = 300) => { const t = s.trim().replace(/[.!?]+$/, ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
