// The Processes list keeps the process name at every width (the release walk of 19 December 2026, finding 1: between
// about 768 and 900 pixels the names were gone and "Process" sat over "People", since the other columns took 41.5rem).
// 813 is the desktop app's pane, 1,024 the first width in columns; 768 and 1,280 are the edges either side.
import { test, expect, type Page } from '@playwright/test';

async function openList(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/demo/processes');
  await page.getByRole('tab', { name: 'List' }).click();
  await expect(page.getByTestId('process-row').first()).toBeVisible();
}

/** The name in the first row: its box and whether its text is cut. */
const nameOf = (page: Page) => page.getByTestId('process-row').first().locator('a > span').first().locator('span').first().evaluate(el => {
  const r = el.getBoundingClientRect();
  return { width: r.width, text: el.textContent ?? '', cut: el.scrollWidth > el.clientWidth };
});

for (const width of [768, 813]) {
  test(`at ${width} pixels a row is stacked and shows the whole name`, async ({ page }) => {
    await openList(page, width);
    const name = await nameOf(page);
    expect(name.text).toBe('Vendor invoice processing');
    expect(name.cut).toBe(false);
    expect(name.width).toBeGreaterThan(150);
    // The column headings are for the columns, which are not shown at this width.
    await expect(page.getByTestId('process-list').getByText('Where it stands', { exact: true })).toBeHidden();
  });
}

for (const width of [1024, 1280]) {
  test(`at ${width} pixels the columns leave the name at least 14rem, and no heading sits over another`, async ({ page }) => {
    await openList(page, width);
    const name = await nameOf(page);
    expect(name.text).toBe('Vendor invoice processing');
    expect(name.cut).toBe(false);
    expect(name.width).toBeGreaterThanOrEqual(224);
    const heads = await page.getByTestId('process-list').locator(':scope > div').first().locator(':scope > span').evaluateAll(els =>
      els.map(e => { const r = e.getBoundingClientRect(); return { text: e.textContent, left: r.left, right: r.right, width: r.width }; }));
    expect(heads.map(h => h.text)).toEqual(['Process', 'People', 'Open', 'Where it stands', 'Last changed']);
    for (const h of heads) expect(h.width, h.text ?? '').toBeGreaterThan(0);
    for (let i = 1; i < heads.length; i++) expect(heads[i]!.left, `${heads[i]!.text} after ${heads[i - 1]!.text}`).toBeGreaterThanOrEqual(heads[i - 1]!.right);
  });
}
