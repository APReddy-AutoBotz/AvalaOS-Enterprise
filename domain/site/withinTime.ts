// A time limit for a call that must never hold up a person's answer: the error monitor's send, and the key watch's
// look-up (review of 10 December 2026, finding 1). The call itself is not stopped; its result is no longer waited for.

/** About three seconds: longer than a healthy send or look-up takes, short beside what a person waits for. */
export const MONITOR_TIMEOUT_MS = 3_000;

export class TookTooLong extends Error {
  constructor(ms: number) { super(`no answer within ${Math.round(ms / 100) / 10} s`); this.name = 'TookTooLong'; }
}

/** The promise's result, or a `TookTooLong` rejection once `ms` have passed. The timer never outlives the race. */
export function withinTime<T>(p: Promise<T>, ms: number = MONITOR_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TookTooLong(ms)), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}
