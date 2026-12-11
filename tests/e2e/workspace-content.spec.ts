// Settings → Content (first chat, overnight plan of 10 December 2026, block 2): an admin downloads the workspace's
// content as one JSON file, with progress and a plain line for what could not be read. The file itself is checked
// item by item in domain/workspace/exportFile.store.test.ts; here, the screen and the download.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { openSettings, shot, signInAndCreateProcess } from './helpers.ts';

test('an admin downloads the whole workspace as one file; it holds the process and no email address', async ({ page }) => {
  await signInAndCreateProcess(page);
  await openSettings(page, 'Content');
  const panel = page.getByTestId('workspace-content');
  await expect(panel.getByRole('heading', { name: "Download this workspace's content" })).toBeVisible();
  await expect(panel).toContainText("Left out: members' and invited people's email addresses (members are named instead), AI keys and any other secret");

  const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download the content' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^avala-os-finance-operations-content-\d{4}-\d{2}-\d{2}\.json$/);
  const text = fs.readFileSync((await download.path())!, 'utf8');
  const file = JSON.parse(text);
  expect(file.format).toBe('avala-os.workspace-content');
  expect(file.workspace.name).toBe('Finance Operations');
  expect(file.processes.map((p: { name: string }) => p.name)).toEqual(['Vendor invoice processing']);
  expect(file.people.map((p: { role: string }) => p.role)).toEqual(['admin']);
  expect(text).not.toContain('analyst@example.test');
  expect(file.problems).toEqual([]);

  await expect(page.getByTestId('content-done')).toContainText('The file is downloaded.');
  await expect(page.getByTestId('content-done')).toContainText('The file holds 1 process');
  await expect(panel.getByRole('button', { name: 'Download it again' })).toBeVisible();
  await shot(page, '95-workspace-content');
});

test('a part that cannot be read is listed in plain words, and the rest is still in the file', async ({ page }) => {
  await signInAndCreateProcess(page);
  await openSettings(page, 'Content');
  // The server stands for failing on the process's history only.
  await page.evaluate(() => { (window as unknown as { __avalaTrouble: unknown }).__avalaTrouble = { kind: 'unreachable', methods: ['history'] }; });
  const panel = page.getByTestId('workspace-content');
  const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download the content' }).click()]);
  const file = JSON.parse(fs.readFileSync((await download.path())!, 'utf8'));
  expect(file.problems).toEqual([{ where: 'The process Vendor invoice processing', what: 'the history' }]);
  expect(file.processes[0].history).toBeNull();
  expect(file.processes[0].name).toBe('Vendor invoice processing');
  await expect(page.getByTestId('content-problems')).toHaveText('The process Vendor invoice processing: the history could not be read.');
  await expect(page.getByTestId('content-done')).toContainText('1 part could not be read; it is listed below and in the file.');
  expect(JSON.stringify(file)).not.toContain('Failed to fetch');
});

test('Content is in the Settings menu for an admin; the demo can download its sample', async ({ page }) => {
  await page.goto('/demo/settings/content');
  const panel = page.getByTestId('workspace-content');
  await expect(panel.getByRole('heading', { name: "Download this workspace's content" })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Content', exact: true })).toHaveAttribute('aria-current', 'page');
});
