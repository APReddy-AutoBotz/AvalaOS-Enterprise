import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorCodesOf, keyTroubleOf, keyTroubleWords, ownerAlert, platformTroubleLine, PLATFORM_UNAVAILABLE, shouldAlertOwner, troubleStillOpen, KEY_CODE } from './refused.ts';

// Owner's plan of 6 December 2026, change (a): 401 is a refused key; 403 counts only with a key error code.
test('401 is a refused key, whatever the body says', () => {
  assert.equal(keyTroubleOf(401, { error: { message: 'Your API key has expired. Create a new API key to continue.' } }), 'refused');
  assert.equal(keyTroubleOf(401, {}), 'refused');
  assert.equal(keyTroubleOf(401, null), 'refused');
});

test('403 counts only with a key error code: a model or region the key may not use is not a refused key', () => {
  assert.equal(keyTroubleOf(403, { type: 'error', error: { type: 'permission_error', message: 'not allowed for this model' } }), null);
  assert.equal(keyTroubleOf(403, { error: { code: 'unsupported_country_region_territory' } }), null);
  assert.equal(keyTroubleOf(403, {}), null);
  assert.equal(keyTroubleOf(403, { error: { code: 'invalid_api_key' } }), 'refused');
  assert.equal(keyTroubleOf(403, { __type: 'com.amazon.coral.service#UnrecognizedClientException', message: 'x' }), 'refused');
  assert.equal(keyTroubleOf(403, { __type: 'ExpiredTokenException' }), 'refused');
});

// Change (b): out of credit or quota is treated the same way.
test('out of credit or quota: OpenAI 429 with its billing codes, Anthropic 402 billing_error, any 402', () => {
  assert.equal(keyTroubleOf(429, { error: { type: 'insufficient_quota', code: 'insufficient_quota' } }), 'no_credit');
  assert.equal(keyTroubleOf(429, { error: { type: 'insufficient_quota', code: 'credit_balance_exhausted' } }), 'no_credit');
  assert.equal(keyTroubleOf(429, { error: { code: 'organization_usage_limit_exceeded' } }), 'no_credit');
  assert.equal(keyTroubleOf(402, { type: 'error', error: { type: 'billing_error' } }), 'no_credit');
  assert.equal(keyTroubleOf(402, {}), 'no_credit');
});

test('a rate limit, a server error, a bad request or a success is not key trouble', () => {
  assert.equal(keyTroubleOf(429, { error: { code: 'rate_limit_exceeded' } }), null);
  assert.equal(keyTroubleOf(429, { type: 'error', error: { type: 'rate_limit_error' } }), null);
  assert.equal(keyTroubleOf(500, { error: { type: 'api_error' } }), null);
  assert.equal(keyTroubleOf(400, { error: { code: 'model_not_found' } }), null);
  assert.equal(keyTroubleOf(200, { error: { code: 'insufficient_quota' } }), null);
});

test('never decided from the wording: words alone, with no status or code, are not key trouble', () => {
  assert.equal(keyTroubleOf(400, { error: { message: 'Your API key has expired.' } }), null);
  assert.equal(keyTroubleOf(500, { error: { message: 'You exceeded your current quota' } }), null);
});

test('error codes are read from where each provider puts them', () => {
  assert.deepEqual(errorCodesOf({ error: { code: 'a', type: 'b' } }), ['a', 'b']);
  assert.deepEqual(errorCodesOf({ type: 'error', error: { type: 'authentication_error' } }), ['authentication_error']);
  assert.deepEqual(errorCodesOf({ __type: 'x#Y' }), ['Y']);
  assert.deepEqual(errorCodesOf('nonsense'), []);
});

test('the words: plain on the platform key; the workspace\'s own key points to Settings, by role', () => {
  assert.equal(keyTroubleWords('refused', 'platform', true), PLATFORM_UNAVAILABLE);
  assert.equal(keyTroubleWords('no_credit', 'platform', false), PLATFORM_UNAVAILABLE);
  assert.match(PLATFORM_UNAVAILABLE, /^AI is unavailable for now\. There is nothing you need to do/);
  assert.equal(keyTroubleWords('refused', 'workspace', true), 'Your organization\'s AI key was refused by the provider. An admin can check it in Settings → AI.');
  assert.equal(keyTroubleWords('refused', 'workspace', false), 'Your organization\'s AI key was refused by the provider. Ask an admin to check it in Settings → AI.');
  assert.match(keyTroubleWords('no_credit', 'workspace', true), /out of credit with the provider\. An admin can check it/);
});

// Change (c): "at most once a day" is read from ai_usage, no new table.
test('the owner is emailed only when no platform-key trouble was logged in the last day', () => {
  assert.equal(shouldAlertOwner(0), true);
  assert.equal(shouldAlertOwner(1), false);
  assert.deepEqual([...Object.values(KEY_CODE)].sort(), ['KEY_NO_CREDIT', 'KEY_REFUSED']);
});

test('the owner\'s email names the status and what to do, and nothing of the key or the provider\'s text', () => {
  const m = ownerAlert({ trouble: 'refused', at: new Date('2026-12-06T03:00:00Z'), fn: 'journey-ai', provider: 'openai', status: 401 });
  assert.equal(m.subject, 'Avala OS: the platform AI key was refused');
  assert.match(m.text, /2026-12-06T03:00:00\.000Z/);
  assert.match(m.text, /HTTP status: 401/);
  assert.match(m.text, /Renew or replace the key/);
  const c = ownerAlert({ trouble: 'no_credit', at: new Date('2026-12-06T03:00:00Z'), fn: 'journey-extract', provider: 'openai', status: 429 });
  assert.match(c.subject, /credit or quota/);
  assert.match(c.text, /Add credit or raise the limit/);
});

test('the platform owner\'s line shows while the last trouble is later than the last success', () => {
  assert.equal(troubleStillOpen(null, '2026-12-06T03:00:00Z'), false);
  assert.equal(troubleStillOpen('2026-12-06T03:00:00Z', null), true);
  assert.equal(troubleStillOpen('2026-12-06T03:00:00Z', '2026-12-06T02:00:00Z'), true);
  assert.equal(troubleStillOpen('2026-12-06T03:00:00Z', '2026-12-06T04:00:00Z'), false);
});

test('the platform owner\'s line in Settings → AI', () => {
  assert.equal(platformTroubleLine('refused', '6 Dec 2026, 08:30'), 'The platform AI key was last refused at 6 Dec 2026, 08:30. People see "AI is unavailable for now" until a call on it works again.');
  assert.match(platformTroubleLine('no_credit', 'x'), /refused for credit or quota at x\./);
});
