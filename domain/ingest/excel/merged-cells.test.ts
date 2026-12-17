// Excel sweep: merged cells. A merged cell's value is read once, in the first row and column it covers; the other
// cells it covers keep their places as blanks (#524), so the values after it stay under their columns. The merged
// ranges are named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { READER_WORDS } from '../parsers/words.ts';
import { readBook } from './read.ts';

test('a header merged over two columns, and a cell merged down two rows', async () => {
  const { passages, lines } = await readBook(workbook([{
    name: 'Approvals',
    rows: [['Step', 'Approvers', null, 'Notes'], [null, 'AP Team Lead', 'Finance Controller', null], ['Approve non-PO invoice', 'R', 'A', 'Within two working days']],
    merges: ['B1:C1', 'A1:A2', 'D1:D2'],
  }]));
  assert.deepEqual(passages, [
    ['Approvals!A1:D1', 'Step | Approvers | | Notes'],
    ['Approvals!B2:C2', 'AP Team Lead | Finance Controller'],
    ['Approvals!A3:D3', 'Approve non-PO invoice | R | A | Within two working days'],
  ]);
  assert.deepEqual(lines, [READER_WORDS.merged('Approvals', ['B1:C1', 'A1:A2', 'D1:D2'])]);
});
