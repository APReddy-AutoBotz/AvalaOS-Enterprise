// How long the public pages take to load, measured on a small sample of visits (the 50-item check's item 27,
// 19 December 2026): one visit in twenty, on avalaos.com's public pages only, never with a sign-in session in the
// browser, never when the browser asks not to be tracked, never for a browser driven by test tools. The same
// conditions as counting visits (domain/site/visits.ts), plus the draw. Only the page's own load is measured (no later
// navigation), its address without what follows "?" or "#", and the measure goes to Sentry (journey/monitoring.ts),
// which is already named on the privacy page for error reports.

import { COUNTED_HOSTS, COUNTED_PAGES } from './visits.ts';
import type { PublicPage } from './pages.ts';

/** The share of visits measured. */
export const TRACE_SAMPLE = 0.05;

export interface TraceEnv {
  hostname: string;
  page: PublicPage | null;
  /** The browser holds a sign-in session (journey/home/visits.ts, hasSession). */
  signedIn: boolean;
  /** Do Not Track or Global Privacy Control. */
  privacySignal: boolean;
  /** navigator.webdriver: a browser driven by test tools. */
  automated: boolean;
  /** A number from 0 to 1, drawn once for this visit. */
  draw: number;
}

/** Whether this visit's page load is measured. */
export function traceThisVisit(e: TraceEnv): boolean {
  return (COUNTED_HOSTS as readonly string[]).includes(e.hostname) && e.page !== null && COUNTED_PAGES.includes(e.page)
    && !e.signedIn && !e.privacySignal && !e.automated && e.draw < TRACE_SAMPLE;
}

/** A measured page's address as it leaves the browser: the path alone. */
export const tracedUrl = (url: string): string => {
  try { const u = new URL(url); return `${u.origin}${u.pathname}`; } catch { return url.split(/[?#]/)[0]; }
};
