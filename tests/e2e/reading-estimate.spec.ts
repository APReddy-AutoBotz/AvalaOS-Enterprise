// Before a reading starts, about how many tokens it will use (night of 10 December 2026, second chat, block 2;
// domain/extract/estimate.ts). On the Sources stage it follows the ticked sources; in Discovery it shows before the
// first reading is read again. It never stops a reading. The in-browser store has no monthly allowance, so these
// tests see the line without "left"; the words against what is left are the rule's unit tests.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { estimateLine, readingEstimate, sizeOf } from '../../domain/extract/estimate.ts';
import { parseVtt } from '../../domain/ingest/parsers/text.ts';
import { parseDrawio } from '../../domain/flowchart/drawio.ts';
import { graphToSegments } from '../../domain/flowchart/graph.ts';
import { plainFailure } from '../../domain/extract/failure.ts';

const corpus = (name: string) => `eval/corpus/ap-invoice/sources/${name}`;
const CALL = '01-discovery-call-2026-10-06.vtt', FLOW = '05-AP-Invoice-AsIs.drawio';
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

test('the Sources stage says about how many tokens the ticked sources will use, and follows the ticks', async ({ page }) => {
  test.setTimeout(120_000);
  const call = sizeOf(parseVtt(fs.readFileSync(corpus(CALL), 'utf8'), 'call'));
  const flow = sizeOf(graphToSegments(await parseDrawio(fs.readFileSync(corpus(FLOW), 'utf8')), 'flow'));
  const both = estimateLine(readingEstimate([call, flow])!, null).text;
  const callOnly = estimateLine(readingEstimate([call])!, null).text;
  expect(both).not.toBe(callOnly);

  await withStandIns(page, { extraction: [] });
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([corpus(CALL), corpus(FLOW)]);
  await expect(page.getByTestId('upload-note')).toHaveCount(2, { timeout: 20_000 });
  const panel = page.getByRole('region', { name: 'Extraction' });
  await expect(panel.getByTestId('reading-estimate')).toHaveText(both);
  // Untick the flow: the line follows; nothing stops the reading.
  await page.getByLabel(/^Use .* for extraction$/).nth(1).uncheck();
  await expect(panel.getByTestId('reading-estimate')).toHaveText(callOnly);
  await expect(panel.getByRole('button', { name: 'Read 1 source' })).toBeEnabled();
  // Nothing ticked: no reading, no line.
  await page.getByLabel(/^Use .* for extraction$/).nth(0).uncheck();
  await expect(panel.getByTestId('reading-estimate')).toHaveCount(0);
});

test('Discovery: before the description is read again, about how many tokens it will use', async ({ page }) => {
  test.setTimeout(120_000);
  const failed = plainFailure({ key: 'merge' }, 'TIMEOUT', '0123456789abcdef0123456789abcdef', '', true);
  await withStandIns(page, { extraction: [{ failedWith: failed }] });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields.');
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  const first = discovery.getByTestId('discovery-first');
  await expect(first.getByRole('alert')).toBeVisible({ timeout: 20_000 });
  // One short description: the merges and the review still cost most of it.
  await expect(first.getByTestId('reading-estimate')).toHaveText(/^This reading will use about (\d{2},000) to (\d{2},000) tokens\.$/);
  const [low, high] = (await first.getByTestId('reading-estimate').textContent())!.match(/[\d,]+/g)!.map(x => Number(x.replace(/,/g, '')));
  expect(low).toBeGreaterThanOrEqual(28_000);
  expect(high).toBeLessThanOrEqual(50_000);
  await expect(first.getByRole('button', { name: 'Try again' })).toBeEnabled();
});
