// Excel: a percentage is read as Excel shows it (overnight plan 3 of 13 December 2026, task 2; rule 24, a fault live
// today). Before, a cell formatted as a percentage was read as the fraction it stores: a price tolerance of 2% read
// "0.02", a tax rate of 18.00% read "0.18".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { workbook } from './fixtures/excel/build.ts';

test('a percentage reads as Excel shows it, with the decimals its format shows', async () => {
  const bytes = workbook([{ name: 'Rules', rows: [
    ['Rule', 'Tolerance'],
    ['Price', { percent: 0.02 }],
    ['Tax', { percent: 0.18, as: '0.00%' }],
    ['Rate', { percent: 0.125, as: '0.0%' }],
    // A plain number stays as stored.
    ['Count', 0.5],
  ] }]);
  const r = await parseFile({ name: 'made-up-rules.xlsx', bytes, sourceId: 'sheet-1' });
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') return;
  assert.deepEqual(r.segments.map(s => s.text), ['Rule | Tolerance', 'Price | 2%', 'Tax | 18.00%', 'Rate | 12.5%', 'Count | 0.5']);
});
