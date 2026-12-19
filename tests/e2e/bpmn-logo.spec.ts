// The map editor's licence (bpmn-js, the bpmn.io License, THIRD-PARTY-NOTICES.md): the bpmn.io logo it draws on
// each map stays fully visible and is not covered by anything, at a desktop and a tablet width. Our own controls
// over the editor (the zoom bar, an error line) sit at its top; the logo sits at its foot.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

for (const width of [1280, 768]) {
  test(`the bpmn.io logo on the map editor is fully visible and uncovered at ${width} pixels`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await signInAndCreateProcess(page);
    await stage(page, 'Process');
    await page.getByRole('button', { name: 'Start the process model' }).click();
    await expect(page.getByTestId('save-state')).toBeVisible();
    await page.evaluate(gold => {
      const KEY = 'avala.journey.memory.v1';
      const state = JSON.parse(localStorage.getItem(KEY)!);
      state.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
      localStorage.setItem(KEY, JSON.stringify(state));
    }, gold);
    await page.reload();

    await stage(page, 'Flows');
    await page.getByRole('tab', { name: 'Edit the As-Is flow' }).click();
    const canvas = page.getByTestId('bpmn-canvas');
    await expect(canvas.locator('.djs-element[data-element-id]').first()).toBeVisible();

    const logo = canvas.locator('.bjs-powered-by');
    await expect(logo).toHaveCount(1);
    await logo.scrollIntoViewIfNeeded();
    await expect(logo).toBeVisible();
    // Every corner and the centre of the logo is the logo itself, not something drawn over it, and the logo lies
    // inside the editor's box.
    const uncovered = await logo.evaluate(el => {
      const r = el.getBoundingClientRect();
      const box = el.closest('[data-testid="bpmn-canvas"]')!.getBoundingClientRect();
      const inside = r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom;
      const points = [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]];
      const own = points.every(([x, y]) => { const hit = document.elementFromPoint(x, y); return Boolean(hit && (hit === el || el.contains(hit))); });
      const style = getComputedStyle(el);
      return { inside, own, shown: style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.5, size: r.width * r.height };
    });
    expect(uncovered).toEqual({ inside: true, own: true, shown: true, size: expect.any(Number) });
    expect(uncovered.size).toBeGreaterThan(100);
  });
}
