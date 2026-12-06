import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SENT_LINE } from './sentLine.ts';

test('the line under a box the AI reads: who reads it, that names are sent, what to leave out', () => {
  assert.match(SENT_LINE, /^What you type is read by the workspace's AI provider, names included\./);
  assert.match(SENT_LINE, /Leave out account numbers, bank details and personal data the process does not need\.$/);
  assert.doesNotMatch(SENT_LINE, /masked|hidden|held back|removed/i, 'nothing is held back yet, so it says nothing is');
});
