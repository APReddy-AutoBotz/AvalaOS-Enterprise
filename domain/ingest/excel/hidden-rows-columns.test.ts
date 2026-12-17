// Excel sweep: hidden rows and columns (#525). Left out and named, as Excel's view leaves them out; a hidden column is
// left out of a row, not kept as a blank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { READER_WORDS } from '../parsers/words.ts';
import { readBook } from './read.ts';

test('hidden rows and columns are named, not read', async () => {
  const { passages, lines } = await readBook(workbook([{
    name: 'Steps',
    rows: [['Step', 'Helper', 'Owner'], ['Made-up old step', 'x', 'Nobody'], ['Post invoice', 'x', 'AP Clerk'], ['Made-up retired step', 'x', 'Nobody'], ['File invoice', 'x', 'AP Clerk']],
    hiddenRows: [2, 4], hiddenCols: ['B'],
  }]));
  assert.deepEqual(passages, [['Steps!A1:C1', 'Step | Owner'], ['Steps!A3:C3', 'Post invoice | AP Clerk'], ['Steps!A5:C5', 'File invoice | AP Clerk']]);
  assert.deepEqual(lines, [READER_WORDS.hiddenRowsCols('Steps', [2, 4], ['B'])]);
  assert.equal(lines[0], 'Sheet "Steps": rows 2 and 4 and column B are hidden in Excel, so they were not read.');
});
