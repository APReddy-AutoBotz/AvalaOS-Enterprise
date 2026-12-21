// A blank running cost is not a running cost of nothing (homepage review, item A1, 20 December 2026). It counts as
// nothing in the sums, so the payback made without it is provisional and names what is missing; a 0 entered makes it
// firm; and where the costs entered leave no savings, a list says "No payback", not "No costs".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paybackOf, paybackShown, RUNNING_MISSING, PROVISIONAL_LINE } from './payback.ts';
import type { Priority } from './priority.ts';

/** 1,200 hours a year, a calculated range, at 10 an hour: 12,000 a year. */
const hours = { computable: true, value: { exact: true, hours: [1200, 1200] } } as unknown as Priority['value'];
const bound = { computable: true, value: { exact: false, hours: [0, 1200] } } as unknown as Priority['value'];
const rate = { amount: 10, currency: 'XYZ' };
const costs = (build: number | null, running: number | null) => ({ build, running, enteredBy: 'x' });

test('a blank running cost: the payback is provisional and names the running cost as missing', () => {
  const p = paybackOf(hours, rate, costs(6000, null)).value!;
  assert.equal(p.provisional, true);
  assert.deepEqual(p.missing, [RUNNING_MISSING]);
  assert.deepEqual(p.months, { best: 6, worst: 6 });
  assert.deepEqual(paybackShown(paybackOf(hours, rate, costs(6000, null))), { best: 6, worst: 6, provisional: true });
  assert.match(PROVISIONAL_LINE, /^Provisional: no running cost is entered, so it counts as zero\./);
  assert.match(PROVISIONAL_LINE, /or 0 if there is none/);
});

test('a running cost of 0 entered is firm', () => {
  const p = paybackOf(hours, rate, costs(6000, 0)).value!;
  assert.equal(p.provisional, false);
  assert.deepEqual(p.missing, []);
  assert.deepEqual(paybackShown(paybackOf(hours, rate, costs(6000, 0))), { best: 6, worst: 6, provisional: false });
});

test('a running cost entered: firm, and the months use it', () => {
  assert.deepEqual(paybackShown(paybackOf(hours, rate, costs(6000, 3000))), { best: 8, worst: 8, provisional: false });
});

test('no costs at all: both are missing, the months are not known, and a list shows nothing', () => {
  const pb = paybackOf(hours, rate, null);
  assert.deepEqual(pb.value!.missing, ['the build cost', RUNNING_MISSING]);
  assert.equal(pb.value!.provisional, true);
  assert.equal(paybackShown(pb), null);
  assert.equal(paybackShown(paybackOf(hours, rate, costs(null, 0))), null);
  assert.equal(paybackShown(paybackOf(hours, null, costs(6000, 0))), null);
});

test('known costs above the benefit: "never", not "no costs"', () => {
  assert.equal(paybackShown(paybackOf(hours, rate, costs(6000, 12000))), 'never');
  assert.equal(paybackShown(paybackOf(hours, rate, costs(6000, 20000))), 'never');
  // Covered at the high end of an upper bound only: months at best, never at worst; still a payback to show.
  assert.deepEqual(paybackShown(paybackOf(bound, rate, costs(6000, 3000))), { best: 8, worst: null, provisional: false });
});
