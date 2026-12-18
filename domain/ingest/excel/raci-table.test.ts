// Excel sweep: a RACI table. Each row is one passage with its letters under their roles' columns, blanks kept in their
// places (#524), so "who is accountable" reads as the sheet says it. The header row is a passage of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { readBook } from './read.ts';

test('a RACI table: every letter stays under its role', async () => {
  const { passages, lines } = await readBook(workbook([{ name: 'RACI', rows: [
    ['Step', 'AP Clerk', 'AP Team Lead', 'Buyer', 'Finance Controller'],
    ['Log invoice', 'R', 'A', null, null],
    ['Resolve price variance', 'C', null, 'R', 'A'],
    ['Approve non-PO invoice', null, 'R', null, 'A'],
    ['Post invoice', 'R', 'A', 'I', 'I'],
  ] }]));
  assert.deepEqual(passages, [
    ['RACI!A1:E1', 'Step | AP Clerk | AP Team Lead | Buyer | Finance Controller'],
    ['RACI!A2:C2', 'Log invoice | R | A'],
    ['RACI!A3:E3', 'Resolve price variance | C | | R | A'],
    ['RACI!A4:E4', 'Approve non-PO invoice | | R | | A'],
    ['RACI!A5:E5', 'Post invoice | R | A | I | I'],
  ]);
  assert.deepEqual(lines, []);
});
