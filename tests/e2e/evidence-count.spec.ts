// The evidence pack's count of open questions and the screens' (review chat, 10 December 2026, item 4; found by the
// second chat's agreement test): the pack gives the number the screens show, here 12 on the invoice sample, where it
// said 7 before, and that number is the one Closing the gaps counts. What the sentence says is tested in
// domain/docs/evidence.test.ts.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { firstListCounts } from '../../domain/questions/counts.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

test('the pack names the number the screens show beside its own count of open questions', async ({ page }) => {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model: gold, KEY });
  const c = firstListCounts(gold)!;
  const shown = c.now + c.found + c.wait;
  expect(shown).toBe(12);

  await page.goto(`${processUrl}/documents?doc=evidence`);
  const doc = page.getByTestId('document');
  await expect(doc.getByRole('heading', { name: /What is not evidenced/ })).toBeVisible();
  await expect(doc).toContainText(`This is every open question as recorded, 10 in all. The screens show ${shown}:`);
  await expect(doc).not.toContainText('The screens show 7');
});
