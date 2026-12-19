// The title of answers kept from notes: a name, never an email address, and the product's day.
// Fails if an address reaches the title, or the day is written another way ("11 Dec 2026").
import test from 'node:test';
import assert from 'node:assert/strict';
import { answersTitle } from './answersTitle.ts';

const AT = '2026-12-11T05:00:00.000Z';

test('the person is named by their name, with the day as the product writes it', () => {
  assert.equal(answersTitle('Asha Rao', AT, 'UTC'), 'Answers from Asha Rao, 11 December 2026');
  assert.equal(answersTitle('  Asha Rao  ', AT, 'UTC'), 'Answers from Asha Rao, 11 December 2026');
});

test('an email address is never written: the title then names no one', () => {
  for (const address of ['asha.rao@made-up.example', ' analyst@example.test ']) {
    const title = answersTitle(address, AT, 'UTC');
    assert.equal(title, 'Answers, 11 December 2026');
    assert.ok(!title.includes('@'), title);
  }
});

test('no name: the title names no one', () => {
  for (const none of ['', '   ', null, undefined]) assert.equal(answersTitle(none, AT, 'UTC'), 'Answers, 11 December 2026');
});

test('the day is the saver\'s own', () => {
  assert.equal(answersTitle('Asha Rao', '2026-12-10T20:00:00.000Z', 'Asia/Kolkata'), 'Answers from Asha Rao, 11 December 2026');
  assert.equal(answersTitle('Asha Rao', '2026-12-10T20:00:00.000Z', 'UTC'), 'Answers from Asha Rao, 10 December 2026');
});
