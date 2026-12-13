// A box that scrolls can be reached and scrolled by keyboard (a fault live today, found by the walk of every screen,
// 13 December 2026): a document's table wider than the window, at 380 and 768 pixels, and the History drawer's list.
// Before the fix the automatic checker found "Scrollable region must have keyboard access" on both.
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const P = 'd56f924f-c123-47db-9375-b25564fb0d1f'; // the sample process in public/demo-data/sample.json

const scrollFaults = async (page: Page) =>
  (await new AxeBuilder({ page }).withRules(['scrollable-region-focusable']).analyze()).violations.flatMap(v => v.nodes.map(n => n.target.join(' ')));

test('a document\'s wide table, at 380 pixels: reached by Tab, scrolled by the arrow keys, named by its caption', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 900 });
  await page.goto(`/demo/process/${P}/documents`);
  const box = page.getByTestId('doc-table').first().locator('xpath=..');
  await expect(box).toBeVisible();
  expect(await scrollFaults(page)).toEqual([]);
  const caption = await page.getByTestId('doc-table').first().getAttribute('data-caption');
  await expect(box).toHaveAttribute('role', 'region');
  await expect(box).toHaveAccessibleName(caption!);
  // Reached by keyboard: focus it as Tab would, then the arrow keys scroll it.
  await box.focus();
  await expect(box).toBeFocused();
  const wider = await box.evaluate(el => el.scrollWidth > el.clientWidth);
  if (wider) {
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => box.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  }
});

test('the History drawer\'s list: reached by keyboard and named', async ({ page }) => {
  await page.goto(`/demo/process/${P}/assessment`);
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const list = page.getByRole('region', { name: 'History: revisions and edits' });
  await expect(list).toBeVisible();
  expect(await scrollFaults(page)).toEqual([]);
  await list.focus();
  await expect(list).toBeFocused();
});

for (const width of [380, 768]) {
  test(`Documents at ${width} pixels: no box that scrolls without the keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/demo/process/${P}/documents`);
    await expect(page.getByTestId('doc-table').first()).toBeVisible();
    expect(await scrollFaults(page)).toEqual([]);
  });
}
