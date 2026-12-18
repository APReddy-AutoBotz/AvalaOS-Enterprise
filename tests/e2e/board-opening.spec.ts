// The window "Opening the item" closes on Escape, as the item's panel does (17 December 2026, OpeningItem in
// journey/pages/BoardPage.tsx). The key is pressed in the page the moment that window is drawn, since the in-browser
// store answers sooner than a test can press. Every word is made up.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

test('Escape while an item is still opening closes it, and the item does not open afterwards', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/board');
  const board = page.getByTestId('board');
  await board.getByRole('button', { name: 'New project' }).click();
  await board.getByLabel('New project name').fill('Made-up project');
  await board.getByRole('button', { name: 'Create project' }).click();
  await board.getByRole('button', { name: 'New item' }).click();
  const d = page.getByTestId('new-item');
  await d.getByLabel('Kind').selectOption({ label: 'Task' });
  await d.getByLabel('Title').fill('Made-up task');
  await d.getByRole('button', { name: 'Add item' }).click();
  await expect(d).toHaveCount(0);
  // Read afresh, the board holds the card without its long texts, so opening it reads the item.
  await page.reload();
  await expect(board.getByTestId('board-card')).toHaveCount(1);

  await page.evaluate(() => {
    const w = window as unknown as { escapes: number; watch: MutationObserver };
    w.escapes = 0;
    w.watch = new MutationObserver(() => {
      if (w.escapes || !document.querySelector('[data-testid="item-opening"]')) return;
      w.escapes += 1;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    w.watch.observe(document.body, { childList: true, subtree: true });
  });
  const card = board.getByTestId('board-card').getByRole('button', { name: /Made-up task/ });
  await card.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { escapes: number }).escapes)).toBe(1);
  await page.waitForTimeout(500); // long enough for the item to have opened over the board, as it did before
  await expect(page.getByTestId('item-opening')).toHaveCount(0);
  await expect(page.getByTestId('item-panel')).toHaveCount(0);

  // Pressed on nothing, the next click opens the item as ever, and Escape closes its panel.
  await card.click();
  await expect(page.getByTestId('item-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('item-panel')).toHaveCount(0);
});
