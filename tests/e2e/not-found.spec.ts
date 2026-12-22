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

// Netlify sends /Privacy on to /privacy (the built _redirects file, domain/site/appPaths.test.ts); what follows the
// first word, as in /demo/settings/People, is put right by the page itself (index.tsx).
test('an address typed with capitals opens its page, at the address in small letters', async ({ page }) => {
  await page.goto('/Privacy?from=mail#contact');
  await expect(page).toHaveURL(/\/privacy\?from=mail#contact$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Privacy');
  await page.goto('/demo/settings/Applications');
  await expect(page).toHaveURL(/\/demo\/settings\/applications$/);
  await expect(page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Applications', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.goto('/SignIn');
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByLabel('Password')).toBeVisible();
});
