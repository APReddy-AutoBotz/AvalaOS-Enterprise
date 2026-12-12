// Ask Avala's rules that no test named until night 2, item 7: the words that say a matter is still open (so a
// passage saying so never answers a question), the History line for a suggestion confirmed, the empty shared look,
// and the limits a question and its passages keep to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saysNotSettled, suggestedSummary } from './suggest.ts';
import { DISMISSED_KEPT, emptyShared } from './sharedLook.ts';
import { ASK_LIMITS, AskError, relevantPassages, validateQuestion, type Passage } from './ask.ts';

test('a passage that says the matter is still open, in each form the owner\'s documents used', () => {
  for (const open of [
    'The access request needs to be reviewed by IT.',
    'This will be assessed once these details are established.',
    'The tolerance needs further analysis.',
    'The owner is still unclear.',
    'Approvals remain open.',
    'No walkthrough was given of the exception path.',
    'The figure is not yet confirmed.',
    'The rule is yet to be agreed.',
  ]) assert.ok(saysNotSettled(open), open);
  for (const settled of [
    'Buyers must respond within two working days.',
    'The AP Clerk does the three-way match.',
    'The review confirmed the rule.',
    'Notes on the meeting are known to everyone.',
  ]) assert.ok(!saysNotSettled(settled), settled);
});

test('History\'s line for a suggestion a person confirms names the source and the question', () => {
  assert.equal(suggestedSummary('Who does the three-way match?', 'SOP, 5.1'), 'Suggested by Ask Avala from SOP, 5.1; confirmed: Who does the three-way match?');
});

test('the shared look starts empty, a fresh copy each time', () => {
  const a = emptyShared(), b = emptyShared();
  assert.deepEqual(a, { look: null, dismissed: [] });
  a.dismissed.push('k');
  assert.deepEqual(b.dismissed, [], 'not one list shared between calls');
  assert.ok(DISMISSED_KEPT >= 100);
});

test('a question\'s limits: spaces tidied, an empty or over-long one refused in words; at most the set number of passages', () => {
  assert.equal(validateQuestion('  Who   approves\n  the invoice? '), 'Who approves the invoice?');
  assert.throws(() => validateQuestion('x'.repeat(ASK_LIMITS.question + 1)), (e: unknown) => e instanceof AskError && /under 500 characters/.test((e as Error).message));
  assert.throws(() => validateQuestion('   '), AskError);
  const ps: Passage[] = Array.from({ length: 40 }, (_, i) => ({ sourceKey: 's', sourceTitle: 'SOP', locator: { section: String(i) } as never, text: `Invoice approval rule ${i}` }));
  const got = relevantPassages('invoice approval', ps);
  assert.equal(got.length, ASK_LIMITS.passages);
  assert.deepEqual(got.map(p => p.text), ps.slice(0, ASK_LIMITS.passages).map(p => p.text), 'ties keep the source order');
  assert.deepEqual(relevantPassages('', ps), []);
});
