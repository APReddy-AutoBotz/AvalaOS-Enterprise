// When the AI cannot be used: one rule for every screen that reads with it (overnight plan of 9 December 2026,
// second chat, item 1). The review chat saw a screen hide the outage and say the notes "did not answer" when they
// were never read. Every screen that calls the AI decides from the server's own code what kind of failure it is,
// and so whether trying again can work. Pure: no I/O, no React.
//
// The kinds, from the server functions' own codes:
// - the platform's key refused or out of credit (KEY_REFUSED / KEY_NO_CREDIT on the platform key: the line is
//   PLATFORM_UNAVAILABLE): nothing the person can do; trying again cannot work until it is fixed;
// - the workspace's own key refused, out of credit, or no longer readable (KEY_REFUSED / KEY_NO_CREDIT on the
//   workspace's key, WORKSPACE_KEY_MISSING, NOT_CONFIGURED): an admin has to act first;
// - the month's allowance used up (BUDGET_EXCEEDED): not before next month;
// - the minute's limit (RATE_LIMITED): trying again after the wait the line names works;
// - the workspace keeps Discovery answers and notes away from the AI (KEPT_FROM_AI, night 2, item 9; awaits the
//   owner's decision): trying again cannot work while the setting is on; typing and choosing do;
// - anything else: trying again may work.

import { PLATFORM_UNAVAILABLE } from './refused.ts';
import { KEPT_FROM_AI, KEPT_FROM_AI_WORDS } from './keepFromAi.ts';

export type AiFailureKind = 'platform' | 'key' | 'allowance' | 'minute' | 'kept' | 'other';

const KEY_CODES = new Set(['KEY_REFUSED', 'KEY_NO_CREDIT', 'WORKSPACE_KEY_MISSING', 'NOT_CONFIGURED']);

/** The kind of failure from the server's code and its line (the line says whose key it was). */
export function aiFailureKind(code: string | undefined, message = ''): AiFailureKind {
  if (code === 'BUDGET_EXCEEDED') return 'allowance';
  if (code === 'RATE_LIMITED') return 'minute';
  if (code === KEPT_FROM_AI || message.includes(KEPT_FROM_AI_WORDS)) return 'kept';
  if (code && KEY_CODES.has(code)) return message.includes(PLATFORM_UNAVAILABLE) ? 'platform' : 'key';
  // A reading's stored sentence carries no code: its words say whether it was a key (domain/extract/failure.ts).
  if (message.includes(PLATFORM_UNAVAILABLE)) return 'platform';
  if (KEY_PHRASES.some(p => message.toLowerCase().includes(p))) return 'key';
  return 'other';
}

/** The workspace-key sentences of `keyTroubleWords` and `WORKSPACE_KEY_MISSING`, as they appear inside a reading's line. */
const KEY_PHRASES = [
  'organization\'s ai key was refused by the provider',
  'organization\'s ai account is out of credit with the provider',
  'set to use its own ai key, which can no longer be read',
];

/** Whether trying again, now or after the wait the line names, can work. */
export const canTryAgain = (kind: AiFailureKind): boolean => kind === 'minute' || kind === 'other';

/** The kind of a thrown failure (a StoreError carries the server's `code`). */
export const aiFailureOf = (e: unknown): AiFailureKind => {
  const x = e as { code?: unknown; message?: unknown } | null;
  return aiFailureKind(typeof x?.code === 'string' ? x.code : undefined, typeof x?.message === 'string' ? x.message : String(e ?? ''));
};

/** What still works, said after a failure that trying again cannot mend. */
export const TYPING_STILL_WORKS = 'Typing your answer still works.';

/**
 * The line for a spoken answer that could not be written down: the server's own words, then, where speaking cannot
 * work again soon, that typing still does. The platform's line already says the person can carry on without AI.
 */
export function voiceFailedLine(code: string | undefined, message: string): string {
  const kind = aiFailureKind(code, message);
  if (kind === 'allowance' || kind === 'key') return `${endWithStop(message)} ${TYPING_STILL_WORKS}`;
  return message;
}

/** For Ask Avala's Ask tab: a question that was waiting is not sent once the AI cannot be used; it says so. */
export const notAskedLine = (line: string): string => `Not asked: ${line}`;

const endWithStop = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
