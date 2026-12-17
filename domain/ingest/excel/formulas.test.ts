// Excel sweep: formulas. A formula is read by the result Excel saved with it (a number, text, or TRUE/FALSE), never
// worked out here; one with no saved result is named, not read. The sweep's finding was that an error Excel shows (#DIV/0!, #N/A)
// read like a value; since the owner's word of 17 December 2026 it has its own fix and test
// (domain/ingest/excel-error-cells.test.ts), so no error is in this workbook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { READER_WORDS } from '../parsers/words.ts';
import { readBook } from './read.ts';

test('formulas: their saved results; one with none named', async () => {
  const { passages, lines } = await readBook(workbook([{ name: 'Calc', rows: [
    ['Item', 'Amount', 'Tax', 'Total', 'Check'],
    ['Made-up invoice', 1000, { f: 'B2*0.18', v: 180 }, { f: 'B2+C2', v: 1180 }, { f: 'IF(D2>1000,"Review","OK")', v: 'Review' }],
    ['Made-up credit', 0, { f: 'B3*0.18', v: 0 }, { f: 'B3+C3', v: 0 }, { f: 'SUM(Z1:Z9)' }],
  ] }]));
  assert.deepEqual(passages, [
    ['Calc!A1:E1', 'Item | Amount | Tax | Total | Check'],
    ['Calc!A2:E2', 'Made-up invoice | 1000 | 180 | 1180 | Review'],
    ['Calc!A3:D3', 'Made-up credit | 0 | 0 | 0'],
  ]);
  assert.deepEqual(lines, [READER_WORDS.noSavedResult('Calc', ['E3'])]);
});
