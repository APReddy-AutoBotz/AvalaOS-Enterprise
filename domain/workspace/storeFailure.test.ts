import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORE_FAILURE_WORDS, storeFailureKind, storeFailureLine, storeFailureOf } from './storeFailure.ts';

test('the kind of failure from the status, the database\'s code, and the browser\'s own words for a lost connection', () => {
  assert.equal(storeFailureKind(500, 'TypeError: Failed to fetch'), 'offline');
  assert.equal(storeFailureKind(undefined, 'NetworkError when attempting to fetch resource.'), 'offline');
  assert.equal(storeFailureKind(500, 'Load failed'), 'offline');
  assert.equal(storeFailureKind(0, 'anything'), 'offline');
  assert.equal(storeFailureKind(401, 'Sign in again.'), 'signedOut');
  assert.equal(storeFailureKind(500, 'JWT expired', 'PGRST301'), 'signedOut');
  assert.equal(storeFailureKind(403, 'new row violates row-level security policy'), 'forbidden');
  assert.equal(storeFailureKind(409, 'The draft changed since you opened it. Reload and try again.'), 'stale');
  assert.equal(storeFailureKind(422, 'The edit is empty.'), 'other');
  assert.equal(storeFailureKind(500, 'Something broke on our side.'), 'other');
});

test('plain words for a save and for a load; anything else as it came', () => {
  assert.equal(storeFailureLine(0, 'Failed to fetch'), STORE_FAILURE_WORDS.save.offline);
  assert.equal(storeFailureLine(0, 'Failed to fetch', undefined, 'load'), STORE_FAILURE_WORDS.load.offline);
  assert.equal(storeFailureLine(422, 'The edit is empty.'), 'The edit is empty.');
  for (const words of [STORE_FAILURE_WORDS.save, STORE_FAILURE_WORDS.load]) for (const line of Object.values(words)) {
    // No technical word reaches a person.
    assert.doesNotMatch(line, /fetch|JWT|RLS|row-level|409|403|401|TypeError/);
  }
  // A save that failed never claims it was saved.
  for (const line of Object.values(STORE_FAILURE_WORDS.save)) assert.match(line, /not saved/);
});

test('from a thrown error', () => {
  assert.equal(storeFailureOf(Object.assign(new Error('Sign in again.'), { status: 401 })), STORE_FAILURE_WORDS.save.signedOut);
  assert.equal(storeFailureOf(new TypeError('Failed to fetch')), STORE_FAILURE_WORDS.save.offline);
  assert.equal(storeFailureOf(null), 'Something went wrong.');
  assert.equal(storeFailureOf(Object.assign(new Error('no'), { status: 403 }), 'load'), STORE_FAILURE_WORDS.load.forbidden);
});
