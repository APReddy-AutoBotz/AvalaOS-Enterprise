// The homepage's "Follow one requirement" and the way back (the owner's third outside review, 20 December 2026): each of
// the five steps lands on the row that holds its code in the demo's document, marked in gold (domain/docs/mark.ts,
// journey/process/DocumentsStage.tsx); the demo then offers "Back to the example"; and Back returns the visitor to where
// they left the homepage. Also the tour's pictures opened larger. The review found the test case's row 1,474 pixels
// below the top of a phone's screen, and Back at the top of the homepage.
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const STEPS: [string, RegExp][] = [
  ['Section 5.3', /^BR-004/],
  ['BR-004', /^BR-004/],
  ['FR-006', /^3\.6FR-006 Check for duplicates/],
  ['AU-03', /^Requirements.*FR-006/],
  ['FR-006.1', /^FR-006\.1/],
];

/** The marked element's place on the screen. */
const marked = (page: Page) => page.locator('.doc-marked').evaluate(el => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, text: el.textContent ?? '' }; });

for (const [width, height] of [[1024, 768], [375, 812]]) {
  test(`each of the five steps lands on its row, marked, ${width} wide; Back returns to the same place`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [code, row] of STEPS) {
      await page.goto('/');
      // As a visitor who has been reading: the page's fonts are in, so nothing moves under the place taken.
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState('networkidle');
      const link = page.locator('#trace a').filter({ hasText: code }).first();
      await link.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const left = await page.evaluate(() => Math.round(scrollY));
      expect(left).toBeGreaterThan(1000);
      await link.click();
      await expect(page.locator('.doc-marked')).toHaveCount(1);
      await expect.poll(async () => (await marked(page)).text).toMatch(row);
      // The row is on the screen, not below it.
      const at = await marked(page);
      expect(at.top, `${code}: the row's top is on the screen`).toBeGreaterThanOrEqual(0);
      expect(at.top, `${code}: the row's top is on the screen`).toBeLessThan(height - 40);
      // The way back to the example.
      await expect(page.getByTestId('back-to-example')).toHaveAttribute('href', '/#trace');
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(left);
    }
  });
}

test('the mark fades; with reduced motion it stays, and the row stays readable', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('#trace a').filter({ hasText: 'FR-006.1' }).getAttribute('href');
  await page.goto(href!);
  const cell = page.locator('tr.doc-marked > td').first();
  await expect(cell).toHaveCSS('background-color', 'rgb(253, 231, 176)');
  await expect.poll(() => cell.evaluate(el => getComputedStyle(el).backgroundColor), { timeout: 8000 }).toBe('rgba(0, 0, 0, 0)');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(href!);
  await expect(page.locator('tr.doc-marked > td').first()).toHaveCSS('background-color', 'rgb(255, 243, 209)');
  await page.waitForTimeout(4500);
  await expect(page.locator('tr.doc-marked > td').first()).toHaveCSS('background-color', 'rgb(255, 243, 209)');
  const r = await new AxeBuilder({ page }).include('tr.doc-marked').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
});

test('without a mark in the address the document opens as before: the section, nothing marked, no way back', async ({ page }) => {
  await page.goto('/demo/process/d56f924f-c123-47db-9375-b25564fb0d1f/documents?doc=brd#s-7');
  await expect(page.locator('#s-7')).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.doc-marked')).toHaveCount(0);
  await expect(page.getByTestId('back-to-example')).toHaveCount(0);
  // An address that asks for something other than a code marks nothing.
  await page.goto('/demo/process/d56f924f-c123-47db-9375-b25564fb0d1f/documents?doc=brd&mark=%3Cb%3E#s-7');
  await expect(page.locator('#s-7')).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.doc-marked')).toHaveCount(0);
});

