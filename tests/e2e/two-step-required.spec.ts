// Two-step sign-in required by an organization (round 2, block 2). The wall itself is the database's (migration
// two_step_required, supabase/tests/two_step_required.sql); these tests check the screens: the owner's setting, the
// setup a person with no app sees first, and an admin removing another member's app. The in-browser store stands in
// for Supabase's authenticator-app calls (window.__avalaTwoStep, test build only). All names are made up.
import { test, expect, type Page } from '@playwright/test';
import { openSettings, signInAndCreateProcess, signOut } from './helpers.ts';
import { TWO_STEP } from '../../domain/site/twoStep.ts';
import { REQUIRED } from '../../domain/site/twoStepRequired.ts';

const CODE = '246810';
const KEY = 'avala.journey.memory.v1';
const withApp = (page: Page) => page.addInitScript(({ CODE }) => {
  (window as any).__avalaStandIns = {};
  (window as any).__avalaTwoStep = { code: CODE };
}, { CODE });

async function signInAs(page: Page, email: string) {
  await page.goto('/processes');
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function turnOnOwn(page: Page) {
  await openSettings(page, 'You');
  const card = page.getByTestId('two-step');
  await card.getByRole('button', { name: TWO_STEP.setUp }).click();
  await card.getByLabel(TWO_STEP.codeLabel).fill(CODE);
  await card.getByRole('button', { name: TWO_STEP.turnOn }).click();
  await expect(card.getByRole('status')).toHaveText(TWO_STEP.turnedOn);
}

test('the owner can require it only once their own app is on, and is told what changes for everyone first', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  await openSettings(page, 'You');
  const setting = page.getByTestId('two-step-required');
  await expect(setting.getByTestId('two-step-required-state')).toHaveText(REQUIRED.settingOff);
  // No app yet: no button, and the line says what to do first.
  await expect(setting.getByTestId('two-step-required-own-first')).toHaveText(REQUIRED.ownFirst);
  await expect(setting.getByRole('button', { name: REQUIRED.require })).toHaveCount(0);

  await turnOnOwn(page);
  await expect(setting.getByTestId('two-step-required-own-first')).toHaveCount(0);
  await expect(setting).toContainText(REQUIRED.whatChanges);
  await setting.getByRole('button', { name: REQUIRED.require }).click();
  // Cancel changes nothing.
  await setting.getByRole('button', { name: REQUIRED.cancel }).click();
  await expect(setting.getByTestId('two-step-required-state')).toHaveText(REQUIRED.settingOff);
  await setting.getByRole('button', { name: REQUIRED.require }).click();
  await setting.getByRole('button', { name: REQUIRED.confirmRequire }).click();
  await expect(setting.getByTestId('two-step-required-state')).toHaveText(/^Required since \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2} \(UTC/);

  // It is in the audit trail, with who did it.
  await openSettings(page, 'People');
  await page.getByTestId('people').getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.getByTestId('people')).toContainText(/required two-step sign-in for everyone in /);

  // Stopping says what happens to those who set it up.
  await openSettings(page, 'You');
  await setting.getByRole('button', { name: REQUIRED.stopRequiring }).click();
  await expect(setting).toContainText(REQUIRED.stopWhat);
  await setting.getByRole('button', { name: REQUIRED.confirmStop }).click();
  await expect(setting.getByTestId('two-step-required-state')).toHaveText(REQUIRED.settingOff);
});

