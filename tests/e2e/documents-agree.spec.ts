// Night 2, item 8: the evidence pack's count of open questions names the number the screens show. On the demo's
// sample, the number under the pack's count is the number Closing the gaps shows on the same Documents page (now,
// found and what can wait). The documents' own agreement is tested in eval/agree/documents.test.ts.
import { test, expect } from '@playwright/test';

test('the evidence pack gives the number of open questions Closing the gaps shows', async ({ page }) => {
  await page.goto('/demo/processes');
  await page.getByRole('link', { name: /Vendor invoice processing/ }).click();
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Documents' }).click();
  await page.getByRole('tab', { name: /Evidence pack/ }).click();
  const doc = page.getByTestId('document');
  const note = doc.getByText(/^This is every open question as recorded/);
  await expect(note).toBeVisible();
  const text = (await note.innerText()).trim();
  const recorded = Number(text.match(/, (\d+) in all\./)![1]);
  const shown = Number(text.match(/The screens show (\d+)/)?.[1] ?? recorded);
  await page.getByTestId('gaps-banner').getByRole('button').click();
  const assistant = page.getByTestId('gaps-assistant');
  const tile = async (v: string) => Number((await assistant.getByTestId(`gaps-view-${v}`).locator('span').first().innerText()).trim());
  expect((await tile('now')) + (await tile('found')) + (await tile('wait'))).toBe(shown);
});
