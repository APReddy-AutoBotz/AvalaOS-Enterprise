// "Test this key" for admins only (S5; first chat, round 2 of 11 December 2026, block 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KEY_TEST_ADMINS_ONLY, mayTestKey } from './keyTest.ts';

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
