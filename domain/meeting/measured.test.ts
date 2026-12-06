import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALLS_MEASURED_ON, notMeasuredFor } from './measured.ts';
import { CALL_WORDS } from './words.ts';

// Readiness plan 6.2 (owner, 6 December 2026): calls are measured on OpenAI only; any other provider is named.
test('notMeasuredFor: the platform key and OpenAI say nothing; every other provider is named; unknown waits', () => {
  assert.deepEqual(CALLS_MEASURED_ON, ['openai']);
  assert.equal(notMeasuredFor(null), null, 'the platform key');
  assert.equal(notMeasuredFor(undefined), null, 'not read yet');
  assert.equal(notMeasuredFor('openai'), null);
  assert.equal(notMeasuredFor('azure_openai'), 'Azure OpenAI');
  assert.equal(notMeasuredFor('mistral'), 'Mistral AI');
  assert.equal(CALL_WORDS.notMeasured('Azure OpenAI'), 'Calls have not been measured with Azure OpenAI yet, so the panel may suggest questions less well. Your notes are kept and read as usual.');
});
