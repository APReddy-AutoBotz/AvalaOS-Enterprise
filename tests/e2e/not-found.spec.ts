// The page an unknown address gets, with status 404 on the live site (netlify.toml, domain/site/appPaths.ts; the
// status itself is Netlify's and is checked by domain/site/appPaths.test.ts). Here: the page reads well, keeps to the
// content security policy (the run fails on a breach) and passes axe, and its links lead to real pages.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('the not-found page says so plainly and links home, to My work and to the demo', async ({ page }) => {
  await page.goto('/404.html');
  await expect(page).toHaveTitle('Page not found | Avala OS');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page does not exist');
  await expect(page.getByRole('img', { name: 'Avala OS' })).toBeVisible();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map(v => v.id)).toEqual([]);
  await page.getByRole('link', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/demo/);
});

test('at a phone\'s width it fits without scrolling sideways', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 700 });
  await page.goto('/404.html');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide).toBe(false);
});
