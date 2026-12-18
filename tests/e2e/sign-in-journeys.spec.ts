// Signing in, as whole journeys in the browser (first chat, night of 15 to 16 December 2026): a first sign-in, a person
// in two workspaces, and a person removed from the workspace they are in. The database's side of the same journeys
// (an invitation accepted, used twice, opened by another address, cancelled and old; a removed person reading nothing
// from the next request on) is supabase/tests/sign_in_journeys.sql. The forgotten password and a used or expired link
// are password.spec.ts; an uninvited address is sign-in.spec.ts.
//
// The browser tests run on the stand-in store, which keeps one person's workspaces in the browser. Being removed is
// played by taking the workspace out of that list, which is what the live store's list does once the database has
// removed the person (workspace membership decides it).
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const switcher = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^Workspace: / });

async function addWorkspace(page: Page, name: string) {
  await switcher(page).click();
  await page.getByTestId('workspace-menu').getByRole('button', { name: 'New workspace' }).click();
  const form = page.getByTestId('new-workspace');
  await form.getByLabel('New workspace').fill(name);
  await form.getByRole('button', { name: 'Create workspace' }).click();
  await expect(switcher(page)).toHaveAccessibleName(`Workspace: Kaveri Industrial Components · ${name}`);
}

/** The stand-in store's list loses the workspaces whose names match: the person is no longer in them. */
const removeFrom = (page: Page, name: RegExp) => page.evaluate(([key, source]) => {
  const state = JSON.parse(localStorage.getItem(key)!);
  const gone = new RegExp(source);
  state.workspaces = state.workspaces.filter((w: { name: string }) => !gone.test(w.name));
  localStorage.setItem(key, JSON.stringify(state));
}, [KEY, name.source] as const);

test('a person in two workspaces: a reload opens the one they were in; signing out forgets it in this browser', async ({ page }) => {
  // A first sign-in with no workspace: the first-run screen, then the organisation's first workspace.
  await signInAndCreateProcess(page);
  await page.goto('/processes');
  await addWorkspace(page, 'Client: Northwind');

  await page.reload();
  await expect(switcher(page)).toHaveAccessibleName(/Client: Northwind$/);
  await expect(page.getByText('No processes yet')).toBeVisible();

  await page.getByRole('banner').getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/signin$/);
  // The browser no longer holds which workspace was open (domain/site/storage.ts SIGN_OUT_FORGETS).
  expect(await page.evaluate(() => localStorage.getItem('avala.journey.workspace'))).toBeNull();

  // The next visit in this browser, signed in again, opens the first workspace in the list.
  await page.goto('/signin');
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(switcher(page)).toHaveAccessibleName(/Finance Operations$/);
  await page.goto('/processes');
  await expect(page.getByRole('link', { name: 'Vendor invoice processing' })).toBeVisible();
});

test('removed from the workspace they are in: the next page load opens one still theirs; removed from all, the first-run screen', async ({ page }) => {
  await signInAndCreateProcess(page);
  const processUrl = page.url();
  await page.goto('/processes');
  await addWorkspace(page, 'Client: Northwind');
  // Back in the first workspace, on its process.
  await page.goto(processUrl);
  await expect(switcher(page)).toHaveAccessibleName(/Finance Operations$/);

  await removeFrom(page, /Finance Operations/);
  await page.reload();
  // The process is not theirs to open any more, and the top bar is on the workspace they are still in.
  await expect(page.getByRole('alert')).toContainText('Process not found.');
  await expect(switcher(page)).toHaveAccessibleName(/Client: Northwind$/);
  await page.goto('/processes');
  await expect(page.getByRole('link', { name: 'Vendor invoice processing' })).toHaveCount(0);
  await switcher(page).click();
  const menu = page.getByTestId('workspace-menu');
  await expect(menu.getByRole('button', { name: /Client: Northwind/ })).toBeVisible();
  await expect(menu.getByRole('button', { name: /Finance Operations/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await removeFrom(page, /Client: Northwind/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Set up your organization' })).toBeVisible();
  await expect(switcher(page)).toHaveCount(0);
});
