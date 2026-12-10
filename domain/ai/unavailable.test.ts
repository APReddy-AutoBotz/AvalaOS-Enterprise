import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiFailureKind, aiFailureOf, canTryAgain, notAskedLine, TYPING_STILL_WORKS, voiceFailedLine } from './unavailable.ts';
import { keyTroubleWords, PLATFORM_UNAVAILABLE } from './refused.ts';
import { rateLimitedMessage } from './usage.ts';
import { WORKSPACE_KEY_MISSING } from './providers.ts';
import { plainFailure } from '../extract/failure.ts';

test('the kind of failure is read from the server\'s code, and the line says whose key it was', () => {
  assert.equal(aiFailureKind('KEY_NO_CREDIT', PLATFORM_UNAVAILABLE), 'platform');
  assert.equal(aiFailureKind('KEY_REFUSED', PLATFORM_UNAVAILABLE), 'platform');
  assert.equal(aiFailureKind('KEY_REFUSED', keyTroubleWords('refused', 'workspace', true)), 'key');
  assert.equal(aiFailureKind('KEY_NO_CREDIT', keyTroubleWords('no_credit', 'workspace', false)), 'key');
  assert.equal(aiFailureKind('WORKSPACE_KEY_MISSING', WORKSPACE_KEY_MISSING), 'key');
  assert.equal(aiFailureKind('NOT_CONFIGURED', 'No AI provider key is set.'), 'key');
  assert.equal(aiFailureKind('BUDGET_EXCEEDED', 'This workspace has used its AI allowance for the month.'), 'allowance');
  assert.equal(aiFailureKind('RATE_LIMITED', rateLimitedMessage('person', 30)), 'minute');
  assert.equal(aiFailureKind('PROVIDER_ERROR', 'The AI provider answered with an error. Try again in a few minutes.'), 'other');
  assert.equal(aiFailureKind(undefined, 'Something went wrong.'), 'other');
});

test('a reading\'s stored sentence carries no code: its words decide, for the platform\'s key and a workspace\'s', () => {
  const run = '0123456789abcdef0123456789abcdef';
  assert.equal(aiFailureKind(undefined, plainFailure({ key: 'passes' }, 'KEY_NO_CREDIT', run, 'platform openai HTTP 429')), 'platform');
  assert.equal(aiFailureKind(undefined, plainFailure({ key: 'passes' }, 'KEY_REFUSED', run, 'workspace openai HTTP 401')), 'key');
  assert.equal(aiFailureKind(undefined, plainFailure({ key: 'passes' }, 'KEY_NO_CREDIT', run, 'workspace anthropic HTTP 402')), 'key');
  assert.equal(aiFailureKind(undefined, plainFailure({ key: 'passes' }, 'TIMEOUT', run)), 'other');
  assert.equal(aiFailureKind(undefined, plainFailure({ key: 'merge' }, 'TRUNCATED', run)), 'other');
});

test('trying again is promised only where it can work: after the minute\'s wait, or for any other failure', () => {
  assert.deepEqual((['platform', 'key', 'allowance', 'minute', 'other'] as const).map(canTryAgain), [false, false, false, true, true]);
  assert.equal(aiFailureOf(Object.assign(new Error('This workspace has used its AI allowance for the month.'), { code: 'BUDGET_EXCEEDED' })), 'allowance');
  assert.equal(aiFailureOf(Object.assign(new Error(PLATFORM_UNAVAILABLE), { code: 'KEY_NO_CREDIT' })), 'platform');
  assert.equal(aiFailureOf(new Error('Network down')), 'other');
  assert.equal(aiFailureOf(null), 'other');
});

test('a spoken answer that could not be written down says typing still works where speaking cannot soon', () => {
  assert.equal(voiceFailedLine('BUDGET_EXCEEDED', 'This workspace has used its AI allowance for the month.'), `This workspace has used its AI allowance for the month. ${TYPING_STILL_WORKS}`);
  const refused = keyTroubleWords('refused', 'workspace', false);
  assert.equal(voiceFailedLine('KEY_REFUSED', refused), `${refused} ${TYPING_STILL_WORKS}`);
  // The platform's line already says one can carry on without AI; the minute's line says to wait and try again.
  assert.equal(voiceFailedLine('KEY_NO_CREDIT', PLATFORM_UNAVAILABLE), PLATFORM_UNAVAILABLE);
  assert.equal(voiceFailedLine('RATE_LIMITED', rateLimitedMessage('person', 12)), rateLimitedMessage('person', 12));
  assert.equal(notAskedLine(PLATFORM_UNAVAILABLE), `Not asked: ${PLATFORM_UNAVAILABLE}`);
});
