// Excel: a cell where Excel shows an error (#DIV/0!, #N/A, #REF! and the others) is named under the source and not read
// as a value (the owner's word, 17 December 2026). Before, a row read "Made-up credit | 0 | #DIV/0! | #N/A" with
// nothing said, so the error could be quoted as if the sheet said it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { READER_WORDS } from './parsers/words.ts';
import { workbook, type Sheet } from './fixtures/excel/build.ts';

const read = (sheets: Sheet[]) => parseFile({ name: 'made-up-calc.xlsx', bytes: workbook(sheets), sourceId: 'sheet-1' });
const ok = async (sheets: Sheet[]) => {
  const r = await read(sheets);
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') throw new Error('not read');
  return { passages: r.segments.map(s => [s.locator.cell, s.text]), lines: r.warnings };
};
const ERRORS = ['#DIV/0!', '#N/A', '#NAME?', '#NULL!', '#NUM!', '#REF!', '#VALUE!', '#SPILL!', '#CALC!', '#GETTING_DATA'];

test('an error cell is named with its place and not read; every value stays under its column', async () => {
  const { passages, lines } = await ok([{ name: 'Calc', rows: [
    ['Item', 'Amount', 'Rate', 'Total'],
    ['Made-up invoice', 1000, { f: '1/B9', error: '#DIV/0!' }, { f: 'B2*2', v: 2000 }],
    ['Made-up credit', 0, { f: '1/B3', error: '#DIV/0!' }, { f: 'VLOOKUP(A3,Rates,2,0)', error: '#N/A' }],
  ] }]);
  assert.deepEqual(passages, [
    ['Calc!A1:D1', 'Item | Amount | Rate | Total'],
    ['Calc!A2:D2', 'Made-up invoice | 1000 | | 2000'],
    ['Calc!A3:B3', 'Made-up credit | 0'],
  ]);
  assert.deepEqual(lines, ['Sheet "Calc": 3 cells show an error in Excel (C2, C3, D3), so they were not read. Correct them in Excel and upload the file again if they matter.']);
});

test('every error Excel has, by the cell’s own type: none is read, and the same words a person typed are', async () => {
  const { passages, lines } = await ok([{ name: 'All', rows: ERRORS.map((error, i) => [`Made-up line ${i + 1}`, { f: 'A1', error }]) }]);
  assert.deepEqual(passages, ERRORS.map((_, i) => [`All!A${i + 1}`, `Made-up line ${i + 1}`]));
  assert.deepEqual(lines, [READER_WORDS.errorCells('All', ERRORS.map((_, i) => `B${i + 1}`))]);
  assert.match(lines[0]!, /10 cells show an error in Excel \(B1, B2, B3, B4, B5, …\)/);

  const typed = await ok([{ name: 'Typed', rows: [['Approver', 'N/A'], ['Made-up code', '#N/A'], ['Result', { f: 'IF(1,"#REF!","")', v: '#REF!' }]] }]);
  assert.deepEqual(typed.passages.map(p => p[1]), ['Approver | N/A', 'Made-up code | #N/A', 'Result | #REF!']);
  assert.deepEqual(typed.lines, []);
});

test('each sheet names its own; one in a hidden row or column is left to that line; a row of errors alone gives no passage', async () => {
  const bad = { f: 'A1', error: '#REF!' };
  const { passages, lines } = await ok([
    { name: 'One', rows: [['Made-up step', 'Made-up owner', bad], [bad, bad], ['Hidden', bad]], hiddenRows: [3], hiddenCols: ['C'] },
    { name: 'Two', rows: [['Made-up rule', bad]] },
  ]);
  assert.deepEqual(passages, [['One!A1:B1', 'Made-up step | Made-up owner'], ['Two!A1', 'Made-up rule']]);
  assert.deepEqual(lines, [READER_WORDS.hiddenRowsCols('One', [3], ['C']), READER_WORDS.errorCells('One', ['A2', 'B2']), READER_WORDS.errorCells('Two', ['B1'])]);
  assert.match(lines[2]!, /: 1 cell shows an error in Excel \(B1\), so it was not read\. Correct it in Excel and upload the file again if it matters\.$/);
});

test('a workbook of errors alone is not kept, and the note says why', async () => {
  const r = await read([{ name: 'Calc', rows: [[{ f: '1/0', error: '#DIV/0!' }]] }]);
  assert.equal(r.status, 'empty');
  assert.equal(r.status === 'empty' && r.message, `No cell values were found. ${READER_WORDS.errorCells('Calc', ['A1'])}`);
});
