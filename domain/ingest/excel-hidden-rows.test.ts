// Excel: rows and columns hidden in Excel are not read as if shown (overnight plan 3 of 13 December 2026, task 2; rule
// 24, a fault live today). A hidden sheet was named and not read, but a hidden row or column was read as if shown: an
// old step kept in a hidden row read as a step of the process, with nothing to say it was hidden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { READER_WORDS } from './parsers/words.ts';
import { workbook } from './fixtures/excel/build.ts';

test('hidden rows and columns are named, not read; what is shown is read as before', async () => {
  const bytes = workbook([{
    name: 'Steps',
    rows: [['Step', 'Old owner', 'Owner'], ['Made-up old step', 'Nobody', 'Nobody'], ['Post invoice', 'AP Team Lead', 'AP Clerk'], ['File invoice', 'AP Team Lead', 'AP Clerk']],
    hiddenRows: [2], hiddenCols: ['B'],
  }]);
  const r = await parseFile({ name: 'made-up-steps.xlsx', bytes, sourceId: 'sheet-1' });
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') return;
  assert.deepEqual(r.segments.map(s => [s.locator.cell, s.text]), [
    // Column B is left out, not kept as a blank: the passage reads as Excel shows the row.
    ['Steps!A1:C1', 'Step | Owner'],
    ['Steps!A3:C3', 'Post invoice | AP Clerk'],
    ['Steps!A4:C4', 'File invoice | AP Clerk'],
  ]);
  assert.deepEqual(r.warnings, [READER_WORDS.hiddenRowsCols('Steps', [2], ['B'])]);
  assert.equal(READER_WORDS.hiddenRowsCols('Steps', [2], ['B']), 'Sheet "Steps": row 2 and column B are hidden in Excel, so they were not read.');
  assert.equal(READER_WORDS.hiddenRowsCols('Steps', [2, 5, 9], []), 'Sheet "Steps": rows 2, 5 and 9 are hidden in Excel, so they were not read.');
});

test('an empty hidden row, or a hidden column with nothing in it, is not named', async () => {
  const bytes = workbook([{ name: 'Steps', rows: [['Step', 'Owner'], [], ['Post invoice', 'AP Clerk']], hiddenRows: [2], hiddenCols: ['D'] }]);
  const r = await parseFile({ name: 'made-up.xlsx', bytes, sourceId: 'sheet-1' });
  assert.equal(r.status === 'ok' && r.warnings.length, 0);
});
