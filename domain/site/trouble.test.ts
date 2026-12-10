import test from 'node:test';
import assert from 'node:assert/strict';
import { troubleKind, troubleWords, TROUBLE_WORDS } from './trouble.ts';

class StoreError extends Error {
  status: number; code?: string;
  constructor(status: number, message: string, code?: string) { super(message); this.status = status; if (code) this.code = code; }
}

test('the request never reached Avala OS: the shapes browsers and the libraries give', () => {
  for (const m of ['TypeError: Failed to fetch', 'Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'fetch failed', 'Failed to send a request to the Edge Function'])
    assert.equal(troubleKind(new StoreError(500, m)), 'unreachable', m);
  assert.equal(troubleKind(Object.assign(new Error('x'), { name: 'AuthRetryableFetchError' })), 'unreachable');
  assert.equal(troubleWords(new StoreError(500, 'TypeError: Failed to fetch')), TROUBLE_WORDS.unreachable);
});

test('the session has ended: 401, the expired token, the codes PostgREST gives', () => {
  assert.equal(troubleKind(new StoreError(500, 'JWT expired')), 'session');
  assert.equal(troubleKind(new StoreError(401, 'Sign in again.')), 'session');
  assert.equal(troubleKind(new StoreError(500, 'anything', 'PGRST301')), 'session');
  assert.equal(troubleKind(new StoreError(400, 'Invalid Refresh Token: Refresh Token Not Found')), 'session');
});

test('the database refused the person, in its own technical words', () => {
  assert.equal(troubleKind(new StoreError(403, 'new row violates row-level security policy for table "processes"')), 'access');
  assert.equal(troubleKind(new StoreError(403, 'permission denied for function invite_member')), 'access');
});

test('someone else changed or removed it first', () => {
  assert.equal(troubleKind(new StoreError(500, 'JSON object requested, multiple (or no) rows returned')), 'changed');
  assert.equal(troubleKind(new StoreError(500, 'Cannot coerce the result to a single JSON object')), 'changed');
  assert.equal(troubleKind(new StoreError(409, 'Reload to approve.', 'VERSION_CONFLICT')), 'changed');
});

test("the server's own words pass through unchanged, a 403 with them included", () => {
  for (const e of [new StoreError(403, 'Only an admin can change the AI provider.'), new StoreError(409, '"SAP" is already on the list.'), new StoreError(400, 'Enter a work email address, like name@company.com.'), new StoreError(500, 'Something broke on our side.')]) {
    assert.equal(troubleKind(e), null, e.message);
    assert.equal(troubleWords(e), e.message);
  }
  assert.equal(troubleWords('not an error'), 'Something went wrong.');
  assert.equal(troubleWords(null, 'Could not save.'), 'Could not save.');
});

test('every line is plain: no code, no status, no library word', () => {
  for (const w of Object.values(TROUBLE_WORDS)) assert.doesNotMatch(w, /JWT|fetch|PGRST|RLS|row-level|\d{3}|error/i);
});
