// A figure answered in a call (overnight plan, round 2, item 9): its unit and period read from the note's words by
// rule, shown with the number, and asked in the review when the words name none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figureFromNote, figureNeeds, figureText, isFigure, unitFrom } from './figures.ts';

test('the unit from the note\'s words: one named, else none', () => {
  assert.equal(unitFrom('about 40 minutes each'), 'minutes');
  assert.equal(unitFrom('2 hrs a case'), 'hours');
  assert.equal(unitFrom('40 mins'), 'minutes');
  assert.equal(unitFrom('about 40'), null);
  assert.equal(unitFrom('an hour, sometimes 40 minutes'), null, 'both named: ask');
});

test('what a figure needs said with it, and only for the figure inputs', () => {
  assert.equal(isFigure('input:volume'), true);
  assert.equal(isFigure('input:change'), false);
  assert.equal(figureNeeds('input:volume', 'about 500 invoices'), 'period');
  assert.equal(figureNeeds('input:volume', 'about 500 invoices a month'), null);
  assert.equal(figureNeeds('input:time', 'about 40'), 'unit');
  assert.equal(figureNeeds('input:time', 'about 40 minutes'), null);
  assert.equal(figureNeeds('item:q-1', 'anything'), null);
});

test('a figure in words, with what it counts, and what is not said yet', () => {
  assert.equal(figureText('input:volume', '500', { period: 'month' }), '500 cases a month');
  assert.equal(figureText('input:volume', '1', { period: 'day' }), '1 case a day');
  assert.equal(figureText('input:volume', '500'), '500 cases, the period not said');
  assert.equal(figureText('input:time', '40', { unit: 'minutes' }), '40 minutes');
  assert.equal(figureText('input:time', '1', { unit: 'hours' }), '1 hour');
  assert.equal(figureText('input:time', '40'), '40, minutes or hours not said');
  assert.equal(figureText('input:time', 'forty'), 'forty', 'not a number: as given');
  assert.equal(figureText('item:q-1', 'The AP Clerk'), 'The AP Clerk');
  assert.equal(figureFromNote('input:volume', '500', 'About 500 a week.'), '500 cases a week');
});
