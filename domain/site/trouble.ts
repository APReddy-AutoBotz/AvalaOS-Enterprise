// When a screen's call to the server fails for a reason that is not the person's input, the person reads one of four
// plain lines instead of the technical words the libraries give (overnight plan, round 2, item 4):
//   unreachable  the request never reached Avala OS ("TypeError: Failed to fetch", "Load failed", …)
//   session      the sign-in has ended ("JWT expired", status 401, …)
//   access       the database refused the person ("new row violates row-level security policy …", "permission denied")
//   changed      the row was changed or removed by someone else first (PostgREST's "JSON object requested, multiple
//                (or no) rows returned" on an update, or the named codes the database raises for a stale write)
// Anything else is the server's own words, which are already written for a person, and pass through unchanged.

export type TroubleKind = 'unreachable' | 'session' | 'access' | 'changed';

export const TROUBLE_WORDS: Record<TroubleKind, string> = {
  unreachable: 'Avala OS cannot be reached. Check your connection, then try again. What you typed is still here.',
  session: 'Your session has ended. Sign in again, then try again.',
  access: 'You do not have access to do this here. An admin of this workspace can give it to you.',
  changed: 'Someone else changed this first. Reload the page to see their change, then try again.',
};

const UNREACHABLE = /failed to fetch|networkerror|network request failed|^load failed$|fetch failed|failed to send a request to the edge function|err_internet_disconnected|internet connection appears to be offline/i;
const SESSION = /jwt expired|invalid jwt|jwt (is )?malformed|invalid refresh token|refresh token not found|auth session missing/i;
const ACCESS = /row-level security|permission denied for/i;
const CHANGED = /json object requested, multiple \(or no\) rows returned|cannot coerce the result to a single json object/i;
const CHANGED_CODES = new Set(['CHANGED_MEANWHILE', 'VERSION_CONFLICT', 'EDIT_CONFLICT', 'GONE', 'PGRST116']);
const SESSION_CODES = new Set(['PGRST301', 'PGRST302', 'PGRST303']);

interface Failure { message?: unknown; status?: unknown; code?: unknown; name?: unknown }

/** Which of the four troubles an error is, or null for an error the server put in its own words. */
export function troubleKind(e: unknown): TroubleKind | null {
  if (!e || typeof e !== 'object') return null;
  const f = e as Failure;
  const message = typeof f.message === 'string' ? f.message.replace(/^TypeError: /, '') : '';
  const code = typeof f.code === 'string' ? f.code : '';
  if (UNREACHABLE.test(message) || f.name === 'AuthRetryableFetchError' || f.name === 'FunctionsFetchError') return 'unreachable';
  if (f.status === 401 || SESSION_CODES.has(code) || SESSION.test(message)) return 'session';
  if (CHANGED_CODES.has(code) || CHANGED.test(message)) return 'changed';
  if (code === '42501' || ACCESS.test(message)) return 'access';
  return null;
}

/** The line a person reads for a failed call: one of the four, or the server's own words. */
export function troubleWords(e: unknown, fallback = 'Something went wrong.'): string {
  const kind = troubleKind(e);
  if (kind) return TROUBLE_WORDS[kind];
  return e instanceof Error && e.message ? e.message : fallback;
}
