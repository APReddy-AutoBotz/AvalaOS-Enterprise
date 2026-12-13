// Excel sweep: formulas. A formula is read by the result Excel saved with it (a number, text, or TRUE/FALSE), never
// worked out here; one with no saved result is named, not read. An error Excel shows (#DIV/0!, #N/A) is read as Excel
// shows it: the sweep's finding is that it reads like a value (see the report).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { READER_WORDS } from '../parsers/words.ts';
import { readBook } from './read.ts';

test('formulas: their saved results; one with none named; errors as Excel shows them', async () => {
  const { passages, lines } = await readBook(workbook([{ name: 'Calc', rows: [
    ['Item', 'Amount', 'Tax', 'Total', 'Check'],
    ['Made-up invoice', 1000, { f: 'B2*0.18', v: 180 }, { f: 'B2+C2', v: 1180 }, { f: 'IF(D2>1000,"Review","OK")', v: 'Review' }],
    ['Made-up credit', 0, { f: '1/B3', error: '#DIV/0!' }, { f: 'VLOOKUP(A3,Rates,2,0)', error: '#N/A' }, { f: 'SUM(Z1:Z9)' }],
  ] }]));
  assert.deepEqual(passages, [
    ['Calc!A1:E1', 'Item | Amount | Tax | Total | Check'],
    ['Calc!A2:E2', 'Made-up invoice | 1000 | 180 | 1180 | Review'],
    ['Calc!A3:D3', 'Made-up credit | 0 | #DIV/0! | #N/A'],
  ]);
  assert.deepEqual(lines, [READER_WORDS.noSavedResult('Calc', ['E3'])]);
});
