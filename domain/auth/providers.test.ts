import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enabledProviders, providerLabel, providerScopes, redirectError, withoutRedirectError } from './providers.ts';

test('only the providers the server has turned on are offered, Google first', () => {
  assert.deepEqual(enabledProviders({ external: { azure: true, google: true, github: true, email: true } }), ['google', 'azure']);
  assert.deepEqual(enabledProviders({ external: { google: false, azure: true } }), ['azure']);
  assert.deepEqual(enabledProviders({ external: { google: 'true' } }), []);
  assert.deepEqual(enabledProviders({}), []);
  assert.deepEqual(enabledProviders(null), []);
  assert.deepEqual(enabledProviders('nonsense'), []);
  assert.equal(providerLabel('azure'), 'Microsoft');
  assert.equal(providerScopes('azure'), 'email');
  assert.equal(providerScopes('google'), undefined);
});

test('an uninvited email coming back from a provider is told sign-up is by invitation', () => {
  // What Supabase sends when the invite-only trigger refuses the new account.
  const m = redirectError('?error=server_error&error_code=unexpected_failure&error_description=Database+error+saving+new+user', '');
  assert.match(m!, /^Sign-up is by invitation/);
  assert.match(redirectError('', '#error=server_error&error_description=Database%20error%20saving%20new%20user')!, /^Sign-up is by invitation/);
});

test('other provider errors get a plain message; an address without an error gets none', () => {
  assert.match(redirectError('?error=access_denied&error_description=The+user+cancelled', '')!, /cancelled/);
  assert.match(redirectError('', '#error=server_error&error_description=Unverified+email+with+azure.+A+confirmation+email+has+been+sent+to+your+azure+email')!, /confirmation email/);
  assert.match(redirectError('?error=validation_failed&error_description=Unsupported+provider%3A+provider+is+not+enabled', '')!, /not available yet/);
  assert.equal(redirectError('?error=temporarily_unavailable', ''), 'Sign-in did not complete.');
  // An emailed link (password reset, confirmation) that has expired or was used already.
  assert.equal(redirectError('', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'), 'That link has expired or has already been used. Ask for a new one.');
  assert.equal(redirectError('', '#access_token=abc&refresh_token=def'), null);
  assert.equal(redirectError('?next=%2Fwork', ''), null);
});

test('the error is taken out of the address and nothing else is', () => {
  assert.equal(withoutRedirectError('/signin', '?error=server_error&error_description=x', ''), '/signin');
  assert.equal(withoutRedirectError('/signin', '?next=a&error=e', '#error=e&error_code=c&error_description=d'), '/signin?next=a');
  assert.equal(withoutRedirectError('/signin', '', '#access_token=abc'), '/signin#access_token=abc');
});

test('the live store sends the person to Google and Microsoft to choose the account, each time', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: (async () => new Response('{}')) as typeof globalThis.fetch });
  await store.currentUser(); // the client has started before this stands in for the browser it leaves from
  const sent: URL[] = [];
  const location = { origin: 'http://made-up.invalid', href: 'http://made-up.invalid/signin', assign: (to: string) => { sent.push(new URL(to)); } };
  const g = globalThis as Record<string, unknown>;
  const standIns: Record<string, unknown> = { location, window: { location }, document: {} };
  const before = Object.keys(standIns).map(k => [k, k in g, g[k]] as const);
  Object.assign(g, standIns);
  t.after(() => { for (const [k, had, value] of before) { if (had) g[k] = value; else delete g[k]; } });

  for (const provider of ['google', 'azure', 'google'] as const) await store.signInWithProvider(provider);
  assert.deepEqual(sent.map(u => [u.pathname, u.searchParams.get('provider')]), [['/auth/v1/authorize', 'google'], ['/auth/v1/authorize', 'azure'], ['/auth/v1/authorize', 'google']]);
  for (const u of sent) {
    assert.equal(u.searchParams.get('prompt'), 'select_account', `${u.searchParams.get('provider')} is asked to let the person choose`);
    assert.equal(u.searchParams.get('redirect_to'), 'http://made-up.invalid/signin', 'the person still comes back to the sign-in page');
  }
  assert.deepEqual(sent.map(u => u.searchParams.get('scopes')), [null, 'email', null], 'nothing more is asked of the account');
});
