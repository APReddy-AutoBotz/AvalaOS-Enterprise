// A source archived after Discovery's update read it and before its review is done with (found 13 December 2026, fixed on
// the 16th; rule 24: a fault live today). The Sources stage names it above the review since #477; Discovery offered
// what the reading took from it with no word that the source is no longer used. The readings are recorded replies
// (journey/store/standIns.ts): the sample's hand-checked model, whose quotes name the sources by key.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { archivedSinceLine } from '../../domain/extract/afterTrouble.ts';
import { titleFromFileName } from '../../domain/workspace/sources.ts';

const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

test('Discovery\'s update names a source archived before its review, and no source that is kept', async ({ page }) => {
  test.setTimeout(120_000);
  // The first reading: the sample without its end, so Discovery asks when a case is finished; the update gives it back.
  const ends = new Set(gold.events.filter((e: { kind: string }) => e.kind === 'end').map((e: { id: string }) => e.id));
  const first = { ...gold, events: gold.events.filter((e: { id: string }) => !ends.has(e.id)), flows: gold.flows.filter((f: { from: string; to: string }) => !ends.has(f.from) && !ends.has(f.to)) };
  const replies = (extraction: unknown[]) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction });
  await replies([first]);
  await signInAndCreateProcess(page);
  // The process is started in Discovery from the person's own words.
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('discovery');
  await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice in SAP.');
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await discovery.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
  await expect(discovery.getByTestId('discovery-card')).toBeVisible({ timeout: 20_000 });

  // Two made-up calls are added on the Sources stage: the sample's quotes name both ("call-1" and "call-2").
  const sources = page.url().replace(/\/process\/([^/]+)\/.*$/, '/process/$1/sources');
  // Opening the page again starts the recorded replies afresh: from here the next reading is the whole sample.
  await replies([gold]);
  await page.goto(sources);
  await page.getByLabel('Upload source files').setInputFiles(['eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt', 'eval/corpus/ap-invoice/sources/02-exceptions-deep-dive-2026-10-09.srt']);
  const rows = page.getByTestId('source-row');
  await expect(rows).toHaveCount(3, { timeout: 20_000 });
  const deepDive = titleFromFileName('02-exceptions-deep-dive-2026-10-09.srt');

  const openDiscovery = async () => {
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    await page.getByRole('tab', { name: 'Discovery' }).click();
  };
  await openDiscovery();
  // Skip to the question about the end of the process, answer it, and update the draft from the answer.
  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  for (let i = 0; i < 20 && !/When is a case finished/.test(await question.textContent({ timeout: 20_000 }) ?? ''); i++) {
    const before = await question.textContent();
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(before ?? '');
  }
  await card.getByLabel('Or answer in your own words').fill('The invoice is posted in SAP and the case is closed.');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await discovery.getByRole('button', { name: 'Update the draft from your answers (1)' }).click();
  const review = discovery.getByTestId('discovery-review');
  await expect(review.getByTestId('change-review')).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('discovery-archived-since')).toHaveCount(0);

  // One of the two is archived while the review is open: the review names it, and only it, and says where to read again.
  await page.goto(sources);
  await rows.filter({ hasText: deepDive }).getByRole('button', { name: /^Archive / }).click();
  await expect(rows.filter({ hasText: deepDive }).getByText('archived')).toBeVisible();
  await openDiscovery();
  await expect(review.getByTestId('discovery-archived-since')).toHaveText(archivedSinceLine([deepDive], 'elsewhere')!, { timeout: 20_000 });
  await expect(review.getByTestId('change-review')).toBeVisible();

  // The review done with, the line goes with it.
  await discovery.getByRole('button', { name: 'Close this review' }).click();
  await expect(discovery.getByTestId('discovery-archived-since')).toHaveCount(0);
});
