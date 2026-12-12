// The call's readings that fail. When one fails because the AI cannot be reached at all (the review chat's walk of preview 340,
// 9 December 2026: the platform key had no credit, and the panel said it "tries again with your next note"). The
// server's codes for that: a key refused or out of credit (domain/ai/refused.ts), a workspace key that can no longer
// be read, and no provider set up. Their words are the ones every other screen shows (keyTroubleWords and the
// connection's own message); the panel adds that the notes are kept unless those words already say the work is saved.
import { KEY_CODES, PLATFORM_UNAVAILABLE } from '../ai/refused.ts';
import { CALL_WORDS } from './words.ts';

/** The codes that mean no reading can work until someone fixes the AI's key or set-up. */
export const AI_DOWN_CODES: ReadonlySet<string> = new Set([...KEY_CODES, 'WORKSPACE_KEY_MISSING', 'NOT_CONFIGURED']);

/**
 * The usual words for a reading that failed because the AI is unavailable, or null for any other failure. A missing
 * platform set-up is said as the platform's trouble (its own message names the server's environment, not the person's).
 */
export function aiDownWords(code: string | undefined, message: string): string | null {
  if (!code || !AI_DOWN_CODES.has(code)) return null;
  return code === 'NOT_CONFIGURED' || !message.trim() ? PLATFORM_UNAVAILABLE : message.trim();
}

/** The panel's line: the usual words, with that the notes are kept unless the words already say the work is saved. */
export function aiDownLine(code: string | undefined, message: string): string | null {
  const said = aiDownWords(code, message);
  if (!said) return null;
  return said === PLATFORM_UNAVAILABLE ? said : `${said} ${CALL_WORDS.notesKeptList}`;
}

/**
 * How far the end reading read the notes: all of them; none (every answer call failed, or no reading could run because
 * the month's allowance is used up); or partly (some answer calls failed). The demo, with no AI, says so on its own line.
 */
export type EndRead = 'read' | 'notRead' | 'partly';
export function endReadOf(endFailed: { failed: number; of: number } | null, allowanceUsed = false): EndRead {
  if (allowanceUsed) return 'notRead';
  if (!endFailed || endFailed.failed === 0) return 'read';
  return endFailed.failed >= endFailed.of ? 'notRead' : 'partly';
}

/**
 * The review's opening line. With nothing to tick, it never says the notes answered nothing when they were not read
 * (the review chat's walk of preview 340, 9 December 2026); with something listed after a part failed, it says the
 * list may miss what the notes not read answer (`partly`, shown beside the usual line).
 */
export function reviewOpening(nothing: boolean, read: EndRead, noAi = false, limited = false, kept = false): { line: string; partly: string | null } {
  // The workspace keeps notes away from the AI: nothing was read, by the workspace's choice, not a failure.
  if (kept) return nothing ? { line: CALL_WORDS.reviewKeptNothing, partly: null } : { line: CALL_WORDS.reviewLine, partly: CALL_WORDS.reviewKept };
  // Past 60 questions, the rest not read yet (readiness plan 5.4): nothing found so far, never "did not answer".
  if (nothing && read === 'read' && limited && !noAi) return { line: CALL_WORDS.reviewNothingYet, partly: null };
  if (nothing) return { line: noAi ? CALL_WORDS.reviewNothingDemo : read === 'read' ? CALL_WORDS.reviewNothing : CALL_WORDS.reviewNotRead, partly: null };
  return { line: CALL_WORDS.reviewLine, partly: read === 'read' ? null : CALL_WORDS.reviewPartlyRead };
}
