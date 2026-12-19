// Approving with conflicts still open (the owner's word, 17 December 2026): the window names them, at version 1 too,
// the approval goes through, and the evidence pack kept with the version records them. The invoice sample, made up,
// with its two open conflicts.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { shot, signInAndCreateProcess } from './helpers.ts';
import { CONFLICT_WORDS, openConflicts } from '../../domain/docs/openConflicts.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold: ProcessModel = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const [price, volume] = openConflicts(gold);

const openedPack = async (page: Page, processUrl: string, versions: number) => {
  await page.goto(`${processUrl}/documents`);
  await page.getByTestId('versions').getByRole('button', { name: `Approved versions (${versions})` }).click();
  await page.getByTestId('version-row').first().getByTestId('version-open').click();
  await page.getByTestId('kept-version').getByRole('tab', { name: 'Evidence pack' }).click();
  return page.getByTestId('kept-version');
};

test('the window names the conflicts still open, at version 1 and at version 2, and the kept pack records them', async ({ page }) => {
  test.setTimeout(120_000);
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
  await page.goto(`${processUrl}/process`);

  // Version 1: the window opens only because of them, with no list of changes and no reason to give.
  const dialog = page.getByTestId('approve-dialog');
  const named = dialog.getByTestId('approve-conflicts');
  await page.getByTestId('approve').click();
  await expect(dialog.getByRole('heading', { name: 'Approve version 1' })).toBeVisible({ timeout: 30_000 });
  await expect(named.getByRole('heading')).toHaveText(CONFLICT_WORDS.heading(2));
  await expect(named.getByRole('listitem')).toHaveText([price!.summary, volume!.summary]);
  await expect(named).toContainText(CONFLICT_WORDS.explain(2));
  await expect(dialog).not.toContainText('version 0');
  await expect(dialog.getByTestId('approve-reason')).toHaveCount(0);
  expect((await new AxeBuilder({ page }).include('[data-testid="approve-dialog"]').analyze()).violations.map(v => v.id)).toEqual([]);
  await shot(page, '88-approve-with-conflicts');

  // Cancel approves nothing; then it is approved with both open.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('revision-status')).not.toContainText('Approved version');
  await page.getByTestId('approve').click();
  await dialog.getByTestId('approve-confirm').click();
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1', { timeout: 30_000 });
  let kept = await openedPack(page, processUrl, 1);
  await expect(kept).toContainText(CONFLICT_WORDS.approvedWith(2));
  await expect(kept.getByRole('cell', { name: price!.summary })).toBeVisible();
  await expect(kept.getByRole('cell', { name: volume!.summary })).toBeVisible();

  // One is settled on the Process stage: version 2's window names the other alone, beside the reason it asks for.
  await page.goto(`${processUrl}/process`);
  await page.getByRole('tab', { name: /^Conflicts/ }).click();
  await page.getByTestId('conflict').first().getByRole('button', { name: 'Use this value' }).first().click();
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1 · unapproved changes');
  await page.getByTestId('approve').click();
  await expect(dialog.getByRole('heading', { name: 'Approve version 2' })).toBeVisible({ timeout: 30_000 });
  await expect(named.getByRole('listitem')).toHaveText([volume!.summary]);
  await dialog.getByTestId('approve-reason').fill('Made up: the price tolerance is settled');
  await dialog.getByTestId('approve-confirm').click();
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 2', { timeout: 30_000 });
  kept = await openedPack(page, processUrl, 2);
  await expect(kept).toContainText(CONFLICT_WORDS.approvedWith(1));
  await expect(kept.getByRole('cell', { name: price!.summary })).toHaveCount(0);
});

// No working codes on the screens (walk of the twenty-third release, 18 December 2026, finding 2): a conflict stored
// with the reading's codes in its summary is shown by its values and their sources, on Conflicts and in the window.
test('a stored summary with the reading\'s codes: Conflicts and the approval window show its values and their sources', async ({ page }) => {
  test.setTimeout(120_000);
  const coded: ProcessModel = { ...gold, conflicts: gold.conflicts.map((k, i) => (i === 0 ? { ...k, summary: 'Price tolerance: B2/B4/B9/M2 say 2%, while B6 says 5%.' } : k)) };
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ coded, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = coded;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { coded, KEY });
  await page.goto(`${processUrl}/process`);
  const card = page.getByTestId('conflict').first();
  await page.getByRole('tab', { name: /^Conflicts/ }).click();
  await expect(card.locator('p').first()).toHaveText(/^Price tolerance: "[^"]+" \(.+\) or "[^"]+" \(.+\)\.$/);
  await expect(card).not.toContainText('B2/B4');
  await expect(page.locator('main')).not.toContainText('B2/B4');
  await page.getByTestId('approve').click();
  const named = page.getByTestId('approve-dialog').getByTestId('approve-conflicts');
  await expect(named.getByRole('listitem').first()).toHaveText(/^Price tolerance: "[^"]+" \(.+\) or "[^"]+" \(.+\)\.$/, { timeout: 30_000 });
  await expect(named).not.toContainText('B2/B4');
  await expect(named.getByRole('listitem').nth(1)).toHaveText(volume!.summary);
});
