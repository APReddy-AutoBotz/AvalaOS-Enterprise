import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD_HINT, PASSWORD_MIN, PASSWORD_REFUSED, weakPasswordWords } from './password.ts';

test('a password Supabase refuses as weak is said in plain words', () => {
  assert.equal(weakPasswordWords({ code: 'weak_password' }), PASSWORD_REFUSED);
  assert.equal(weakPasswordWords({ name: 'AuthWeakPasswordError' }), PASSWORD_REFUSED);
  assert.equal(weakPasswordWords({ code: 'same_password' }), null);
  assert.equal(weakPasswordWords(null), null);
});

test('the words name the rule set in Supabase', () => {
  assert.equal(PASSWORD_MIN, 8);
  assert.match(PASSWORD_HINT, /8 characters/);
  assert.match(PASSWORD_HINT, /letters and digits/);
  assert.match(PASSWORD_REFUSED, /8 characters, with both letters and digits/);
});
