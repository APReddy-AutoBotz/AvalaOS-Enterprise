// "Test this key" for admins only (S5; first chat, round 2 of 11 December 2026, block 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KEY_TEST_ADMINS_ONLY, KEY_TEST_REFUSED, keyStateLine, mayTestKey } from './keyTest.ts';

test('only an admin may test the key; any other or unknown role may not', () => {
  assert.equal(mayTestKey('admin'), true);
  for (const role of ['editor', 'viewer', 'Admin', '', null, undefined]) assert.equal(mayTestKey(role), false, String(role));
});

test('the refusal says who can, in plain words', () => {
  assert.match(KEY_TEST_ADMINS_ONLY, /admin/);
  assert.doesNotMatch(KEY_TEST_ADMINS_ONLY, /@|[A-Z]{3,}_/);
});

test('journey-ai refuses a test by anyone but an admin before it reads the key or calls a provider', () => {
  const src = readFileSync(new URL('../../supabase/functions/journey-ai/index.ts', import.meta.url), 'utf8');
  const refusal = src.indexOf("if (request.action === 'health' && !mayTestKey(await memberRole(authHeader, request.workspaceId, user.id)))");
  assert.ok(refusal > 0, 'the refusal is in journey-ai');
  assert.ok(src.indexOf("return fail(403, 'ADMIN_ONLY', KEY_TEST_ADMINS_ONLY)", refusal) > refusal, 'it answers with the plain words');
  // Inside the signed-in branch: after the membership check, before the caller's id is kept.
  assert.ok(src.lastIndexOf('isMember(authHeader, request.workspaceId)', refusal) > 0);
  assert.ok(src.indexOf('userId = user.id;', refusal) > refusal);
  // Before the key is read and before the test's provider request.
  assert.ok(refusal < src.indexOf('let conn: AiConnection;'), 'before the key is read');
  assert.ok(refusal < src.indexOf('providerRequest(conn, testRequestBody(conn))'), 'before the provider is called');
  // The role is read with the caller's own token, so the row rules decide what it can see.
  assert.match(src, /workspace_members\?workspace_id=eq\.\$\{workspaceId\}&user_id=eq\.\$\{userId\}&select=role`, \{\n\s+headers: \{ apikey: PUBLISHABLE_KEY, Authorization: authHeader \}/);
});

// Review chat, 11 December 2026: one word for one thing, and the line under the key read at once after a test.
test('the test says "refused", the word Ask Avala uses for a refused key, never "rejected"', async () => {
  const { keyTroubleWords } = await import('./refused.ts');
  assert.equal(KEY_TEST_REFUSED, 'The AI provider refused the key.');
  assert.match(keyTroubleWords('refused', 'workspace', true), /refused/);
  const src = readFileSync(new URL('../../supabase/functions/journey-ai/index.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("fail(502, 'PROVIDER_AUTH', KEY_TEST_REFUSED)"), 'journey-ai answers a refused test with these words');
  assert.doesNotMatch(src, /rejected the key/);
});

test('the line under the key: when it was used and tested, and how the test went', () => {
  const when = (iso: string) => `<${iso}>`;
  assert.equal(keyStateLine({ lastUsedAt: null, lastTestedAt: null, lastTestOk: null }, when), 'Not used yet. Not tested yet.');
  assert.equal(keyStateLine({ lastUsedAt: null, lastTestedAt: 't', lastTestOk: false }, when), 'Not used yet. Tested <t>: it did not work.');
  assert.equal(keyStateLine({ lastUsedAt: 'u', lastTestedAt: 't', lastTestOk: true }, when), 'Last used <u>. Tested <t>: it worked.');
});
