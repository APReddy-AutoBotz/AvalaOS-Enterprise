import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEVERAL_LIMIT, SEVERAL_WORDS, readingFailedLine, severalKey, sourceToReuse } from './several.ts';
import { OWN_WORDS_LIMIT } from '../plan/start.ts';
import { LIMITS } from '../ai/gateway.ts';
import { keysToForget } from '../site/storage.ts';

test('a failed reading: the allowance and "too long" in plain words that say what still works; anything else as it came', () => {
  assert.equal(readingFailedLine('BUDGET_EXCEEDED', 'Monthly AI allowance reached.'), SEVERAL_WORDS.allowance);
  assert.match(SEVERAL_WORDS.allowance, /one by one, by choice or typing, still works/);
  assert.match(SEVERAL_WORDS.allowance, /what you typed stays in the box/);
  for (const code of ['TOO_LARGE', 'TRUNCATED']) assert.equal(readingFailedLine(code, 'At most 400 segments per call.'), SEVERAL_WORDS.tooLong);
  assert.doesNotMatch(SEVERAL_WORDS.tooLong, /segment|token|max/i, 'no internal words');
  assert.equal(readingFailedLine('RATE_LIMITED', 'Too many AI requests. Try again in 20 seconds.'), 'Too many AI requests. Try again in 20 seconds.');
  assert.equal(readingFailedLine(undefined, 'Network error'), 'Network error');
});

test('the box holds what one reading can take, and what is kept on the device goes at sign-out', () => {
  assert.equal(SEVERAL_LIMIT, OWN_WORDS_LIMIT);
  assert.ok(SEVERAL_LIMIT < LIMITS.maxTotalChars);
  assert.equal(severalKey('p-1'), 'avala:answers:p-1');
  assert.deepEqual(keysToForget(['avala:answers:p-1', 'avala:answer', 'other']), ['avala:answers:p-1']);
});

test('a retry after a failed save uses the source already saved; changed words make a new one', () => {
  assert.equal(sourceToReuse(null, 'MIRO can be used.'), null);
  assert.equal(sourceToReuse({ key: 'ans-2', notes: 'MIRO can be used.' }, 'MIRO can be used.'), 'ans-2');
  assert.equal(sourceToReuse({ key: 'ans-2', notes: 'MIRO can be used.' }, 'MIRO can be used. MIGO cannot.'), null);
});
