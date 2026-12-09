// When a save or a load fails apart from the AI (night 2 of 9 to 10 December 2026, second chat, item 1): the server
// cannot be reached, the session has ended, someone else saved first, or the person has no access any more. The
// screens of Sources, Process, Assessment and Closing the gaps, Discovery and Ask Avala say which, in plain words,
// and what still holds, rather than the server's or the browser's own text ("TypeError: Failed to fetch", "JWT
// expired"). Decided from the status and, for a failure with no status, the browser's own words for a lost
// connection. Pure: no I/O.

export type StoreFailure = 'offline' | 'signedOut' | 'stale' | 'forbidden' | 'other';

const OFFLINE = /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet_disconnected|the internet connection appears to be offline/i;
const SIGNED_OUT = /jwt expired|invalid jwt|refresh token|not signed in|sign in again|session (has )?expired|auth session missing/i;

/** The kind of failure from a thrown error's status, code and message. */
export function storeFailureKind(status: number | undefined, message: string, code?: string): StoreFailure {
  if (status === 401 || code === 'PGRST301' || SIGNED_OUT.test(message)) return 'signedOut';
  if (status === 0 || OFFLINE.test(message)) return 'offline';
  if (status === 403) return 'forbidden';
  if (status === 409) return 'stale';
  return 'other';
}

/** The words a person reads, for a save and for a load. The server's own words are kept for anything else, as before. */
export const STORE_FAILURE_WORDS: Record<'save' | 'load', Record<Exclude<StoreFailure, 'other'>, string>> = {
  save: {
    offline: 'Avala OS could not reach the server, so this was not saved. Check your connection, then try again.',
    signedOut: 'Your session has ended, so this was not saved. Sign in again in another tab, then try again here.',
    stale: 'Someone else saved this process just before you, so this was not saved. Reload the page to see their change, then make yours again if it is still needed.',
    forbidden: 'You no longer have access to change this process, so this was not saved. Ask an admin of the workspace if you need it.',
  },
  load: {
    offline: 'Avala OS could not reach the server. Check your connection, then try again.',
    signedOut: 'Your session has ended. Sign in again, then try again.',
    stale: 'This changed while it was loading. Try again.',
    forbidden: 'You no longer have access to this process. Ask an admin of the workspace if you need it.',
  },
};

export type FailedAction = 'save' | 'load';

/** The line for a failure: plain words for the four kinds, the message as it came for anything else. */
export function storeFailureLine(status: number | undefined, message: string, code?: string, action: FailedAction = 'save'): string {
  const kind = storeFailureKind(status, message, code);
  return kind === 'other' ? message : STORE_FAILURE_WORDS[action][kind];
}

/** The same, from a thrown error (a StoreError carries the status and the server's code). */
export function storeFailureOf(e: unknown, action: FailedAction = 'save'): string {
  const x = e as { status?: unknown; message?: unknown; code?: unknown } | null;
  const message = typeof x?.message === 'string' ? x.message : 'Something went wrong.';
  return storeFailureLine(typeof x?.status === 'number' ? x.status : undefined, message, typeof x?.code === 'string' ? x.code : undefined, action);
}
