// The call's readings that fail (the review chat's walk of preview 340, 9 December 2026, with the platform key out of
// credit): an unavailable AI is said in the usual words, never "tries again with your next note"; an end reading that
// failed never says the notes answered nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyTroubleWords, PLATFORM_UNAVAILABLE } from '../ai/refused.ts';
import { WORKSPACE_KEY_MISSING } from '../ai/providers.ts';
import { aiDownLine, aiDownWords, endReadOf, reviewOpening } from './readFailures.ts';
import { CALL_WORDS as W } from './words.ts';

test('a key out of credit or refused on the platform key: the usual words alone, which already say the work is saved', () => {
  for (const code of ['KEY_NO_CREDIT', 'KEY_REFUSED']) {
    assert.equal(aiDownWords(code, PLATFORM_UNAVAILABLE), PLATFORM_UNAVAILABLE);
    assert.equal(aiDownLine(code, PLATFORM_UNAVAILABLE), PLATFORM_UNAVAILABLE);
  }
  assert.ok(!aiDownLine('KEY_NO_CREDIT', PLATFORM_UNAVAILABLE)!.includes('next note'));
});

test('the workspace\'s own key: its words, then that the notes are kept and the list goes on', () => {
  const words = keyTroubleWords('no_credit', 'workspace', false);
  assert.equal(aiDownWords('KEY_NO_CREDIT', words), words);
  assert.equal(aiDownLine('KEY_NO_CREDIT', words), `${words} ${W.notesKeptList}`);
  assert.equal(aiDownLine('WORKSPACE_KEY_MISSING', WORKSPACE_KEY_MISSING), `${WORKSPACE_KEY_MISSING} ${W.notesKeptList}`);
});

test('no provider set up is the platform\'s trouble; an empty message falls back to the platform\'s words', () => {
  assert.equal(aiDownLine('NOT_CONFIGURED', 'Supabase environment is incomplete.'), PLATFORM_UNAVAILABLE);
  assert.equal(aiDownLine('KEY_REFUSED', '  '), PLATFORM_UNAVAILABLE);
});

test('any other failure is not the AI being unavailable: the panel keeps its own lines for those', () => {
  for (const code of [undefined, 'RATE_LIMITED', 'BUDGET_EXCEEDED', 'PROVIDER_ERROR', 'TRUNCATED']) {
    assert.equal(aiDownLine(code, 'Something'), null, String(code));
    assert.equal(aiDownWords(code, 'Something'), null, String(code));
  }
});

test('how far the end reading read the notes', () => {
  assert.equal(endReadOf(null), 'read');
  assert.equal(endReadOf({ failed: 0, of: 2 }), 'read');
  assert.equal(endReadOf({ failed: 0, of: 0 }), 'read', 'nothing left to read');
  assert.equal(endReadOf({ failed: 1, of: 2 }), 'partly');
  assert.equal(endReadOf({ failed: 2, of: 2 }), 'notRead');
  assert.equal(endReadOf(null, true), 'notRead', 'the month\'s allowance used up: no end reading ran');
});

test('the review\'s opening: with nothing to tick, never "did not answer" when the notes were not read', () => {
  assert.deepEqual(reviewOpening(true, 'read'), { line: W.reviewNothing, partly: null });
  assert.deepEqual(reviewOpening(true, 'notRead'), { line: W.reviewNotRead, partly: null });
  assert.deepEqual(reviewOpening(true, 'partly'), { line: W.reviewNotRead, partly: null });
  assert.deepEqual(reviewOpening(true, 'read', true), { line: W.reviewNothingDemo, partly: null });
  assert.ok(!W.reviewNotRead.includes('did not answer'));
  // Something listed: the usual line, and after a failure that the list may miss what the notes not read answer.
  assert.deepEqual(reviewOpening(false, 'read'), { line: W.reviewLine, partly: null });
  assert.deepEqual(reviewOpening(false, 'partly'), { line: W.reviewLine, partly: W.reviewPartlyRead });
  assert.deepEqual(reviewOpening(false, 'notRead'), { line: W.reviewLine, partly: W.reviewPartlyRead });
});
