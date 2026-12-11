// A failed reading says what it had read before it stopped (`docs/next-plan.md`, "A failed extraction keeps no detail
// of what it had read"; overnight plan of 9 December 2026, second chat, item 2). The server keeps, with the failure,
// which sources were read through and how far they were combined, by id only (domain/extract/readSoFar.ts); the
// Sources stage and Discovery's first reading name the sources from the process's own list. The reading is the
// browser tests' recorded one, ending as failed with `readSoFar` (how many of its sources, first to last).
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { plainFailure } from '../../domain/extract/failure.ts';

const RUN = '0123456789abcdef0123456789abcdef';
const TIMED_OUT = plainFailure({ key: 'merge' }, 'TIMEOUT', RUN, '', true);
const corpus = (name: string) => `eval/corpus/ap-invoice/sources/${name}`;
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

test('the Sources stage: a failed reading names the sources it had read through and those it had not', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { extraction: [{ failedWith: TIMED_OUT, readSoFar: { readFirst: 1 } }] });
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([corpus('01-discovery-call-2026-10-06.vtt'), corpus('05-AP-Invoice-AsIs.drawio')]);
  await expect(page.getByTestId('upload-note')).toHaveCount(2, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Read 2 sources' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'The last reading stopped.' })).toHaveText(`The last reading stopped. ${TIMED_OUT}`, { timeout: 20_000 });
  await expect(page.getByTestId('read-so-far')).toHaveText(/^Before it stopped, 1 of 2 sources had been read through: "[^"]+"\. Not read through: "[^"]+"\.$/);
  // Both titles are the process's own.
  const titles = await page.getByTestId('source-row').allTextContents();
  const line = await page.getByTestId('read-so-far').textContent();
  const named = [...line!.matchAll(/"([^"]+)"/g)].map(m => m[1]!);
  for (const t of named) expect(titles.some(x => x.includes(t))).toBe(true);
});

async function describe(page: Page, replies: unknown) {
  await withStandIns(page, replies);
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields.');
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  return discovery;
}

test('Discovery\'s first reading: what it had read before it stopped, under the sentence', async ({ page }) => {
  test.setTimeout(120_000);
  const discovery = await describe(page, { extraction: [{ failedWith: TIMED_OUT, readSoFar: { readFirst: 1 } }] });
  const first = discovery.getByTestId('discovery-first');
  await expect(first.getByRole('alert')).toHaveText(`The last reading stopped. ${TIMED_OUT}`, { timeout: 20_000 });
  await expect(first.getByTestId('read-so-far')).toHaveText('Before it stopped, every source had been read through (1). Nothing had been combined yet.');
});

test('a failed reading that read nothing says so; one that kept no record shows no line', async ({ page }) => {
  test.setTimeout(120_000);
  const discovery = await describe(page, { extraction: [{ failedWith: TIMED_OUT, readSoFar: { readFirst: 0 } }, { failedWith: TIMED_OUT }] });
  const first = discovery.getByTestId('discovery-first');
  await expect(first.getByTestId('read-so-far')).toHaveText('Before it stopped, no source had been read through.', { timeout: 20_000 });
  await first.getByRole('button', { name: 'Try again' }).click();
  // The second reading runs (no sentence while it does), then fails with no record of what it read.
  await expect(discovery.getByRole('alert')).toHaveCount(0, { timeout: 10_000 });
  await expect(discovery.getByTestId('discovery-first').getByRole('alert')).toHaveText(`The last reading stopped. ${TIMED_OUT}`, { timeout: 20_000 });
  await expect(discovery.getByTestId('read-so-far')).toHaveCount(0);
});
