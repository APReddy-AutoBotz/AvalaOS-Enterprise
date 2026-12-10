// Accessibility and narrow windows on the first chat's screens (overnight plan, round 2, item 5): axe finds no
// serious or critical fault (WCAG 2 A and AA), nothing is cut off or scrolls sideways at 380 pixels wide, and the
// Board's dialogs are used by keyboard alone with focus where the person is looking: into the dialog when it opens,
// held there by Tab, and back on what opened it when it closes (`useModalFocus` in journey/ui.tsx).
// Each check can fail: axe lists any serious fault by rule; the width check names the element that sticks out; the
// keyboard test fails if the dialog does not take focus or does not give it back (remove `useModalFocus` from
// NewItemDialog or ItemPanel and it does).
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const serious = async (page: Page, exclude?: string) => {
  const b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
  const r = await (exclude ? b.exclude(exclude) : b).analyze();
  return r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`);
};

/** Elements wider than the window, or reaching past its right edge, outside anything that scrolls on its own. */
const stickingOut = (page: Page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  const out: string[] = [];
  if (document.documentElement.scrollWidth > w + 1) out.push(`the page scrolls sideways: ${document.documentElement.scrollWidth} > ${w}`);
  const scrolls = (el: Element | null): boolean => {
    for (let p = el?.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; }
    return false;
  };
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
    if (r.right > w + 1 && !scrolls(el)) out.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${(el.getAttribute('class') ?? '').split(' ').slice(0, 3).join('.')} "${(el.textContent ?? '').trim().slice(0, 40)}" ends at ${Math.round(r.right)}`);
  }
  return out.slice(0, 8);
});

const SIGNED_OUT = ['/', '/privacy', '/security', '/terms', '/signin', '/demo'];
const SIGNED_IN = ['/work', '/processes', '/board', '/settings/people', '/settings/applications', '/settings/assessment', '/settings/ai', '/settings/documents', '/settings/parts', '/settings/you', '/reset-password'];

for (const width of [1280, 380]) {
  test(`signed out, ${width} wide: no serious accessibility fault${width < 400 ? ', nothing cut off' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const found: Record<string, string[]> = {};
    for (const path of SIGNED_OUT) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      // The demo opens on the sample's Assessment stage, which is another chat's screen: its own faults are listed
      // for that chat (round 2 report, "For the other chats"), so axe reads the demo's shell around the stage here.
      const faults = [...await serious(page, path === '/demo' ? '[data-testid="stage-panel"]' : undefined), ...(width < 400 ? await stickingOut(page) : [])];
      if (faults.length) found[path] = faults;
    }
    expect(found).toEqual({});
  });

  test(`signed in, ${width} wide: no serious accessibility fault${width < 400 ? ', nothing cut off' : ''}`, async ({ page }) => {
    await signInAndCreateProcess(page);
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => { const K = 'avala.journey.memory.v1'; const s = JSON.parse(localStorage.getItem(K)!); s.platformOwner = true; localStorage.setItem(K, JSON.stringify(s)); });
    const found: Record<string, string[]> = {};
    for (const path of [...SIGNED_IN, '/settings/requests']) {
      await page.goto(path);
      await expect(page.getByRole('status').filter({ hasText: /^Loading/ })).toHaveCount(0);
      await page.waitForTimeout(150);
      const faults = [...await serious(page), ...(width < 400 ? await stickingOut(page) : [])];
      if (faults.length) found[path] = faults;
    }
    expect(found).toEqual({});
  });
}

test("the Board's dialogs by keyboard alone: focus goes in, stays in, and comes back", async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/board');
  const board = page.getByTestId('board');
  await board.getByRole('button', { name: 'New project' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Website');
  await page.keyboard.press('Enter');
  await expect(board.getByText('Nothing on this board yet')).toBeVisible();

  // New item: focus starts in the dialog, Tab stays in it, Escape on an empty form closes it and focus is back.
  const opener = board.getByRole('button', { name: 'New item' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByTestId('new-item');
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(d => d.contains(document.activeElement))).toBe(true);
  for (let i = 0; i < 25; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate(d => d.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  // Add one by keyboard, open it from its card with Enter, close it with Escape: focus is back on the card.
  await opener.focus();
  await page.keyboard.press('Enter');
  await dialog.getByLabel('Kind').selectOption({ label: 'Task' });
  await dialog.getByLabel('Title').fill('Pay by card');
  await dialog.getByLabel('Title').press('Enter');
  await expect(dialog).toHaveCount(0);
  const card = board.getByRole('button', { name: 'Pay by card' });
  await card.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByTestId('item-panel');
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(p => p.contains(document.activeElement))).toBe(true);
  for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+Tab');
  expect(await panel.evaluate(p => p.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(board.getByRole('button', { name: 'Pay by card' })).toBeFocused();
});
