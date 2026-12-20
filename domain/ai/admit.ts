// Who is calling, before what they sent is read (the 50-item check's item 7, 19 December 2026). journey-ai read and
// checked the request's body first, so a caller who had not signed in was told the list of task names in a 400. Now a
// person's sign-in is checked first: without it the answer is 401 and the body is never read. The trusted server
// (the Ask Avala measure, known by the server's own key) is let through to the body, as before.
// No I/O of its own: journey-ai passes the checks in.

export type Caller = { kind: 'server' } | { kind: 'person'; id: string };

export type Admission =
  | { ok: true; caller: Caller; body: unknown }
  | { ok: false; status: 401; code: 'UNAUTHENTICATED'; message: string };

export const NOT_SIGNED_IN = 'Sign in again.';

export async function admitThenRead(checks: {
  /** The request carries the server's own key. */
  serverCaller: boolean;
  /** The signed-in person the request's token names, or null. */
  currentUser: () => Promise<{ id: string } | null>;
  /** The request's body, parsed; null when it is not JSON. Called only once the caller is known. */
  readBody: () => Promise<unknown>;
}): Promise<Admission> {
  let caller: Caller;
  if (checks.serverCaller) caller = { kind: 'server' };
  else {
    const user = await checks.currentUser();
    if (!user) return { ok: false, status: 401, code: 'UNAUTHENTICATED', message: NOT_SIGNED_IN };
    caller = { kind: 'person', id: user.id };
  }
  return { ok: true, caller, body: await checks.readBody() };
}
