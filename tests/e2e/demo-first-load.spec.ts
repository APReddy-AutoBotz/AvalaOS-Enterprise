// The demo's first load (review chat, 22 December 2026: over ten seconds after a deploy). Its data and its first
// screen's code used to wait for the demo's own code, one after another; now they are asked for together. Here the
// demo's code is held back until they have been: with the old order they never would be.
import { test, expect } from '@playwright/test';

const P = 'd56f924f-c123-47db-9375-b25564fb0d1f'; // the sample process in public/demo-data/sample.json

for (const [name, path, stage] of [['the demo', '/demo', 'AssessmentStage'], ['the documents page', `/demo/process/${P}/documents`, 'DocumentsStage']] as const) {
  test(`${name}: the sample and the first screen's code are asked for beside the demo's code, with no database client`, async ({ page }) => {
    const asked: string[] = [];
    page.on('request', r => { asked.push(new URL(r.url()).pathname); });
    const has = (re: RegExp) => asked.some(p => re.test(p));
    let early = false;
    await page.route(/\/assets\/DemoApp-[^/]+\.js$/, async route => {
      const until = Date.now() + 10_000;
      const all = () => has(/\/demo-data\/sample\.json$/) && has(/\/assets\/ProcessWorkspace-/) && has(new RegExp(`/assets/${stage}-`));
      while (!all() && Date.now() < until) await new Promise(r => setTimeout(r, 50));
      early = all();
      await route.continue();
    });
    await page.goto(path);
    await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Vendor invoice processing' })).toBeVisible({ timeout: 20_000 });
    expect(early).toBe(true);
    expect(asked.filter(p => p.endsWith('/sample.json'))).toHaveLength(1);
    // Every other screen's code still comes, afterwards; the database client never does.
    await expect.poll(() => has(/\/assets\/SettingsPage-/)).toBe(true);
    expect(asked.filter(p => /vendor-supabase/.test(p))).toEqual([]);
  });
}

test('when the sample cannot be fetched, the demo says it did not load', async ({ page }) => {
  await page.route('**/demo-data/sample.json', r => r.abort());
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'The demo did not load' })).toBeVisible({ timeout: 20_000 });
});
