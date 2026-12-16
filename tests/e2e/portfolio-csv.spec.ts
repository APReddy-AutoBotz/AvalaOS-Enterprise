// The Portfolio as a file (night plan 3 of 13 December 2026, third chat, task 3; kept open for the owner): "Download
// (CSV)" holds every process as the Portfolio and the lists show it, its owner by name, and no email address
// anywhere, even where one was written into the process. Made-up processes and names.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
/** A cell list from one CSV line (the file quotes a cell with a comma or a quote). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

test('"Download (CSV)": every process, as the Portfolio and the lists show it, the owner by name, no address anywhere', async ({ page }) => {
  await signInAndCreateProcess(page);
  // A second process: the invoice sample, its owner written with an address.
  await page.goto('/processes');
  await page.getByRole('button', { name: 'Add process' }).click();
  await page.getByLabel('Process name').fill('Made-up invoices');
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
  const id = page.url().split('/').at(-2)!;
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  const model = { ...gold, meta: { ...gold.meta, owner: { value: 'Made-up Priya Sharma <priya.sharma@example.com>', status: 'user-confirmed', sources: [] } } };
  await page.evaluate(({ id, model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { processId: string; state: string }) => r.processId === id && r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { id, model, KEY });

  await page.goto('/processes');
  await page.getByRole('tab', { name: 'Portfolio' }).click();
  const row = page.getByTestId('portfolio-row').first().locator('td');
  await expect(row.nth(1)).toHaveText('Made-up invoices');
  const [approach, fit, hours] = [await row.nth(2).textContent(), await row.nth(3).textContent(), await row.nth(5).textContent()];
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('portfolio-csv').click()]);
  expect(download.suggestedFilename()).toMatch(/^Portfolio \d{1,2} \w+ \d{4}\.csv$/);
  const file = fs.readFileSync((await download.path())!, 'utf8');

  expect(file).not.toMatch(/@/);
  const lines = file.replace(/^﻿/, '').trimEnd().split('\r\n');
  expect(cells(lines[0]!)).toEqual(['Rank', 'Process', 'Stage', 'Status', 'Recommendation', 'Steps that fit', 'Hours a year', 'Owner', 'Questions to answer now', 'Answers to confirm', 'Can wait until sign-off', 'Approved version']);
  expect(lines.length).toBe(3);
  const invoices = cells(lines[1]!);
  expect(invoices.slice(0, 8)).toEqual(['1', 'Made-up invoices', 'In the comparison', 'Working draft', approach!.trim(), fit!.trim(), hours!.trim(), 'Made-up Priya Sharma']);
  expect(invoices[11]).toBe('');
  const empty = cells(lines[2]!);
  expect(empty.slice(0, 4)).toEqual(['', 'Vendor invoice processing', 'No steps yet', 'Not started']);

  // The questions are those the Processes list shows for it.
  await page.getByRole('tab', { name: 'List' }).click();
  const open = (await page.getByTestId('process-row').filter({ hasText: 'Made-up invoices' }).locator('a > span').nth(2).textContent())!;
  const now = /(\d+) questions? to answer now/.exec(open)?.[1] ?? '0';
  expect(invoices[8]).toBe(now);
});
