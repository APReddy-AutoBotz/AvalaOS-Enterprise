import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EARLY_ERRORS, keepEarly } from './monitorLoad.ts';

test('the first errors are kept until the code has come; an empty one is not, and more than the limit are dropped', () => {
  const kept: unknown[] = [];
  assert.equal(keepEarly(kept, undefined), false);
  assert.equal(keepEarly(kept, ''), false);
  assert.equal(keepEarly(kept, new Error('a')), true);
  for (let i = 1; i < EARLY_ERRORS; i++) keepEarly(kept, `e${i}`);
  assert.equal(kept.length, EARLY_ERRORS);
  assert.equal(keepEarly(kept, 'one too many'), false);
  assert.equal(kept.length, EARLY_ERRORS);
});

// journey/monitoring.ts in a stand-in page: Sentry's code is not fetched when the page starts, only with the first
// error. Sentry marks the page when it starts (globalThis.__SENTRY__), so its absence shows the code never ran.
test('a page with nothing to report never loads Sentry; the first error loads it and it starts', async () => {
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const target = { addEventListener: (t: string, f: (e: unknown) => void) => { (listeners[t] ??= []).push(f); }, removeEventListener() {} };
  const g = globalThis as Record<string, unknown>;
  g.window = Object.assign(globalThis, target);
  g.document = { ...target };
  g.location = { hostname: 'localhost', origin: 'http://localhost', href: 'http://localhost/' };
  const m = await import('../../journey/monitoring.ts');
  const dsn = 'https://0123456789abcdef@o0.ingest.sentry.io/1';
  // As index.tsx does: the policy's breaches first, then errors.
  m.watchPolicy(dsn);
  m.startMonitoring(dsn);
  await new Promise(r => setTimeout(r, 300));
  assert.equal(g.__SENTRY__, undefined, 'nothing to report: Sentry was not loaded');
  assert.deepEqual(Object.keys(listeners).sort(), ['error', 'securitypolicyviolation', 'unhandledrejection'], 'the page listens');
  for (const f of listeners.error ?? []) f({ error: new Error('A made-up error') });
  for (let i = 0; i < 50 && g.__SENTRY__ === undefined; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(typeof g.__SENTRY__, 'object', 'the first error loaded Sentry and it started');
});
