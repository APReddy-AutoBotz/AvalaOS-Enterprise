// The Assessment, swept (second chat, overnight plan of 16 December 2026, block 1): after a person keeps a step
// with a person, the Assessment stage, its report and the Portfolio say the same ease and hours. Before the fix the
// stage drew its readiness, ease, hours, priority and payback from the scoring alone, so on the demo's sample it said
// "53" while the Portfolio and the report said "64" (domain/assess/stageViews.ts, stageViews.test.ts).
import { test, expect, type Page } from '@playwright/test';

const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();

test('a person\'s choice for a step: the stage, its report and the Portfolio give the same ease and hours', async ({ page }) => {
  await page.goto('/demo');
  await expect(page.getByTestId('verdict')).toContainText('RPA');
  const before = (await page.getByTestId('ease-score').textContent())!.trim();

  // A person keeps the first step recommended for rule-based RPA with a person.
  const rpa = page.getByTestId('assessment-row').filter({ has: page.getByTestId('recommendation').getByText('Rule-based RPA', { exact: true }) }).first();
  const open = rpa.getByRole('button', { name: /^Assessment of / });
  const name = (await open.getAttribute('aria-label'))!.replace(/^Assessment of /, '');
  await open.click();
  const panel = page.getByRole('dialog', { name });
  await panel.getByLabel('Override recommendation').selectOption({ label: 'Keep with a person' });
  await panel.getByLabel('Rationale').fill('Made-up: a second person checks it.');
  await panel.getByRole('button', { name: 'Override' }).click();
  await expect(panel.getByTestId('override-note')).toContainText('Overridden by');
  await page.keyboard.press('Escape');
  await expect(page.getByText("Approach, with people's choices")).toBeVisible();

  // The stage now follows the choice.
  const ease = (await page.getByTestId('ease-score').textContent())!.trim();
  const value = (await page.getByTestId('value').textContent())!.replace(/\s+/g, ' ');
  expect(ease).not.toBe(before);

  // Its own report says the same.
  await page.getByRole('button', { name: 'Open the assessment report' }).click();
  await expect(page.getByTestId('assessment-report')).toContainText(`${ease} out of 100`);
  await page.getByRole('button', { name: '← Back to the assessment' }).click();

  // And so does the Portfolio.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Processes' }).click();
  await page.getByRole('tab', { name: 'Portfolio' }).click();
  const row = page.getByTestId('portfolio-row').first();
  await expect(row.locator('td').nth(4)).toHaveText(ease);
  const hours = (await row.locator('td').nth(5).textContent())!.replace(/^Up to /, '').trim();
  expect(value).toContain(hours);

  // Back on the stage, nothing moved.
  await row.getByRole('button').first().click();
  await stage(page, 'Assessment');
  await expect(page.getByTestId('ease-score')).toHaveText(ease);
});
