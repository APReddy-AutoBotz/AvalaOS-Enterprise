import { expect, type Page } from '@playwright/test';

// Internal labels that must never appear outside History.
export const INTERNAL = /\bV2\b|\bV1\b|PR ?\d|schema version|hash|edit_seq|rev_no/i;
const SHOTS = 'test-results/screens';
/** Small JPEGs: CI prints them into the job log for review on agent branches. */
export const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: 'jpeg', quality: 70, fullPage: true });

/** Visible text of the page without the History drawer. */
export const primaryText = (page: Page) => page.evaluate(() => {
  const clone = document.body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[data-testid="history"]').forEach(n => n.remove());
  return clone.innerText;
});

export async function signInAndCreateProcess(page: Page) {
  await page.goto('/processes');
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Set up your organization' })).toBeVisible();
  await page.getByLabel('Organization').fill('Kaveri Industrial Components');
  await page.getByLabel('First workspace').fill('Finance Operations');
  // TEMPORARY (other browsers, 20 December 2026): what the page saw if this click comes to nothing.
  await page.evaluate(() => {
    const w = window as unknown as { __ev: string[] }; w.__ev = [];
    for (const t of ['pointerdown', 'mousedown', 'focusin', 'focusout', 'pointerup', 'mouseup', 'click', 'submit']) document.addEventListener(t, e => {
      const el = e.target as HTMLElement; const me = e as MouseEvent;
      w.__ev.push(`${performance.now().toFixed(0)} ${t}:${el.tagName?.toLowerCase()}:${(el.textContent ?? '').trim().slice(0, 14)}${'clientY' in me ? `@${Math.round(me.clientX)},${Math.round(me.clientY)}` : ''}`);
    }, true);
  });
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible().catch(async e => {
    console.log(`DIAG create organization missed: ${JSON.stringify({ ms: Date.now() - t0, box: await page.getByRole('button', { name: 'Create organization' }).boundingBox().catch(() => null), events: await page.evaluate(() => (window as unknown as { __ev?: string[] }).__ev).catch(() => 'page gone'), url: page.url() })}`);
    throw e;
  });
  await shot(page, `01-processes-empty`);
  await page.getByLabel('Process name').fill('Vendor invoice processing');
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
}


/** Opens a section of Settings from the top bar, as a person would (no page load, so the demo keeps its changes). */
export async function openSettings(page: Page, section: 'People' | 'Applications' | 'Assessment' | 'AI' | 'Documents' | 'Parts of Avala OS' | 'Content' | 'You' = 'People') {
  await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: section, exact: true }).click();
}

/** Sign out is in the account menu. */
export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
}

/**
 * Approves version 1 on the process page. With conflicts still open the window names them and is confirmed
 * (domain/docs/openConflicts.ts); with none, the first approval asks nothing.
 */
export async function approveFirst(page: Page) {
  await page.getByTestId('approve').click();
  const confirm = page.getByTestId('approve-dialog').getByTestId('approve-confirm');
  const done = page.getByTestId('revision-status').filter({ hasText: /^Approved version 1/ });
  await expect(confirm.or(done).first()).toBeVisible({ timeout: 30_000 });
  if (await confirm.isVisible()) await confirm.click();
}
