// "Change expected in the next six months" (review chat's walk, 29 November 2026; plan
// `claude/change-expected-card-plan-29-nov.md`, approved): on a process whose steps use no recorded application, the
// card asked the process's half again after it was answered, because the need waited on the applications' half too.
// It asks only what is still to say, and never about applications when none is recorded.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
// The reading: the sample's steps with no application on them, as on the walk's process.
const noApps = { ...gold, steps: gold.steps.map((s: { systemIds: string[] }) => ({ ...s, systemIds: [] })) };
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt.';
const QUESTION = 'Do you expect the process to change in the next six months?';
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model, KEY);

test('no application on the steps: the process\'s change is asked once, saved, and not asked again', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, {
    extraction: [noApps], discoveryQuestions: [{ questions: [], wanted: [] }, { questions: [], wanted: [] }],
  });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await expect(discovery.getByTestId('discovery-steps')).toBeVisible({ timeout: 20_000 });
  await discovery.getByRole('button', { name: 'Start the process from this' }).click();
  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  await expect(question).toBeVisible({ timeout: 20_000 });
  const seen: string[] = [];
  for (let i = 0; i < 80; i++) {
    const q = (await question.textContent())!;
    if (q === QUESTION || seen.includes(q)) break;
    seen.push(q);
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  await expect(question).toHaveText(QUESTION);
  await expect(card).toContainText('Not recorded yet: change expected in the process in the next six months.');
  await expect(card.getByRole('group', { name: /The applications/ })).toHaveCount(0);
  await card.getByLabel('Minor changes').check();
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(question).not.toHaveText(QUESTION);
  const model = await working(page);
  expect(model.meta.profile.processChange.value).toBe('minor');
  expect(model.meta.profile.systemChange?.value ?? null).toBeNull();
  // Skip round what is left: neither half of the change is asked again.
  const after: string[] = [];
  for (let i = 0; i < 80; i++) {
    const q = (await question.textContent())!;
    if (after.includes(q)) break;
    after.push(q);
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  expect(after.filter(q => /change in the next six months/.test(q))).toEqual([]);
});
