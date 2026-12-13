// Excel: an empty cell between two values keeps its place (overnight plan 3 of 13 December 2026, task 2; rule 24, a fault
// live today). Before, a RACI row with a blank cell read with its values moved left: "Post invoice | R | A", where the
// sheet says the Controller, not the AP Lead, is accountable; and two different rows read the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { workbook } from './fixtures/excel/build.ts';

test('a blank cell between two values keeps its place, so each value stays under its column', async () => {
  const bytes = workbook([{ name: 'RACI', rows: [
    ['Step', 'AP Clerk', 'AP Lead', 'Controller'],
    ['Post invoice', 'R', null, 'A'],
    ['Approve payment', null, 'R', 'A'],
    ['File the invoice', 'R'],
  ] }]);
  const r = await parseFile({ name: 'made-up-raci.xlsx', bytes, sourceId: 'sheet-1' });
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') return;
  assert.deepEqual(r.segments.map(s => [s.locator.cell, s.text]), [
    ['RACI!A1:D1', 'Step | AP Clerk | AP Lead | Controller'],
    ['RACI!A2:D2', 'Post invoice | R | | A'],
    ['RACI!A3:D3', 'Approve payment | | R | A'],
    // Blanks after the last value are not written: the passage's place says where it ends.
    ['RACI!A4:B4', 'File the invoice | R'],
  ]);
});
