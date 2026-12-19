// The evidence pack names the objective and the owner, with the passages each came from (19 December 2026). The
// invoice sample, made up: its owner is stated in the SOP, its objective inferred from the SOP and a call.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { META_WORDS } from '../../domain/docs/evidence.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

test('the evidence pack names the objective and the owner, each with its passages and how it is held', async ({ page }) => {
  test.setTimeout(120_000);
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ KEY, gold }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, gold });
  await page.goto(`${processUrl}/documents`);
  await page.getByRole('tab', { name: /^Evidence/ }).click();
  const doc = page.getByTestId('document');
  await expect(doc).toContainText(META_WORDS.intro);
  const owner = doc.getByRole('row').filter({ hasText: gold.meta.owner.value });
  await expect(owner).toContainText(META_WORDS.rows.owner);
  await expect(owner).toContainText('Stated in a source');
  await expect(owner).toContainText('Table 1, row 4');
  const objective = doc.getByRole('row').filter({ has: page.getByRole('cell', { name: META_WORDS.rows.objective, exact: true }) });
  await expect(objective).toContainText(gold.meta.objective.value);
  await expect(objective).toContainText('Inferred from the sources');
});
