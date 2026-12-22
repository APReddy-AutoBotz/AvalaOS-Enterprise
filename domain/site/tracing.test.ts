import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACE_SAMPLE, traceThisVisit, tracedUrl, type TraceEnv } from './tracing.ts';

const visit = (over: Partial<TraceEnv> = {}): TraceEnv => ({ hostname: 'avalaos.com', page: 'home', signedIn: false, privacySignal: false, automated: false, draw: 0.01, ...over });

test('one visit in twenty to a public page on avalaos.com, signed out, is measured', () => {
  assert.equal(TRACE_SAMPLE, 0.05);
  for (const page of ['home', 'privacy', 'terms', 'security', 'demo'] as const) assert.equal(traceThisVisit(visit({ page })), true, page);
  assert.equal(traceThisVisit(visit({ draw: 0.0499 })), true);
  assert.equal(traceThisVisit(visit({ draw: 0.05 })), false, 'the other nineteen in twenty');
  assert.equal(traceThisVisit(visit({ hostname: 'www.avalaos.com' })), true);
});

test('never while a person is signed in, never in the product, never on a preview, nor where the browser asks not to be', () => {
  assert.equal(traceThisVisit(visit({ signedIn: true })), false, 'a sign-in session in the browser');
  assert.equal(traceThisVisit(visit({ page: null })), false, 'the product (sign-in and every screen after it)');
  assert.equal(traceThisVisit(visit({ page: 'unsubscribe' })), false, 'the unsubscribe page carries a token');
  assert.equal(traceThisVisit(visit({ hostname: 'deploy-preview-1--avala-os.netlify.app' })), false);
  assert.equal(traceThisVisit(visit({ hostname: '127.0.0.1' })), false);
  assert.equal(traceThisVisit(visit({ privacySignal: true })), false);
  assert.equal(traceThisVisit(visit({ automated: true })), false);
});

test('a measured page\'s address leaves as its path alone', () => {
  assert.equal(tracedUrl('https://avalaos.com/privacy?utm_source=x&t=abc#top'), 'https://avalaos.com/privacy');
  assert.equal(tracedUrl('https://avalaos.com/'), 'https://avalaos.com/');
});

// journey/monitoring.ts in a stand-in page on avalaos.com: a drawn visit loads Sentry with tracing at once; a visit
// with a sign-in session does not load it at all.
test('a drawn visit loads Sentry with its page load measured; a signed-in one loads nothing', async () => {
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const target = { addEventListener: (t: string, f: (e: unknown) => void) => { (listeners[t] ??= []).push(f); }, removeEventListener() {} };
  const g = globalThis as Record<string, unknown>;
  g.window = Object.assign(globalThis, target);
  g.document = { ...target, readyState: 'complete', visibilityState: 'visible' };
  g.location = { hostname: 'avalaos.com', origin: 'https://avalaos.com', href: 'https://avalaos.com/', pathname: '/' };
  Object.defineProperty(globalThis, 'navigator', { value: { webdriver: false, doNotTrack: null, userAgent: 'test' }, configurable: true });
  // As a browser's storage lists its keys (journey/home/visits.ts, hasSession): the application's session is there.
  const storage: Record<string, string> = { 'avala.journey.auth': '{}' };
  g.localStorage = storage;
  const m = await import('../../journey/monitoring.ts');
  const dsn = 'https://0123456789abcdef@o0.ingest.sentry.io/1';
  m.startMonitoring(dsn);

  // Signed in (the store holds the application's session): not measured, nothing loaded, even with the draw.
  assert.equal(m.traceIfDrawn('home', 0.001, dsn), false);
  await new Promise(r => setTimeout(r, 300));
  assert.equal(g.__SENTRY__, undefined);

  // Signed out and drawn: Sentry loads at once, its tracing on.
  delete storage['avala.journey.auth'];
  assert.equal(m.traceIfDrawn('home', 0.001, dsn), true);
  for (let i = 0; i < 50 && g.__SENTRY__ === undefined; i++) await new Promise(r => setTimeout(r, 100));
  const S = await import('@sentry/react');
  const options = S.getClient()?.getOptions();
  assert.equal(options?.tracesSampleRate, 1);
  assert.deepEqual(options?.tracePropagationTargets, [], 'no trace headers to any other site');
  assert.ok(options?.integrations.some(i => i.name === 'BrowserTracing'), 'the page load is measured');
});
