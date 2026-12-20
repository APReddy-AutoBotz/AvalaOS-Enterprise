// When error monitoring's code (Sentry) is downloaded (journey/monitoring.ts; the 50-item check's item 42,
// 19 December 2026): only once there is something to send. Until then the page keeps the first errors it is told
// of, here, and sends them when the code has come. Pure, so the keeping is tested without a browser.

/** How many errors a page keeps before the code has come; more are dropped (the first ones say what went wrong). */
export const EARLY_ERRORS = 20;

/** Keeps an error for sending later; true when it was kept (and the code should be fetched). An empty error
 * (a browser event with nothing in it) is not kept and fetches nothing. */
export function keepEarly(kept: unknown[], error: unknown): boolean {
  if (error === undefined || error === null || error === '') return false;
  if (kept.length >= EARLY_ERRORS) return false;
  kept.push(error);
  return true;
}
