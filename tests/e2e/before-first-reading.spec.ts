// Everything a person can say about a process before its first reading survives that reading, on the screens: the
// Sources stage's "Start the process from this" (or "Apply N changes" once something a person said makes the process
// more than empty) and Discovery's (second pass of 12 December 2026, second chat, block 2). The list of what a person can
// say, and the edits that say it, is `domain/extract/fixtures/beforeReading.ts`, walked rule by rule in
// domain/extract/beforeFirstReading.test.ts. Here the working draft is given those edits as the store keeps them, the
// screen reads a source (the reading stood in for by the sample's hand-checked model) and starts the process, and every
// field is read back from what the store then holds.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { FIELDS, STAYS_EMPTY, withEdits } from '../../domain/extract/fixtures/beforeReading.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8')) as ProcessModel;
const CALL = 'eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt';
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt in SAP.';

const SETS = {
  'what leaves the process empty': FIELDS.filter(f => STAYS_EMPTY.includes(f.name)),
  'everything at once': FIELDS,
};
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model as ProcessModel, KEY);

/** A process whose working draft holds what a person said before any reading, and nothing else. */
async function processWith(page: Page, before: ProcessModel) {
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [gold], answerFromNotes: [{ answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ before, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = before;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { before, KEY });
  await page.goto(`${processUrl}/sources`);
}

function expectKept(before: ProcessModel, after: ProcessModel, fields: typeof FIELDS) {
  expect(after.steps.length, 'the reading\'s steps are in').toBeGreaterThan(0);
  for (const f of fields) expect(f.kept(after), f.name).toEqual(f.kept(before));
}

for (const [name, fields] of Object.entries(SETS)) {
  const before = withEdits(gold, fields.flatMap(f => f.edits));
  const first = fields.every(f => STAYS_EMPTY.includes(f.name));

  test(`the Sources stage: ${name}, said before the first reading, survives it`, async ({ page }) => {
    test.setTimeout(120_000);
    await processWith(page, before);
    await page.getByLabel('Upload source files').setInputFiles([CALL]);
    await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
    await page.getByRole('button', { name: 'Read 1 source' }).click();
    const review = page.getByTestId('change-review');
    const start = first ? review.getByRole('button', { name: 'Start the process from this' }) : review.getByRole('button', { name: /^Apply \d+ changes?$/ });
    await expect(start).toBeEnabled({ timeout: 30_000 });
    // Where a person's word without a quote differs from the sources, the review says it is kept and asked about.
    if (!first) await expect(review).toContainText('Ticking keeps your value and asks which is right.');
    await start.click();
    await expect.poll(async () => (await working(page)).steps.length, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect(page.getByText(/model is invalid/)).toHaveCount(0);
    expectKept(before, await working(page), fields);
  });

  test(`Discovery: ${name}, said before the first reading, survives it`, async ({ page }) => {
    test.setTimeout(120_000);
    await processWith(page, before);
    await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
    const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
    await discovery.getByLabel('In your own words').fill(WORDS);
    await discovery.getByRole('button', { name: 'Save and read it' }).click();
    await expect(discovery.getByTestId('discovery-first')).toBeVisible({ timeout: 20_000 });
    await discovery.getByRole('button', { name: 'Start the process from this' }).click();
    await expect.poll(async () => (await working(page)).steps.length, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect(page.getByText(/model is invalid/)).toHaveCount(0);
    expectKept(before, await working(page), fields);
  });
}
