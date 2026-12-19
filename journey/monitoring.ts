// Error monitoring (Sentry, free Developer plan). Off unless the build has VITE_SENTRY_DSN: then the SDK is
// loaded on demand, errors only (no session replay, no performance tracing, no console logs), and every
// report goes through scrubEvent (domain/site/errors.ts) first: no account, email address or link token.
// The content security policy's breaches (domain/site/csp.ts) go the same way, one short message each
// (domain/site/cspReport.ts), heard from the browser's own event: nothing on the page waits for them.
//
// Loaded only when there is something to send (the 50-item check's item 42, 19 December 2026): the SDK is about
// 150 kB compressed, more than half of what the homepage fetched. Until then the page only listens, with the
// browser's own events, and keeps the first errors and breaches; the first of them loads the SDK, which then sends
// what was kept and listens for itself. A page with nothing to report never downloads it.
import { scrubBreadcrumb, scrubEvent, type ReportBreadcrumb, type ReportEvent } from '../domain/site/errors.ts';
import { POLICY_REPORTS_PER_PAGE, policyReport, type PolicyReport } from '../domain/site/cspReport.ts';
import { EARLY_ERRORS, keepEarly } from '../domain/site/monitorLoad.ts';
import { traceThisVisit, tracedUrl } from '../domain/site/tracing.ts';
import type { PublicPage } from '../domain/site/pages.ts';
import { hasSession } from './home/visits.ts';

type SentryModule = typeof import('@sentry/react');
let sentry: SentryModule | null = null;
let loading: Promise<void> | null = null;
let address: string | undefined;
let listening = false;
const early: unknown[] = [];
const earlyPolicy: PolicyReport[] = [];
const policySeen = new Set<string>();

const sendPolicy = (S: SentryModule, r: PolicyReport) => S.captureMessage(r.message, { level: 'warning', tags: r.tags });

/**
 * Loads the SDK once, the first time something is to be sent, and sends what was kept. With `trace`, the visit was
 * drawn for measuring (domain/site/tracing.ts): the page's own load is measured and nothing after it.
 */
function load(trace = false): Promise<void> {
  if (!address) return Promise.resolve();
  if (!loading) loading = (async () => {
    try {
      const S = await import('@sentry/react');
      S.init({
        dsn: address,
        environment: location.hostname === 'avalaos.com' ? 'production' : location.hostname.endsWith('.netlify.app') ? 'preview' : 'local',
        sendDefaultPii: false,
        // The draw is made before loading (traceThisVisit), so a drawn visit is measured whole and no other is.
        tracesSampleRate: trace ? 1 : 0,
        ...(trace ? {
          integrations: [S.browserTracingIntegration({ instrumentNavigation: false, instrumentPageLoad: true })],
          // No request of the page carries Sentry's trace headers to another site.
          tracePropagationTargets: [],
          beforeSendTransaction: (event: Parameters<NonNullable<Parameters<typeof S.init>[0]['beforeSendTransaction']>>[0]) => {
            const e = scrubEvent(event as ReportEvent) as typeof event;
            if (e.transaction) e.transaction = tracedUrl(`${location.origin}${e.transaction}`).slice(location.origin.length) || '/';
            if (e.request?.url) e.request = { url: tracedUrl(e.request.url) };
            return e;
          },
        } : {}),
        beforeSend: event => scrubEvent(event as ReportEvent) as typeof event,
        beforeBreadcrumb: crumb => scrubBreadcrumb(crumb as ReportBreadcrumb) as typeof crumb | null,
      });
      sentry = S;
      for (const e of early.splice(0)) S.captureException(e);
      for (const r of earlyPolicy.splice(0)) sendPolicy(S, r);
    } catch { /* monitoring must never stop the product */ }
  })();
  return loading;
}

/**
 * Starts listening for errors the page does not catch. Loads nothing: the SDK comes with the first error (load),
 * and from then on listens itself, so these listeners stand back once it is there.
 */
export function startMonitoring(dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN): void {
  if (!dsn || listening || typeof window === 'undefined') return;
  listening = true;
  address ??= dsn;
  const kept = (error: unknown) => {
    if (sentry) return; // the SDK's own handlers report it
    if (keepEarly(early, error)) void load();
  };
  window.addEventListener('error', e => kept(e.error ?? e.message));
  window.addEventListener('unhandledrejection', e => kept(e.reason));
}

/**
 * On a public page: one visit in twenty, signed out, has its page load measured (domain/site/tracing.ts). A visit
 * not drawn changes nothing: the SDK still loads only when there is an error to send.
 */
export function traceIfDrawn(page: PublicPage, draw = Math.random(), dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN): boolean {
  if (!dsn || typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const drawn = traceThisVisit({
    hostname: location.hostname, page, signedIn: hasSession(),
    privacySignal: nav.doNotTrack === '1' || nav.globalPrivacyControl === true, automated: nav.webdriver === true, draw,
  });
  if (!drawn) return false;
  address ??= dsn;
  void load(true);
  return true;
}

/** An error the product caught (a screen that failed to draw). Kept until the SDK has loaded, which it starts. */
export function report(error: unknown): void {
  if (sentry) { sentry.captureException(error); return; }
  if (!address) return;
  if (early.length < EARLY_ERRORS) early.push(error);
  void load();
}

/**
 * Listens for what the content security policy blocks (or would block, in report-only mode) and reports
 * it, kept until the SDK has loaded, which it starts. Called before the page draws, so a breach while it loads is heard.
 */
export function watchPolicy(dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN): void {
  if (!dsn || typeof document === 'undefined') return;
  address ??= dsn;
  document.addEventListener('securitypolicyviolation', e => {
    try {
      const r = policyReport(e, policySeen, location.origin);
      if (!r) return;
      if (sentry) { sendPolicy(sentry, r); return; }
      if (earlyPolicy.length < POLICY_REPORTS_PER_PAGE) earlyPolicy.push(r);
      void load();
    } catch { /* monitoring must never stop the product */ }
  });
}
