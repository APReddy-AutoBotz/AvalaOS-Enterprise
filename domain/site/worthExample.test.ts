import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORTH_EXAMPLE, worthExample } from './worthExample.ts';

test('the homepage example: its results are what the product\'s payback rule gives for its figures', () => {
  const e = worthExample();
  // 2,000 hours at $40 is $80,000 a year; less $10,000 running, $70,000 a year; $60,000 is earned back in 10.3 months;
  // three years of $70,000 less the $60,000 build is $150,000.
  assert.equal(e.months, 10.3);
  assert.equal(e.payback, 'About 10 months');
  assert.equal(e.value, '$150,000');
  assert.equal(e.years, 3);
  assert.deepEqual(e.inputs, [
    ['Hours a year automation could take', '2,000'],
    ['Labor rate', '$40 an hour'],
    ['Build cost', '$60,000 once'],
    ['Running cost', '$10,000 a year'],
  ]);
});

test('the example follows its figures: a change to one changes the results', () => {
  const e = worthExample({ ...WORTH_EXAMPLE, running: 40_000 });
  assert.equal(e.payback, 'About 18 months');
  assert.equal(e.value, '$60,000');
});
