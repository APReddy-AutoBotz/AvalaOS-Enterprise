// The four failures that are not the AI's, in plain words (overnight plan, round 2, item 4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAILURE_WORDS, failureOf, failureWords } from './failures.ts';

test('the browser\'s and the database\'s own words are read as the four failures', () => {
  assert.equal(failureOf(new TypeError('Failed to fetch')), 'offline');
  assert.equal(failureOf('Failed to fetch'), 'offline');
  assert.equal(failureOf('TypeError: Failed to fetch'), 'offline');
  assert.equal(failureOf('NetworkError when attempting to fetch resource.'), 'offline');
  assert.equal(failureOf('Load failed'), 'offline');
  assert.equal(failureOf({ name: 'Error', message: 'JWT expired', status: 401 }), 'signedOut');
  assert.equal(failureOf('JWT expired'), 'signedOut');
  assert.equal(failureOf({ message: 'the draft is at edit 7, not 6', status: 409, code: 'EDIT_CONFLICT' }), 'conflict');
  assert.equal(failureOf('the draft is at edit 7, not 6'), 'conflict');
  assert.equal(failureOf({ message: 'new row violates row-level security policy for table "document_edits"', status: 403 }), 'forbidden');
  assert.equal(failureOf('permission denied for table processes'), 'forbidden');
});

test('anything else keeps its own words, which the server writes for people', () => {
  for (const words of ['This revision is approved and cannot change.', 'Only an admin can do that.', 'The draft changed since you opened it. Reload and try again.', 'Process not found.']) {
    assert.equal(failureOf(words), null, words);
    assert.equal(failureWords(words, words), words);
  }
  assert.equal(failureOf(null), null);
  assert.equal(failureOf(new Error('Something else went wrong')), null);
});

test('the words never show the browser\'s or the database\'s own', () => {
  for (const w of Object.values(FAILURE_WORDS)) assert.ok(!/fetch|JWT|row-level|EDIT_CONFLICT/i.test(w), w);
  assert.equal(failureWords(new TypeError('Failed to fetch'), 'x'), FAILURE_WORDS.offline);
});
