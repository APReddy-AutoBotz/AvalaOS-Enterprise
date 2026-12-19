// Two-step sign-in, offered to everyone and forced on nobody (overnight plan of 11 December 2026, first chat,
// block 1). The in-browser store stands in for Supabase's authenticator-app calls (window.__avalaTwoStep, built into
// the test build only): its made-up app always shows CODE; EXPIRED is a code that has run out. Nothing here is a
// real key or a real app: a real authenticator app against the real Supabase is the owner's check on a preview.
import { test, expect, type Page } from '@playwright/test';
import { openSettings, signInAndCreateProcess, signOut } from './helpers.ts';
import { TWO_STEP } from '../../domain/site/twoStep.ts';

const CODE = '246810';
const EXPIRED = '135790';
const withApp = (page: Page) => page.addInitScript(({ CODE, EXPIRED }) => {
  (window as any).__avalaStandIns = {};
  (window as any).__avalaTwoStep = { code: CODE, expiredCode: EXPIRED };
}, { CODE, EXPIRED });

async function signInAgain(page: Page) {
  await page.goto('/processes');
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function turnOn(page: Page) {
  await openSettings(page, 'You');
  const card = page.getByTestId('two-step');
  await card.getByRole('button', { name: TWO_STEP.setUp }).click();
  await expect(card.getByTestId('two-step-qr')).toBeVisible();
  await card.getByLabel(TWO_STEP.codeLabel).fill(CODE);
  await card.getByRole('button', { name: TWO_STEP.turnOn }).click();
  await expect(card.getByRole('status')).toHaveText(TWO_STEP.turnedOn);
  return card;
}

test('a person with no app signs in exactly as today, and Settings → You says it is off and what losing the phone means', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  await signOut(page);
  await signInAgain(page);
  // No code step: straight into the product.
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await expect(page.getByTestId('code-step')).toHaveCount(0);

  await openSettings(page, 'You');
  await expect(page.getByTestId('your-name')).toBeVisible();
  const card = page.getByTestId('two-step');
  await expect(card.getByTestId('two-step-state')).toHaveText(TWO_STEP.off);
  // Before setup, the card says what happens if the phone is lost.
  await expect(card.getByTestId('two-step-lost-phone')).toHaveText(TWO_STEP.lostPhone);
});

test('set up, sign out, then no page of the product opens without the code; a wrong code and a spent one each get one line', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  const card = await turnOn(page);
  // The key is shown only during setup.
  await expect(card.getByTestId('two-step-key')).toHaveCount(0);
  await expect(card.getByTestId('two-step-state')).toHaveText(/^On since \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2} \(UTC/);

  await signOut(page);
  await signInAgain(page);
  const step = page.getByTestId('code-step');
  await expect(step.getByRole('heading', { name: TWO_STEP.stepTitle })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);

  // Any page asked for by its address shows the code step, and nothing of the product.
  for (const path of ['/processes', '/work', '/settings/people', '/board']) {
    await page.goto(path);
    await expect(page.getByTestId('code-step')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  }

  await step.getByLabel(TWO_STEP.codeLabel).fill('12345');
  await expect(step).toContainText(TWO_STEP.shape);
  await expect(step.getByRole('button', { name: TWO_STEP.stepConfirm })).toBeDisabled();

  await page.getByTestId('code-step').getByLabel(TWO_STEP.codeLabel).fill('111 111');
  await page.getByTestId('code-step').getByRole('button', { name: TWO_STEP.stepConfirm }).click();
  await expect(page.getByTestId('code-step').getByRole('alert')).toHaveText(TWO_STEP.wrong);

  await page.getByTestId('code-step').getByLabel(TWO_STEP.codeLabel).fill(EXPIRED);
  await page.getByTestId('code-step').getByRole('button', { name: TWO_STEP.stepConfirm }).click();
  await expect(page.getByTestId('code-step').getByRole('alert')).toHaveText(TWO_STEP.expired);

  await page.getByTestId('code-step').getByLabel(TWO_STEP.codeLabel).fill(CODE);
  await page.getByTestId('code-step').getByRole('button', { name: TWO_STEP.stepConfirm }).click();
  await expect(page.getByTestId('code-step')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
});

test('too many wrong codes get their own line; "Sign in as someone else" leaves the code step', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  await turnOn(page);
  await signOut(page);
  await signInAgain(page);
  const step = page.getByTestId('code-step');
  for (let i = 0; i < 5; i++) {
    await step.getByLabel(TWO_STEP.codeLabel).fill('000000');
    await step.getByRole('button', { name: TWO_STEP.stepConfirm }).click();
    await expect(step.getByRole('alert')).toHaveText(TWO_STEP.wrong);
  }
  await step.getByLabel(TWO_STEP.codeLabel).fill(CODE);
  await step.getByRole('button', { name: TWO_STEP.stepConfirm }).click();
  await expect(step.getByRole('alert')).toHaveText(TWO_STEP.tooMany);

  await page.getByRole('button', { name: TWO_STEP.otherAccount }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByTestId('code-step')).toHaveCount(0);
});

test('removing needs a current code; then sign-in asks nothing more', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  const card = await turnOn(page);
  await card.getByRole('button', { name: TWO_STEP.remove }).click();
  await expect(card).toContainText(TWO_STEP.removeAsk);
  await card.getByLabel(TWO_STEP.codeLabel).fill('999999');
  await card.getByRole('button', { name: TWO_STEP.removeConfirm }).click();
  await expect(card.getByRole('alert')).toHaveText(TWO_STEP.wrong);
  await expect(card.getByTestId('two-step-state')).toHaveText(/^On since /);
  await card.getByLabel(TWO_STEP.codeLabel).fill(CODE);
  await card.getByRole('button', { name: TWO_STEP.removeConfirm }).click();
  await expect(card.getByRole('status')).toHaveText(TWO_STEP.removed);
  await expect(card.getByTestId('two-step-state')).toHaveText(TWO_STEP.off);

  await signOut(page);
  await signInAgain(page);
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await expect(page.getByTestId('code-step')).toHaveCount(0);
});

test('Cancel during setup leaves it off, and no key stays on the page', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  await openSettings(page, 'You');
  const card = page.getByTestId('two-step');
  await card.getByRole('button', { name: TWO_STEP.setUp }).click();
  await expect(card.getByTestId('two-step-key')).toBeVisible();
  await card.getByRole('button', { name: TWO_STEP.cancel }).click();
  await expect(card.getByTestId('two-step-key')).toHaveCount(0);
  await expect(card.getByTestId('two-step-state')).toHaveText(TWO_STEP.off);
  await signOut(page);
  await signInAgain(page);
  await expect(page.getByTestId('code-step')).toHaveCount(0);
});

test('without the server (no stand-in) setting it up says so in one line', async ({ page }) => {
  await signInAndCreateProcess(page);
  await openSettings(page, 'You');
  const card = page.getByTestId('two-step');
  await card.getByRole('button', { name: TWO_STEP.setUp }).click();
  await expect(card.getByRole('alert')).toContainText(TWO_STEP.notHere);
});
