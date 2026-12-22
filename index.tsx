import React from 'react';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/outfit/wght.css';
import './index.css';
import ReactDOM from 'react-dom/client';
import { parseJourneyPath } from './domain/workspace/route';
import { canonicalUrl, DEMO_BASE, demoPath, publicPage } from './domain/site/pages';
import { smallLetters } from './domain/site/appPaths';
import { teardownCanonical, teardownSlug } from './domain/site/teardownPath';
import { startMonitoring, traceIfDrawn, watchPolicy } from './journey/monitoring';
import { ErrorBoundary } from './journey/ErrorBoundary';
import { startCounting } from './journey/home/visits';
import { askForDemoFiles } from './journey/demo/demoFiles';
import { openingFiles } from './journey/openingFiles';
import { DEMO_START_STAGE } from './domain/site/demo';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// The process journey (/signin, /work, /processes, /process/:id/:stage) is the application. Any other
// path goes to My work, so no route reaches the earlier screens, including the earlier
// assessment versions; they are no longer part of the build.
// The exceptions are the public pages: "/" (the homepage), /privacy, /terms and /security (the trust
// pages), which load without the application, /demo, the product on the sample case in the browser, and
// /unsubscribe, which stops the weekday email from the link in it.
// A page opened with capitals in its address (/settings/People) is that page; the address is put right first.
const small = smallLetters(window.location.pathname);
if (small) window.history.replaceState(window.history.state, '', small + window.location.search + window.location.hash);
const pub = publicPage(window.location.pathname);
// One address per public page for search engines, whichever address it was opened at (www, a preview, a
// link with campaign words, a page inside the demo): domain/site/pages.ts, `canonicalUrl`. A teardown in the
// demo names its own address (domain/site/teardownPath.ts).
const canonical = pub && (teardownCanonical(window.location.pathname) ?? canonicalUrl(pub));
if (canonical) {
  const link = document.createElement('link');
  link.rel = 'canonical';
  link.href = canonical;
  document.head.appendChild(link);
}
if (!pub && !parseJourneyPath(window.location.pathname)) {
  window.history.replaceState(null, '', `/work${window.location.hash}`);
}
// The demo's data and its first screen's code are asked for now, beside the demo's own code.
if (pub === 'demo') {
  askForDemoFiles(window.location.pathname);
  const at = teardownSlug(window.location.pathname) ? null : parseJourneyPath(demoPath(window.location.pathname));
  // /demo itself opens the sample's assessment (journey/demo/DemoApp.tsx).
  const bare = window.location.pathname.replace(/\/+$/, '') === DEMO_BASE;
  if (bare || at) void openingFiles(bare ? { page: 'process', processId: '', stage: DEMO_START_STAGE } : at!);
}
const Root = React.lazy(async (): Promise<{ default: React.ComponentType }> => {
  if (pub === 'home') return import('./journey/home/HomePage');
  if (pub === 'demo') return import('./journey/demo/DemoApp');
  if (pub === 'unsubscribe') return import('./journey/home/UnsubscribePage');
  if (pub) {
    const id = pub;
    const { default: TrustPage } = await import('./journey/home/TrustPage');
    return { default: () => <TrustPage id={id} /> };
  }
  return import('./journey/ProductApp');
});

// The demo's code takes a moment on a slow line: the product's own spinner (journey/ui.tsx) stands in from the start.
const Opening = () => (
  <div role="status" className="flex items-center gap-3 p-8 text-sm text-slate-500">
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-[#002C4B]" aria-hidden />
    Loading…
  </div>
);

// Errors are reported only when the build has VITE_SENTRY_DSN (journey/monitoring.ts), and so is what the
// content security policy blocks (domain/site/csp.ts, written into the built site by vite.config.ts).
watchPolicy();
startMonitoring();

// Visits to the public pages are counted on avalaos.com only, signed out (package 12, journey/home/visits.ts).
if (pub) startCounting(pub);
// One visit in twenty to a public page, signed out, has its page load measured (domain/site/tracing.ts).
if (pub) traceIfDrawn(pub);

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <React.Suspense fallback={pub === 'demo' ? <Opening /> : null}>
        <Root />
      </React.Suspense>
    </ErrorBoundary>
  </React.StrictMode>
);
