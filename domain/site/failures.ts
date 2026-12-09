// What a person reads when the server fails in a way that has nothing to do with the AI (overnight plan, round 2, item
// 4): it cannot be reached, the session has ended, someone else saved first, or the person has no access. The browser's
// and the database's own words ("Failed to fetch", "JWT expired", "new row violates row-level security policy …") are
// never shown; anything else keeps its words, which the server already writes for people. Pure.

export type FailureKind = 'offline' | 'signedOut' | 'conflict' | 'forbidden';

export const FAILURE_WORDS: Record<FailureKind, string> = {
  offline: 'Avala OS could not reach the server. Check your connection, then try again.',
  signedOut: 'Your session has ended. Sign in again, then try again.',
  conflict: 'Someone else saved a change here first. Reload the page to see it, then try again.',
  forbidden: 'Your role in this workspace does not allow this. An admin of the workspace can change it.',
};

/** What failed, read from an error's name, status, code and words; null for any other error. */
export function failureOf(e: { name?: string; message?: string; status?: number; code?: string } | string | null | undefined): FailureKind | null {
  if (!e) return null;
  const x = typeof e === 'string' ? { message: e } : e;
  const words = x.message ?? '';
  if (x.name === 'TypeError' && /fetch|network|load failed/i.test(words)) return 'offline';
  if (/^(TypeError: )?(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)$/i.test(words.trim())) return 'offline';
  if (x.status === 401 || /^(JWT expired|Invalid JWT|jwt expired)$/i.test(words.trim())) return 'signedOut';
  if (x.code === 'EDIT_CONFLICT' || /^(EDIT_CONFLICT: )?the draft is at edit \d+, not \d+$/i.test(words.trim())) return 'conflict';
  if (/row-level security|permission denied for/i.test(words)) return 'forbidden';
  return null;
}

/** The words to show for an error: plain words for these four failures, else the error's own words. */
export function failureWords(e: { name?: string; message?: string; status?: number; code?: string } | string | null | undefined, otherwise: string): string {
  const k = failureOf(e);
  return k ? FAILURE_WORDS[k] : otherwise;
}
