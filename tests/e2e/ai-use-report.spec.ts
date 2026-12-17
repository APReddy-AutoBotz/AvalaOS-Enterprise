import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { signInAndCreateProcess } from './helpers.ts';

// Settings → AI, the AI use report for an admin (domain/ai/useReport.ts; kept open for the owner). The in-browser store
// calls no AI, so the test writes made-up use into it as the database would sum it: two months, two people (one of them
// gone from the workspace), a reading of a process. Made-up content only.
const KEY = 'avala.journey.memory.v1';
const monthBack = (n: number) => { const d = new Date(); const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)); return `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`; };

async function seed(page: Page, role: 'admin' | 'editor' = 'admin') {
  await page.evaluate(({ KEY, role, now, last }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const ws = s.workspaces[0].id, me = s.me.id, process = s.processes[0];
    s.workspaces[0].role = role;
    const row = (o: Record<string, unknown>) => ({ workspaceId: ws, month: now, userId: me, task: 'askProcess', keySource: 'platform', model: 'gpt-5.5', provider: 'openai', calls: 1, failed: 0, inputTokens: 1000, outputTokens: 100, ...o });
    s.aiUse = [
      row({ calls: 3, failed: 1, inputTokens: 1800, outputTokens: 300 }),
      row({ task: 'source_steps', inputTokens: 4000, outputTokens: 800 }),
      row({ month: last, userId: 'a0000000-0000-4000-8000-0000000000ff', task: 'answerFromNotes', keySource: 'workspace', provider: 'anthropic', model: 'claude-made-up', inputTokens: 700, outputTokens: 70 }),
    ];
    s.readingUse = [{ workspaceId: ws, month: now, processId: process.id, process: process.name, runs: 1, failed: 0, inputTokens: 4000, outputTokens: 800 }];
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, role, now: monthBack(0), last: monthBack(1) });
}

test('an admin sees the AI use by month, person, kind of work and process, and downloads it, named and with no address', async ({ page }) => {
  await signInAndCreateProcess(page);
  await seed(page);
  await page.goto('/settings/ai');
  const report = page.getByTestId('ai-use-report');
  await expect(report.getByRole('heading', { name: 'AI use by month' })).toBeVisible();
  const months = report.getByTestId('ai-use-by-month').locator('tbody tr');
  await expect(months).toHaveCount(12);
  await expect(months.first()).toContainText('6.9 thousand');
  await expect(months.nth(1)).toContainText('770');

  await expect(report.getByTestId('ai-use-by-person')).toContainText('analyst');
  await expect(report.getByTestId('ai-use-by-person')).toContainText('Someone no longer in this workspace');
  await expect(report.getByTestId('ai-use-by-work')).toContainText('Reading sources');
  await expect(report.getByTestId('ai-use-by-work')).toContainText('Answers from notes');
  await expect(report.getByTestId('ai-use-by-process')).toContainText('Vendor invoice processing');
  await expect(report).toContainText('Only the readings of the sources are recorded against a process');

  // One month chosen: last month's use only.
  await months.nth(1).getByRole('button').click();
  await expect(report.getByTestId('ai-use-by-work')).not.toContainText('Reading sources');
  await expect(report.getByTestId('ai-use-by-work')).toContainText('Answers from notes');
  await report.getByRole('button', { name: 'Show every month' }).click();
  await expect(report.getByTestId('ai-use-by-work')).toContainText('Reading sources');

  const [file] = await Promise.all([page.waitForEvent('download'), report.getByRole('button', { name: 'Download AI use (CSV)' }).click()]);
  expect(file.suggestedFilename()).toMatch(/AI use .*\.csv$/);
  const text = fs.readFileSync((await file.path())!, 'utf8');
  expect(text).toContain('Month,Person,Kind of work,AI used,Provider,Model,Requests,Did not complete,Tokens sent,Tokens received,Tokens');
  expect(text).toContain('analyst');
  expect(text).toContain('Your own key');
  expect(text).not.toContain('@');
  const [readings] = await Promise.all([page.waitForEvent('download'), report.getByRole('button', { name: 'Download readings by process (CSV)' }).click()]);
  expect(fs.readFileSync((await readings.path())!, 'utf8')).toContain('Vendor invoice processing');
});

test('an editor is not shown the report', async ({ page }) => {
  await signInAndCreateProcess(page);
  await seed(page, 'editor');
  await page.goto('/settings/ai');
  await expect(page.getByTestId('ai-usage')).toBeVisible();
  await expect(page.getByTestId('ai-use-report')).toHaveCount(0);
});
