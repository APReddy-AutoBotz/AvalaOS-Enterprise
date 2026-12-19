// Two-step sign-in (overnight plan of 11 December 2026, first chat, block 1): when the code is asked, and its lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCode, codeNeeded, codeTrouble, levelOf, TWO_STEP } from './twoStep.ts';

// A made-up token: header.payload.signature, the payload base64url-encoded. Never a real token.
const token = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;

test('the code is asked only with a confirmed factor and a session not yet past it', () => {
  const confirmed = [{ status: 'verified', factor_type: 'totp' }];
  assert.equal(codeNeeded({ level: 'aal1', factors: confirmed }), true);
  assert.equal(codeNeeded({ level: null, factors: confirmed }), true);
  assert.equal(codeNeeded({ level: 'aal2', factors: confirmed }), false);
  // No factor, or one set up but never confirmed: sign-in is exactly as today.
  assert.equal(codeNeeded({ level: 'aal1', factors: [] }), false);
  assert.equal(codeNeeded({ level: 'aal1', factors: [{ status: 'unverified', factor_type: 'totp' }] }), false);
  // A phone factor is not ours to ask for (we offer the app only).
  assert.equal(codeNeeded({ level: 'aal1', factors: [{ status: 'verified', factor_type: 'phone' }] }), false);
});

test('the session level is read from the token, and nothing unreadable passes for "aal2"', () => {
  assert.equal(levelOf(token({ aal: 'aal2', sub: 'made-up' })), 'aal2');
  assert.equal(levelOf(token({ aal: 'aal1' })), 'aal1');
  assert.equal(levelOf(token({ sub: 'made-up' })), null);
  for (const bad of [null, undefined, '', 'no-dots', 'a.!!!.b', `x.${Buffer.from('not json').toString('base64url')}.y`]) assert.equal(levelOf(bad), null);
  assert.equal(codeNeeded({ level: levelOf('garbage'), factors: [{ status: 'verified' }] }), true);
});

test('six digits, spaces and dashes allowed between them', () => {
  assert.equal(cleanCode('123456'), '123456');
  assert.equal(cleanCode(' 123 456 '), '123456');
  assert.equal(cleanCode('123-456'), '123456');
  for (const bad of ['12345', '1234567', 'abcdef', '12 34 5a', '']) assert.equal(cleanCode(bad), null);
});

test('one plain line each for a wrong code, a code that ran out and too many tries; nothing else is guessed', () => {
  assert.equal(codeTrouble({ code: 'mfa_verification_failed', status: 422 }), TWO_STEP.wrong);
  assert.equal(codeTrouble({ code: 'mfa_challenge_expired', status: 422 }), TWO_STEP.expired);
  assert.equal(codeTrouble({ code: 'over_request_rate_limit', status: 429 }), TWO_STEP.tooMany);
  assert.equal(codeTrouble({ status: 429 }), TWO_STEP.tooMany);
  assert.equal(codeTrouble({ code: 'mfa_verification_rejected', status: 403 }), TWO_STEP.tooMany);
  assert.equal(codeTrouble({ code: 'unexpected_failure', status: 500 }), null);
  assert.equal(codeTrouble(new Error('made up')), null);
  assert.equal(codeTrouble(null), null);
});

test('the words promise nothing the product does not do', () => {
  // Nothing forces it yet (no enforcement in this pull request), so no line may say it is required.
  for (const w of Object.values(TWO_STEP)) {
    const s = typeof w === 'function' ? w('11 December 2026 at 21:30 (UTC+5:30)') : w;
    assert.doesNotMatch(s, /\b(required|must use|recovery code|backup code)\b/i, s);
    assert.doesNotMatch(s, /organisation/);
  }
  // The key is shown once and not kept in the page: the words say so, no more.
  assert.match(TWO_STEP.keyOnce, /shown only now/);
});
