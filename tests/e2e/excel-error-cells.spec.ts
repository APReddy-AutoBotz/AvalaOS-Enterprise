// An Excel cell that shows an error (#DIV/0!, #N/A) is named under its source and not read as a value (the owner's
// word, 17 December 2026). The workbook is made up, built by domain/ingest/fixtures/excel/build.ts.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';
import { workbook } from '../../domain/ingest/fixtures/excel/build.ts';

test('a tracker with error cells: they are named under the source, and no passage holds one', async ({ page }) => {
  await signInAndCreateProcess(page);
  const bytes = workbook([{ name: 'Calc', rows: [['Item', 'Amount', 'Rate'], ['Made-up credit', 0, { f: '1/B2', error: '#DIV/0!' }], ['Made-up invoice', 5, { f: 'VLOOKUP(A3,Rates,2,0)', error: '#N/A' }]] }]);
  await page.getByLabel('Upload source files').setInputFiles([{ name: 'made-up-calc.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(bytes) }]);
  const row = page.getByTestId('source-row');
  await expect(row).toHaveCount(1, { timeout: 20_000 });
  await expect(row).toContainText(READER_WORDS.errorCells('Calc', ['C2', 'C3']));
  const passages = await page.evaluate(() => JSON.parse(localStorage.getItem('avala.journey.memory.v1')!).sources[0].segments.map((s: { text: string }) => s.text));
  expect(passages).toEqual(['Item | Amount | Rate', 'Made-up credit | 0', 'Made-up invoice | 5']);
});
