// Excel sweep: a very long sheet. The first 5,000 rows with values are read; the rest are counted and named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { MAX_ROWS_PER_SHEET } from '../parsers/xlsx.ts';
import { READER_WORDS } from '../parsers/words.ts';
import { readBook } from './read.ts';

test('past 5,000 rows, the rest are counted and named', async () => {
  const total = MAX_ROWS_PER_SHEET + 3;
  const { passages, lines } = await readBook(workbook([{ name: 'Log', rows: Array.from({ length: total }, (_, i) => [`Made-up row ${i + 1}`, i]) }]));
  assert.equal(passages.length, MAX_ROWS_PER_SHEET);
  assert.deepEqual(passages.at(-1), [`Log!A${MAX_ROWS_PER_SHEET}:B${MAX_ROWS_PER_SHEET}`, `Made-up row ${MAX_ROWS_PER_SHEET} | ${MAX_ROWS_PER_SHEET - 1}`]);
  assert.deepEqual(lines, [READER_WORDS.tooManyRows('Log', total, MAX_ROWS_PER_SHEET)]);
});
