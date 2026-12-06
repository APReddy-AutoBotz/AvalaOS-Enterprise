// "Answer several from notes" in Closing the gaps (readiness plan `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`,
// items 1.1, 1.2, 5.1 and 5.3, approved by the owner on 6 December 2026): the allowance used up and notes too long for
// one reading are said in plain words and the words stay in the box; the words are kept on this device across a reload
// until saved or discarded; the box holds at most 20,000 characters. The rules are domain/questions/several.ts; the
// server's refusals are the browser tests' stand-in (`standInError`).
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const model = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

const NOTES = 'Invoices are approved by the AP lead within two days.';
const ALLOWANCE = 'This workspace has used its AI allowance for the month. Answering the questions one by one, by choice or typing, still works, and what you typed stays in the box.';
const TOO_LONG = 'These notes are too long to read at once. Split them, or answer fewer questions at a time. What you typed stays in the box.';

const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('avala:answers:')).map(k => localStorage.getItem(k)));

async function openSeveral(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const assistant = page.getByTestId('gaps-assistant');
  await assistant.getByRole('tab', { name: /^Several at once/ }).click();
  return assistant;
}

async function startProcess(page: Page): Promise<string> {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model, KEY });
  return processUrl;
}

test('"Answer several": the allowance and "too long" in plain words, the words stay, are kept across a reload and go on Discard', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: [
      { standInError: { status: 402, code: 'BUDGET_EXCEEDED', message: 'Monthly AI allowance reached.' } },
      { standInError: { status: 413, code: 'TOO_LARGE', message: 'At most 400 segments per call.' } },
    ] };
  });
  const processUrl = await startProcess(page);
  let assistant = await openSeveral(page, processUrl);
  const box = assistant.getByLabel('Your answers');
  await expect(box).toHaveAttribute('maxlength', '20000');
  await box.fill(NOTES);
  await expect(assistant.getByTestId('several-kept')).toHaveText('Kept on this device until you save the answers or discard it.');

  await assistant.getByRole('button', { name: 'Find the answers' }).click();
  await expect(assistant.getByTestId('several-error')).toHaveText(ALLOWANCE);
  await expect(box).toHaveValue(NOTES);
  await assistant.getByRole('button', { name: 'Find the answers' }).click();
  await expect(assistant.getByTestId('several-error')).toHaveText(TOO_LONG);
  await expect(box).toHaveValue(NOTES);
  expect(await kept(page)).toEqual([NOTES]);

  // A reload keeps them; Discard removes them from the box and the device.
  await page.reload();
  assistant = await openSeveral(page, processUrl);
  await expect(assistant.getByLabel('Your answers')).toHaveValue(NOTES);
  await assistant.getByRole('button', { name: 'Discard what I typed' }).click();
  await expect(assistant.getByLabel('Your answers')).toHaveValue('');
  await expect(assistant.getByTestId('several-kept')).toHaveCount(0);
  expect(await kept(page)).toEqual([]);
});

test('"Answer several": notes at the 20,000-character limit say the rest was not added', async ({ page }) => {
  test.setTimeout(120_000);
  // The stand-in makes AI available, so "Several at once" is offered; nothing is read in this test.
  await page.addInitScript(() => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: [] }; });
  const processUrl = await startProcess(page);
  const assistant = await openSeveral(page, processUrl);
  const box = assistant.getByLabel('Your answers');
  await box.fill('x'.repeat(20_000));
  await expect(assistant.getByTestId('several-limit')).toHaveText('Your answer is at its 20,000-character limit; the rest was not added.');
  await box.fill('x'.repeat(100));
  await expect(assistant.getByTestId('several-limit')).toHaveCount(0);
});
