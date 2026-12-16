// No technical line when applying a reading is refused (second chat, block 4 of the evening of 12 December 2026). The
// reading here brings a rule that cannot be added (stated, quoting nothing), so applying it is refused by the merge's
// own check, whose words ("The merged model is invalid: /rules/9/sources …") used to be shown. Now each screen says in
// plain words what happened and what to do, names the line that caused it, keeps what was ticked, and saves nothing.
// The other ways an apply is refused are checked rule by rule in domain/extract/reviewRefused.test.ts.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { refusalLine } from '../../domain/extract/reviewRefused.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8')) as ProcessModel;
const CALL = 'eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt';
const BROKEN = 'Made-up: a rule the reading quotes nothing for';
const GOOD = 'Made-up: invoices over 50,000 need a second approver';
const reading = (() => {
  const m = structuredClone(gold);
  m.rules.push({ ...structuredClone(m.rules[0]!), id: 'r-good', name: GOOD, condition: 'The invoice total is over 50,000', action: 'A second approver approves it' });
  m.rules.push({ ...structuredClone(m.rules[0]!), id: 'r-broken', name: BROKEN, sources: [] });
  return m;
})();
const TECHNICAL = /model is invalid|\/rules\/\d|must cite|[A-Z]{3,}_[A-Z]+/;

const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
const working = (page: Page) => page.evaluate(KEY => {
  const w = JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working');
  return w ? (w.model as ProcessModel) : null;
}, KEY);

test('a later reading on the Sources stage: the line names the ticked rule, the ticks stay, nothing is saved; unticked, the rest applies', async ({ page }) => {
  test.setTimeout(150_000);
  await withStandIns(page, { extraction: [reading] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });
  await page.goto(`${processUrl}/sources`);
  await page.getByLabel('Upload source files').setInputFiles([CALL]);
  await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Read 1 source' }).click();

  const review = page.getByTestId('change-review');
  await review.getByRole('button', { name: 'Apply 2 changes' }).click();
  await expect(review.getByRole('alert')).toHaveText(refusalLine('incomplete', { ticks: true, blocking: [BROKEN] }), { timeout: 20_000 });
  await expect(page.locator('body')).not.toContainText(TECHNICAL);
  // Nothing saved; both still ticked.
  expect((await working(page))!.rules.length).toBe(gold.rules.length);
  const broken = review.getByRole('checkbox', { name: new RegExp(BROKEN) });
  await expect(broken).toBeChecked();
  await expect(review.getByRole('checkbox', { name: new RegExp(GOOD) })).toBeChecked();

  // As the line says: untick it, apply again.
  await broken.uncheck();
  await review.getByRole('button', { name: 'Apply 1 change' }).click();
  await expect.poll(async () => (await working(page))!.rules.map(r => r.name), { timeout: 20_000 }).toContain(GOOD);
  expect((await working(page))!.rules.some(r => r.name === BROKEN)).toBe(false);
});

test('a first reading, on the Sources stage and in Discovery: the line names what stops it, nothing is saved, the reading stays', async ({ page }) => {
  test.setTimeout(150_000);
  await withStandIns(page, { extraction: [reading], answerFromNotes: [{ answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] });
  await signInAndCreateProcess(page);
  const line = refusalLine('incomplete', { ticks: false, blocking: [BROKEN] });

  // Discovery's start.
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice in SAP.');
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  const first = discovery.getByTestId('discovery-first');
  await first.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
  await expect(first.getByRole('alert').filter({ hasText: 'Not started' })).toHaveText(line, { timeout: 20_000 });
  await expect(page.locator('body')).not.toContainText(TECHNICAL);
  expect((await working(page))?.steps.length ?? 0).toBe(0);
  await expect(first.getByRole('button', { name: 'Start the process from this' })).toBeVisible();
  await page.keyboard.press('Escape');

  // The Sources stage's start, on the same reading (the latest of the process), after a reload.
  await page.reload();
  const review = page.getByTestId('change-review');
  await review.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 30_000 });
  await expect(review.getByRole('alert')).toHaveText(line, { timeout: 20_000 });
  await expect(page.locator('body')).not.toContainText(TECHNICAL);
  expect((await working(page))?.steps.length ?? 0).toBe(0);
  await expect(review.getByRole('button', { name: 'Start the process from this' })).toBeVisible();
});
