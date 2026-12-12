// Settings → AI: "Keep what people type, say or note away from the AI" (the owner's yes to #383, choice 4A,
// 11 December 2026). An admin switches it on and off; the line says since when and by whom, by name, in the product's
// date with the 24-hour clock and the zone; a member who is not an admin sees it and cannot switch it. The words are
// in domain/ai/keepSwitch.ts. The server's keeping is #383's own test (keep-from-ai.spec.ts).
import { test, expect } from '@playwright/test';
import { openSettings, signInAndCreateProcess } from './helpers.ts';
import { KEEP_SWITCH } from '../../domain/ai/keepSwitch.ts';

const KEY = 'avala.journey.memory.v1';
const WHEN = String.raw`\d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2} \(UTC([+-]\d{1,2}(:\d{2})?)?\)`;

test('an admin switches it on and off; who and when are said by name', async ({ page }) => {
  await signInAndCreateProcess(page);
  await openSettings(page, 'AI');
  const card = page.getByTestId('keep-from-ai');
  await expect(card.getByRole('heading', { name: KEEP_SWITCH.title })).toBeVisible();
  await expect(card.getByTestId('keep-from-ai-state')).toHaveText('Off.');
  await expect(card.getByTestId('keep-from-ai-still')).toHaveText(KEEP_SWITCH.stillWorks);
  const sw = card.getByRole('switch');
  await expect(sw).toHaveAttribute('aria-checked', 'false');

  await sw.click();
  await expect(card.getByRole('status')).toHaveText(KEEP_SWITCH.nowOn);
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(sw).toHaveText(KEEP_SWITCH.turnOff);
  await expect(card.getByTestId('keep-from-ai-state')).toHaveText(new RegExp(`^On since ${WHEN}, switched on by analyst\\.$`));
  await expect(card).not.toContainText('@');

  // Kept: a reload reads the same.
  await page.reload();
  await expect(page.getByTestId('keep-from-ai').getByTestId('keep-from-ai-state')).toHaveText(new RegExp(`^On since ${WHEN}, switched on by analyst\\.$`));

  await page.getByTestId('keep-from-ai').getByRole('switch').click();
  await expect(page.getByTestId('keep-from-ai').getByRole('status')).toHaveText(KEEP_SWITCH.nowOff);
  await expect(page.getByTestId('keep-from-ai').getByTestId('keep-from-ai-state')).toHaveText(new RegExp(`^Off since ${WHEN}, switched off by analyst\\.$`));
});

test('a member who is not an admin sees whether it is on and cannot switch it', async ({ page }) => {
  await signInAndCreateProcess(page);
  await openSettings(page, 'AI');
  await page.getByTestId('keep-from-ai').getByRole('switch').click();
  await expect(page.getByTestId('keep-from-ai').getByRole('status')).toHaveText(KEEP_SWITCH.nowOn);
  await page.evaluate(KEY => { const s = JSON.parse(localStorage.getItem(KEY)!); s.workspaces[0].role = 'editor'; localStorage.setItem(KEY, JSON.stringify(s)); }, KEY);
  await page.reload();
  const card = page.getByTestId('keep-from-ai');
  await expect(card.getByTestId('keep-from-ai-state')).toHaveText(new RegExp(`^On since ${WHEN}, switched on by analyst\\.$`));
  await expect(card.getByRole('switch')).toHaveCount(0);
  await expect(card).toContainText(KEEP_SWITCH.adminsOnly);
});
