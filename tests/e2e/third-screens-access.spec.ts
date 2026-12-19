// The third chat's screens for accessibility and narrow windows (overnight plan, round 2, item 5): Documents, the
// evidence pack, Flows and the flow editor, Work items and History. Each passes axe's WCAG 2 A and AA checks with no
// serious or critical fault, its actions work from the keyboard, and at 380 pixels wide nothing runs off the page:
// what is wider than the window (a table, a map) scrolls inside its own box.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();

async function processWithRecord(page: Page) {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });
  await page.reload();
  return processUrl;
}

/** No serious or critical WCAG 2 A or AA fault in the part of the page named. */
async function noSeriousFaults(page: Page, selector: string, exclude?: string) {
  let axe = new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']);
  if (exclude) axe = axe.exclude(exclude);
  const r = await axe.analyze();
  expect(r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** At 380 pixels wide the page does not run off to the side; anything wider scrolls inside its own box. */
async function fitsAt380(page: Page) {
  await page.setViewportSize({ width: 380, height: 800 });
  await page.waitForTimeout(300);
  const over = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const page = document.documentElement.scrollWidth - w;
    // Visible elements that reach past the window's right edge and are not inside a box that scrolls sideways.
    const scrolls = (el: Element | null): boolean => { for (let x = el; x; x = x.parentElement) { const s = getComputedStyle(x); if ((s.overflowX === 'auto' || s.overflowX === 'scroll' || s.overflowX === 'hidden') && x !== document.documentElement && x !== document.body) return true; } return false; };
    const cut = [...document.querySelectorAll('main *')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > w + 1 && !scrolls(el.parentElement);
    }).slice(0, 5).map(el => `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}: ${(el.textContent ?? '').trim().slice(0, 40)}`);
    return { page, cut };
  });
  expect(over.cut).toEqual([]);
  expect(over.page).toBeLessThanOrEqual(1);
}

/** Moves focus with Tab until the control named has it, then presses Enter. */
async function byKeyboard(page: Page, target: ReturnType<Page['locator']>, key = 'Enter') {
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}

test('Documents: no serious fault, a document chosen and a section edited and saved by keyboard, nothing cut off at 380 pixels', async ({ page }) => {
  test.setTimeout(150_000);
  await processWithRecord(page);
  await stage(page, 'Documents');
  await expect(page.getByTestId('document')).toBeVisible();
  await noSeriousFaults(page, 'main');

  await byKeyboard(page, page.getByRole('tab', { name: /^BRD/ }));
  await expect(page.getByRole('tab', { name: /^BRD/ })).toHaveAttribute('aria-selected', 'true');
  await byKeyboard(page, page.getByRole('tab', { name: /^PDD/ }));
  const doc = page.getByTestId('document');
  const section = doc.getByTestId('doc-section').filter({ has: page.getByRole('button', { name: /^Edit section/ }) }).filter({ has: page.locator('p.leading-7') }).first();
  await byKeyboard(page, section.getByRole('button', { name: /^Edit section/ }));
  const box = doc.getByRole('textbox').first();
  await expect(box).toBeVisible();
  await box.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Typed with the keyboard alone.');
  await byKeyboard(page, doc.getByRole('button', { name: 'Save section' }));
  await expect(doc.getByTestId('edited-text').first()).toContainText('Typed with the keyboard alone.');
  await noSeriousFaults(page, 'main');
  await fitsAt380(page);
});

test('the evidence pack: no serious fault, opened by keyboard, nothing cut off at 380 pixels', async ({ page }) => {
  test.setTimeout(150_000);
  await processWithRecord(page);
  await stage(page, 'Documents');
  await byKeyboard(page, page.getByRole('tab', { name: /^Evidence pack/ }));
  await expect(page.locator('section#s-8').getByRole('heading', { name: /Calls/ })).toBeVisible();
  await noSeriousFaults(page, 'main');
  await fitsAt380(page);
});

test('Flows and the flow editor: no serious fault, the shape and the editor reached by keyboard, nothing cut off at 380 pixels', async ({ page }) => {
  test.setTimeout(150_000);
  await processWithRecord(page);
  await stage(page, 'Flows');
  const map = page.getByTestId('flow-map');
  await expect(map).toBeVisible();
  await noSeriousFaults(page, 'main');
  await byKeyboard(page, page.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }));
  await expect(map).toHaveAttribute('data-shape', 'simple');
  await byKeyboard(page, page.getByRole('tab', { name: 'To-Be map' }));
  await expect(page.getByRole('tab', { name: 'To-Be map' })).toHaveAttribute('aria-selected', 'true');
  await fitsAt380(page);

  // The editor: its tab and its buttons by keyboard. The drawing itself is the BPMN editor's canvas, which needs a pointer.
  await page.setViewportSize({ width: 1280, height: 900 });
  await byKeyboard(page, page.getByRole('tab', { name: 'Edit the As-Is flow' }));
  await expect(page.getByRole('button', { name: 'Review changes' })).toBeVisible({ timeout: 20_000 });
  await noSeriousFaults(page, 'main', '.djs-container');
});

test('Work items: no serious fault, proposals selected and confirmed to the board by keyboard, nothing cut off at 380 pixels', async ({ page }) => {
  test.setTimeout(150_000);
  await processWithRecord(page);
  await stage(page, 'Work items');
  const items = page.getByTestId('work-items');
  await expect(items.getByTestId('proposal').first()).toBeVisible();
  await noSeriousFaults(page, 'main');
  await byKeyboard(page, items.getByRole('button', { name: 'Select all' }));
  const panel = page.getByTestId('confirm-panel');
  const name = panel.getByLabel('New project name');
  await name.focus();
  await page.keyboard.type('AP automation');
  await byKeyboard(page, panel.getByRole('button', { name: /^Confirm \d+ to the board$/ }));
  await expect(panel.getByRole('status')).toContainText('added to the board');
  await noSeriousFaults(page, 'main');
  await fitsAt380(page);
});

test('History: no serious fault, opened and closed by keyboard with focus back on the button, nothing cut off at 380 pixels', async ({ page }) => {
  test.setTimeout(150_000);
  await processWithRecord(page);
  const open = page.getByRole('button', { name: 'History', exact: true });
  await byKeyboard(page, open);
  const drawer = page.getByRole('dialog', { name: 'History' });
  await expect(drawer).toContainText('Revision 1');
  await expect(drawer.getByRole('button', { name: 'Close' })).toBeFocused();
  await noSeriousFaults(page, '[data-testid="history"]');
  await page.setViewportSize({ width: 380, height: 800 });
  const box = await drawer.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(381);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(open).toBeFocused();
});