test('a person with no app in a requiring organization sees the setup first, at every address, until it is on', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  await turnOnOwn(page);
  const setting = page.getByTestId('two-step-required');
  await setting.getByRole('button', { name: REQUIRED.require }).click();
  await setting.getByRole('button', { name: REQUIRED.confirmRequire }).click();
  await expect(setting.getByTestId('two-step-required-state')).toHaveText(/^Required since /);
  await signOut(page);

  // Someone else, with no app, in the same organization.
  await signInAs(page, 'colleague@example.test');
  const first = page.getByTestId('two-step-setup-first');
  await expect(first.getByRole('heading', { name: REQUIRED.setupTitle })).toBeVisible();
  await expect(first).toContainText(/asks everyone to sign in with a code from an authenticator app/);
  for (const path of ['/processes', '/work', '/settings/people', '/board']) {
    await page.goto(path);
    await expect(page.getByTestId('two-step-setup-first')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toHaveCount(0);
  }

  // Setting it up opens the product.
  const card = first.getByTestId('two-step');
  await card.getByRole('button', { name: TWO_STEP.setUp }).click();
  await card.getByLabel(TWO_STEP.codeLabel).fill(CODE);
  await card.getByRole('button', { name: TWO_STEP.turnOn }).click();
  await page.goto('/processes');
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await expect(page.getByTestId('two-step-setup-first')).toHaveCount(0);

  // Sign out from the setup page works too.
  await signOut(page);
  await signInAs(page, 'someone-new@example.test');
  await page.getByTestId('two-step-setup-first').getByRole('button', { name: REQUIRED.setupSignOut }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByTestId('two-step-setup-first')).toHaveCount(0);
});

test('an admin who signed in with their own code removes another member\'s app; it is recorded; their own row has no such button', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  await turnOnOwn(page);
  // A made-up colleague with one app, as the server would list them.
  await page.evaluate(({ KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const ws = s.workspaces[0].id;
    s.people ??= {};
    s.people[ws] ??= { members: [{ userId: s.me.id, name: 'analyst', email: s.me.email, role: 'admin', job: null, canApprove: true, since: new Date().toISOString() }], invites: [], audit: [] };
    s.people[ws].members.push({ userId: '00000000-0000-4000-8000-0000000000c1', name: 'Made-up colleague', email: 'colleague@example.test', role: 'editor', job: null, canApprove: false, since: new Date().toISOString() });
    s.twoStep.push({ email: 'colleague@example.test', factors: [{ id: 'f-colleague', createdAt: new Date().toISOString(), confirmed: true }], wrongTries: 0 });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY });
  await page.reload();
  await openSettings(page, 'People');
  const list = page.getByTestId('people-list');
  await expect(list.getByRole('button', { name: `${REQUIRED.removeTheirs}: Made-up colleague` })).toBeVisible();
  await expect(list.getByRole('button', { name: new RegExp(`^${REQUIRED.removeTheirs}: (?!Made-up colleague)`) })).toHaveCount(0);

  page.once('dialog', d => { expect(d.message()).toBe(REQUIRED.removeAsk('Made-up colleague')); void d.accept(); });
  await list.getByRole('button', { name: `${REQUIRED.removeTheirs}: Made-up colleague` }).click();
  await expect(page.getByTestId('people')).toContainText(REQUIRED.removed('Made-up colleague', 1));
  await page.getByTestId('people').getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.getByTestId('people')).toContainText(/removed the two-step sign-in of Made-up colleague \(1 authenticator app\)/);

  // Again: nothing left to remove, said plainly.
  page.once('dialog', d => void d.accept());
  await list.getByRole('button', { name: `${REQUIRED.removeTheirs}: Made-up colleague` }).click();
  await expect(page.getByTestId('people')).toContainText(REQUIRED.noneToRemove('Made-up colleague'));
});

test('an admin signed in with a password alone is told to give their own code first', async ({ page }) => {
  await withApp(page);
  await signInAndCreateProcess(page);
  await page.evaluate(({ KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const ws = s.workspaces[0].id;
    s.people ??= {};
    s.people[ws] ??= { members: [{ userId: s.me.id, name: 'analyst', email: s.me.email, role: 'admin', job: null, canApprove: true, since: new Date().toISOString() }], invites: [], audit: [] };
    s.people[ws].members.push({ userId: '00000000-0000-4000-8000-0000000000c2', name: 'Made-up other', email: 'other@example.test', role: 'viewer', job: null, canApprove: false, since: new Date().toISOString() });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY });
  await page.reload();
  await openSettings(page, 'People');
  page.once('dialog', d => void d.accept());
  await page.getByTestId('people-list').getByRole('button', { name: `${REQUIRED.removeTheirs}: Made-up other` }).click();
  await expect(page.getByTestId('people')).toContainText(REQUIRED.codeNeeded);
});
