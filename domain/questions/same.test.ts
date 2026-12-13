// The one rule for two wordings of one question (domain/questions/same.ts), and the two faults fixed on the night of
// 10 to 11 December 2026: a single digit was never compared, and a word put in place of another passed the bar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sameQuestion } from './same.ts';
import { sameQuestion as fromTriage } from './triage.ts';

test('the same question in other words is one question', () => {
  for (const [a, b] of [
    ['Is the S/4 attachment API active in this landscape?', 'Is the S/4 attachment API active in this landscape yet?'],
    ['How many invoices arrive each month?', 'Each month, how many invoices arrive?'],
    ['Which team approves non-PO invoices above the limit each month?', 'Which team approves non-PO invoice above the limit each month?'],
  ]) assert.equal(sameQuestion(a!, b!), true, `${a} / ${b}`);
  // Below the bar of shared words, as before: a plural alone in a short question still makes two.
  assert.equal(sameQuestion('Who approves the invoice above the limit?', 'Who approves invoices above the limit?'), false);
});

test('a number, a negation or one word in place of another makes two questions', () => {
  for (const [a, b] of [
    ['Is the tolerance 2%?', 'Is the tolerance 5%?'],                                       // fault 1: one digit
    ['Is the tolerance 2% for every vendor?', 'Is the tolerance 2.5% for every vendor?'],
    ['How many invoices arrive each month?', 'How many invoices are rejected each month?'], // fault 2: a word put in place
    ['Who approves invoices above the limit?', 'Who checks invoices above the limit?'],
    ['What is the monthly volume of PO invoices?', 'What is the monthly volume of non-PO invoices?'],
    ['Is approval needed above 50,000?', 'Is approval needed above 75,000?'],
  ]) assert.equal(sameQuestion(a!, b!), false, `${a} / ${b}`);
});

test('triage reads the same rule', () => {
  assert.equal(fromTriage, sameQuestion);
});
