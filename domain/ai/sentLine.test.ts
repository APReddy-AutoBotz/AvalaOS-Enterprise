import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SENT_LINE } from './sentLine.ts';
import { HELD_LABEL } from './holdBack.ts';

test('the line under a box the AI reads: who reads it, that names and email addresses are sent, what is held back, what to leave out', () => {
  assert.match(SENT_LINE, /^What you type is read by the workspace's AI provider\./);
  assert.match(SENT_LINE, /Names and email addresses are sent as typed;/);
  // "where recognised": the rule knows numbers by their form, as the privacy page says (owner, 6 December 2026).
  assert.match(SENT_LINE, /card, bank account, identity and phone numbers, keys and passwords are held back where recognised\./);
  assert.match(SENT_LINE, /Leave out personal data the process does not need\.$/);
  // Every kind the rule holds back is named on the line (bank codes go with bank account numbers, secrets as keys and passwords).
  for (const words of ['card', 'bank account', 'identity', 'phone']) assert.ok(Object.values(HELD_LABEL).some(l => l.one.startsWith(words)) && SENT_LINE.includes(words), words);
});
