// Excel sweep: a list of steps with owners, as a team keeps one: numbered steps, an owner, an application, a time,
// and a step with no owner yet. Each step is one passage; the step with no owner keeps its blank in place (#524).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { readBook } from './read.ts';

test('a list of steps with owners: one passage a step, a missing owner left blank in its place', async () => {
  const { passages, lines } = await readBook(workbook([{ name: 'Steps', rows: [
    ['#', 'Step', 'Owner', 'Application', 'Minutes'],
    [1, 'Log invoice', 'AP Clerk', 'Made-up mailbox', 3],
    [2, 'Three-way match', null, 'Made-up ERP', 5],
    [3, 'Post invoice', 'AP Clerk', 'Made-up ERP', 4],
  ] }]));
  assert.deepEqual(passages, [
    ['Steps!A1:E1', '# | Step | Owner | Application | Minutes'],
    ['Steps!A2:E2', '1 | Log invoice | AP Clerk | Made-up mailbox | 3'],
    ['Steps!A3:E3', '2 | Three-way match | | Made-up ERP | 5'],
    ['Steps!A4:E4', '3 | Post invoice | AP Clerk | Made-up ERP | 4'],
  ]);
  assert.deepEqual(lines, []);
});
