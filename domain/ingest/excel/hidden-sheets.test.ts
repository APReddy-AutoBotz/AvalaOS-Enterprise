// Excel sweep: hidden sheets. A sheet hidden, or "very hidden" (hidden from Excel's own Unhide list), is named and not
// read; what is shown is read as usual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { READER_WORDS } from '../parsers/words.ts';
import { readBook } from './read.ts';

test('hidden and very hidden sheets are named, not read', async () => {
  const { passages, lines } = await readBook(workbook([
    { name: 'Tracker', rows: [['Invoice', 'Status'], ['MU-1', 'Posted']] },
    { name: 'Old rates', state: 'hidden', rows: [['Made-up rate', 0.4]] },
    { name: 'Lists', state: 'veryHidden', rows: [['Made-up list item']] },
  ]));
  assert.deepEqual(passages, [['Tracker!A1:B1', 'Invoice | Status'], ['Tracker!A2:B2', 'MU-1 | Posted']]);
  assert.deepEqual(lines, [READER_WORDS.hiddenSheet('Old rates'), READER_WORDS.hiddenSheet('Lists')]);
});