for (const [width, height] of [[1280, 800], [375, 812]]) {
  test(`the tour's pictures open larger, ${width} wide: by keyboard, closed with Escape, focus back on the picture`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const open = page.getByRole('button', { name: 'Open the pictures of Assess larger' });
    await open.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Assess: the product on the sample case' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
    await expect(dialog.getByRole('img')).toHaveCount(2);
    // Large enough to read: on a phone each screen keeps 1,100 pixels and the dialog scrolls sideways.
    const shown = await dialog.getByRole('img').first().evaluate((img: HTMLImageElement) => ({ w: img.getBoundingClientRect().width, ok: img.complete && img.naturalWidth > 0 }));
    expect(shown.w).toBeGreaterThanOrEqual(width < 768 ? 1100 : 1000);
    await expect.poll(() => dialog.getByRole('img').first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const r = await new AxeBuilder({ page }).include('[data-testid="large-pictures"]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
  });
}

// "Your documents answer first" leads to the demo's recorded sample call (22 December 2026): a click-through recording,
// so it is never called a video; it calls nothing outside the page, and Back returns to the same place.
for (const [width, height] of [[1024, 768], [375, 812]]) {
  test(`the recorded sample call opens from "Your documents answer first", ${width} wide; Back returns to the same place`, async ({ page }) => {
    const outside: string[] = [];
    page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1:4173/') && !r.url().startsWith('data:')) outside.push(r.url()); });
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState('networkidle');
    const link = page.locator('#assistant').getByRole('link', { name: 'Play a recorded sample call', exact: true });
    await expect(page.locator('#assistant')).not.toContainText(/video/i);
    await link.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const left = await page.evaluate(() => Math.round(scrollY));
    expect(left).toBeGreaterThan(500);
    await page.screenshot({ path: `test-results/screens/sample-call-link-${width}.png` });
    await link.click();
    await expect(page).toHaveURL(/\/demo\/process\/d56f924f-c123-47db-9375-b25564fb0d1f\/call\?recording=sample$/);
    await expect(page.getByTestId('recording-banner')).toContainText('A recorded sample call.');
    await page.getByTestId('start-panel').click();
    await expect(page.getByTestId('recording-step')).toHaveText('Note 1 of 6');
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(left);
    expect(outside).toEqual([]);
  });
}

// The tour's pictures on a phone are cut from the product's own phone screens (domain/site/pictures.ts, NARROW), so their
// words are close to the size the product shows them at; a laptop keeps the desktop screens, and so does "Open larger".
test('the tour on a phone shows each screen\'s main content at a readable size; larger pictures stay the desktop screens', async ({ page }) => {
  const shown = () => page.locator('.tour-shot').evaluateAll(imgs => (imgs as HTMLImageElement[]).map(i => ({ src: i.currentSrc.split('/').pop()!, wide: i.getBoundingClientRect().width, tall: i.getBoundingClientRect().height, loaded: i.complete && i.naturalWidth > 0 })));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const bar = page.getByTestId('tour-phone');
  await bar.scrollIntoViewIfNeeded();
  for (let i = 0; i < 5; i++) {
    if (i) await bar.getByRole('button', { name: 'Next' }).click();
    await expect.poll(async () => (await shown()).every(s => s.loaded)).toBe(true);
    for (const s of await shown()) {
      expect(s.src).toMatch(/-narrow\.webp$/);
      // The screens are taken at 390 wide: the product's 14-pixel words are at least 11 on the page (4 before).
      expect(14 * s.wide / 390, s.src).toBeGreaterThanOrEqual(11);
      expect(Math.abs(s.tall / s.wide - 1.25), `${s.src} is whole`).toBeLessThan(0.01);
    }
  }
  const violations = (await new AxeBuilder({ page }).include('#tour').include('#assistant').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
  expect(violations.map(v => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'Open the pictures of Audit larger' }).click();
  for (const src of await page.getByTestId('large-pictures').locator('img').evaluateAll(imgs => (imgs as HTMLImageElement[]).map(i => i.currentSrc))) expect(src).not.toContain('narrow');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  for (const s of await shown()) expect(s.src).not.toContain('narrow');
});
