// Excel sweep: many sheets. Read in the workbook's own order, each passage labelled with its sheet's name as Excel
// shows it (spaces, "&" and brackets kept) and its cells; an empty sheet gives nothing and is not named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { readBook } from './read.ts';

test('many sheets: in the workbook\'s order, each passage labelled "Sheet!cells"', async () => {
  const { passages, lines } = await readBook(workbook([
    { name: 'Q1 & Q2 (draft)', rows: [['Step', 'Owner'], ['Post invoice', 'AP Clerk']] },
    { name: 'Empty', rows: [] },
    { name: 'Approvals', rows: [['Level', 'Limit'], ['AP Team Lead', 50000], ['Finance Controller', 500000]] },
    { name: 'Notes', rows: [[null, null, 'Made-up note in C1']] },
  ]));
  assert.deepEqual(passages, [
    ['Q1 & Q2 (draft)!A1:B1', 'Step | Owner'],
    ['Q1 & Q2 (draft)!A2:B2', 'Post invoice | AP Clerk'],
    ['Approvals!A1:B1', 'Level | Limit'],
    ['Approvals!A2:B2', 'AP Team Lead | 50000'],
    ['Approvals!A3:B3', 'Finance Controller | 500000'],
    // A row that starts in column C is labelled from C: the label says where it is.
    ['Notes!C1', 'Made-up note in C1'],
  ]);
  assert.deepEqual(lines, []);
});
