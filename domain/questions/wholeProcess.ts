// Whether an answer to the process's owner or objective may be about one task, not the whole process (review chat's
// walk of preview 295, 1 December 2026; plan `claude/whole-process-check-plan-1-dec.md`, owner, 1 December 2026).
// Shared by a call's review and panel (domain/meeting/review.ts) and "Answer several from notes" in Closing the gaps
// (journey/process/AnswerFromNotes.tsx), so they cannot disagree. Rules only; no server function loads this file.

import type { ElementTarget } from '../processModel/types.ts';

/** The line shown with such an answer, in a call's review and panel and in "Answer several from notes". */
export const WHOLE_PROCESS_LINE = 'Check this one: the note may be about one task, not the whole process.';

/** The process's owner or objective. */
export const isOwnerOrObjective = (t: ElementTarget | undefined): boolean => t?.kind === 'meta' && (t.field === 'owner' || t.field === 'objective');

/** Lower case, the marks between words made spaces, and the spaces made single. */
const plain = (x: string): string => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Whether a quote speaks of the process as a whole: the word "process" (or "processes"), or the process's own name,
 * without a part in brackets at its end ("Vendor invoice processing (India, company code 1000)").
 */
export function speaksOfProcess(quote: string, name: string): boolean {
  const q = ` ${plain(quote)} `;
  if (/ process(es)? /.test(q)) return true;
  const n = plain(name.replace(/\s*\([^)]*\)\s*$/, ''));
  return n.length > 0 && q.includes(` ${n} `);
}

/**
 * An answer to the owner or the objective whose quote does not speak of the process: not ticked by default, and shown
 * with "Check this one: the note may be about one task, not the whole process." It can still be ticked by hand.
 */
export const checksWhole = (target: ElementTarget | undefined, quote: string, name: string): boolean =>
  isOwnerOrObjective(target) && !speaksOfProcess(quote, name);
