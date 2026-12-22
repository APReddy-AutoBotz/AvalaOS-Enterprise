// My work for a process whose working draft has no steps yet (the release walk of 19 December 2026, finding 6:
// "Made-up scans try", sources only and no reading, showed "A revision is waiting for approval"). A process added as
// "Document it as it is" keeps that choice on a first draft at once, with no steps: there is nothing to approve.
// The rule: domain/work/home.ts, `needsFor`, tested in domain/work/home.test.ts.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

test('a process with a draft and no steps asks to be started, and asks nobody to approve it', async ({ page }) => {
  await page.goto('/processes');
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Organization').fill('Kaveri Industrial Components');
  await page.getByLabel('First workspace').fill('Finance Operations');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();

  await page.getByLabel('Process name').fill('Made-up scans try');
  await page.getByTestId('new-purpose').getByLabel(/Document it as it is/).check();
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
  // The draft is there: the process page says so.
  await expect(page.getByText('Working draft').first()).toBeVisible();

  await page.goto('/work');
  const needs = page.getByTestId('needs-you');
  await expect(needs).toContainText('Made-up scans try');
  await expect(needs).toContainText('Add sources and start the process model');
  await expect(needs).not.toContainText('waiting for approval');
});

// The review chat's walk, 22 December 2026: a process whose sources were added was still told to add sources.
test('once a source is added, My work and Processes say to start the model from it; archived, to add sources again', async ({ page }) => {
  await signInAndCreateProcess(page);
  const processUrl = page.url();
  await page.getByLabel('Upload source files').setInputFiles('eval/corpus/ap-invoice/sources/05-AP-Invoice-AsIs.drawio');
  await expect(page.getByTestId('source-row')).toHaveCount(1, { timeout: 20_000 });

  await page.goto('/work');
  const needs = page.getByTestId('needs-you');
  await expect(needs).toContainText('Start the process model from its sources');
  await expect(needs).not.toContainText('Add sources');
  await expect(needs.getByRole('button', { name: 'Open its sources' })).toBeVisible();
  await page.goto('/processes');
  const card = page.getByTestId('process-card');
  await expect(card).toContainText('No steps yet');
  await expect(card).toContainText('The assessment appears here once the process has steps.');
  await expect(card).not.toContainText('No sources yet');
  await expect(card).not.toContainText('Add its transcripts');

  // Opened from My work, the line leads to the sources.
  await page.goto('/work');
  await needs.getByRole('button', { name: /Vendor invoice processing/ }).click();
  await expect(page).toHaveURL(processUrl);
  await page.getByTestId('source-row').getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByTestId('source-row')).toContainText('archived');
  await page.goto('/work');
  await expect(needs).toContainText('Add sources and start the process model');
});
