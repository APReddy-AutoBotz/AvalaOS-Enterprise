import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESET_TOO_MANY, resetFailure } from './reset.ts';
import { troubleWords, TROUBLE_WORDS } from '../site/trouble.ts';

test('a request for a reset link: too many and never answered are said; any answer Supabase gave is not', () => {
  assert.equal(resetFailure(null), null);
  assert.deepEqual(resetFailure({ status: 429, message: 'For security purposes, you can only request this after 30 seconds.' }), { message: RESET_TOO_MANY, status: 429 });
  // Supabase's client, when the request reached nobody (Chrome, Firefox and Safari's words).
  for (const message of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
    const said = resetFailure({ name: 'AuthRetryableFetchError', status: 0, message });
    assert.deepEqual(said, { message: 'Failed to fetch', status: 0 }, message);
    assert.equal(troubleWords(said), TROUBLE_WORDS.unreachable);
  }
  assert.deepEqual(resetFailure({ message: 'TypeError: fetch failed' }), { message: 'Failed to fetch', status: 0 });
  // An answer: an email that could not be sent (only for an address with an account), a gateway, anything else.
  assert.equal(resetFailure({ name: 'AuthApiError', status: 500, message: 'Error sending recovery email' }), null);
  assert.equal(resetFailure({ name: 'AuthRetryableFetchError', status: 504, message: '' }), null);
  assert.equal(resetFailure({ name: 'AuthApiError', status: 400, message: 'Unable to validate email address: invalid format' }), null);
  assert.equal(resetFailure({ message: 'Something odd' }), null);
});

test('the live store asking for a reset link: no answer is said as unreachable, an answer is kept quiet', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const g = globalThis as { location?: unknown };
  const had = 'location' in g, before = g.location;
  g.location = { origin: 'http://made-up.invalid' };
  t.after(() => { if (had) g.location = before; else delete g.location; });
  const asked: string[] = [];
  const answer = (status: number | 'none') => (async (input: string | URL | Request) => {
    asked.push(String(input instanceof Request ? input.url : input));
    if (status === 'none') throw new TypeError('Failed to fetch');
    return new Response(status === 200 ? '{}' : JSON.stringify({ code: status, msg: 'Error sending recovery email' }), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof globalThis.fetch;
  const quiet = console.error;
  console.error = () => {};
  t.after(() => { console.error = quiet; });

  const reached = (status: number | 'none') => create('http://made-up.invalid', 'made-up-publishable-key', { fetch: answer(status) }).requestPasswordReset('someone@example.test');
  await assert.rejects(reached('none'), (e: { status?: number } & Error) => {
    assert.equal(e.status, 0);
    assert.equal(troubleWords(e), TROUBLE_WORDS.unreachable);
    return true;
  });
  assert.ok(asked.some(u => u.includes('/auth/v1/recover')), 'the store asked Supabase for the link');
  await assert.rejects(reached(429), (e: { status?: number } & Error) => e.status === 429 && e.message === RESET_TOO_MANY);
  await reached(200);
  await reached(500);
});
