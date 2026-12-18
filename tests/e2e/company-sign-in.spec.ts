// Company sign-in (single sign-on with SAML), the screens, with Supabase's company sign-in stood in
// (window.__avalaCompanySignIn, journey/store/standIns.ts), as two-step sign-in's were (#421). The database's rules are
// supabase/tests/company_sign_in.sql; the words are domain/site/companySignIn.ts.
import { test, expect, type Page } from '@playwright/test';
import { openSettings, shot, signOut } from './helpers.ts';

type StandIn = { domains: string[]; required?: boolean; secondStep?: boolean; refuse?: boolean; people?: { name: string; email: string; signIn: string; companyAccount?: boolean }[] };
const standIn = (page: Page, c: StandIn) => page.addInitScript(x => { (window as unknown as { __avalaCompanySignIn: unknown }).__avalaCompanySignIn = x; }, c);

async function signInWithCompany(page: Page, email: string) {
  await page.getByRole('button', { name: 'Sign in with your company account' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in with your company account' })).toBeVisible();
  await page.getByLabel('Work email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
}
async function createOrganization(page: Page) {
  await expect(page.getByRole('heading', { name: 'Set up your organization' })).toBeVisible();
  await page.getByLabel('Organization').fill('Acme Made-up');
  await page.getByLabel('First workspace').fill('Finance Operations');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('button', { name: /^Workspace: Acme Made-up/ })).toBeVisible();
}

test('without company sign-in switched on, the sign-in page is as before', async ({ page }) => {
  await page.goto('/signin');
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with your company account' })).toHaveCount(0);
});

test('signing in with the company account: a domain nobody set up is said, one that is set up signs in, and Settings says how', async ({ page }) => {
  await standIn(page, { domains: ['acme-made-up.test'] });
  await page.goto('/processes');
  await expect(page).toHaveURL(/\/signin$/);

  // A domain with no company sign-in is said in plain words, and the other ways stay one click away.
  await signInWithCompany(page, 'meera@other-made-up.test');
  await expect(page.getByRole('alert')).toContainText('other-made-up.test does not sign in to Avala OS with a company account');
  await shot(page, '90-company-sign-in');
  await page.getByLabel('Work email').fill('meera@acme-made-up.test');
  await page.getByRole('button', { name: 'Continue' }).click();
  await createOrganization(page);

  await openSettings(page, 'Your name');
  const how = page.getByTestId('how-you-sign-in');
  await expect(how).toContainText('You signed in with your company account.');
  await expect(how).toContainText('Acme Made-up can use its company account (acme-made-up.test). Your password still works.');

  // Optional company sign-in: People names it, and how each person signs in, with no "Not moved yet".
  await openSettings(page, 'People');
  await expect(page.getByTestId('company-sign-in-line')).toContainText('Acme Made-up can sign in with its company account (acme-made-up.test). A password still works.');
  await expect(page.getByTestId('people-list')).toContainText('Signs in with your company account');
  await expect(page.getByTestId('people-list')).not.toContainText('Not moved yet');

  // The way back to the other ways.
  await signOut(page);
  await page.getByRole('button', { name: 'Sign in with your company account' }).click();
  await page.getByRole('button', { name: 'Sign in another way' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('someone of the company with no invitation is refused with the plan\'s line', async ({ page }) => {
  await standIn(page, { domains: ['acme-made-up.test'], refuse: true });
  await page.goto('/signin');
  await signInWithCompany(page, 'stranger@acme-made-up.test');
  await expect(page.getByRole('alert')).toContainText('Ask an admin of your workspace to invite you.');
  await expect(page.getByRole('heading', { name: 'Sign in with your company account' })).toBeVisible();
});

test('required: People marks who is not moved yet, an admin moves a person to their company account, and the audit trail says so', async ({ page }) => {
  await standIn(page, {
    domains: ['acme-made-up.test'], required: true,
    people: [
      { name: 'Meera Made-up', email: 'meera@acme-made-up.test', signIn: 'password', companyAccount: true },
      { name: 'Ravi Made-up', email: 'ravi@acme-made-up.test', signIn: 'password', companyAccount: false },
      { name: 'Asha Made-up', email: 'asha@acme-made-up.test', signIn: 'company' },
    ],
  });
  await page.goto('/signin');
  await signInWithCompany(page, 'analyst@acme-made-up.test');
  await createOrganization(page);

  await openSettings(page, 'People');
  await expect(page.getByTestId('company-sign-in-line')).toContainText('Acme Made-up signs in with its company account (acme-made-up.test). Only a sign-in through it reaches this workspace.');
  const list = page.getByTestId('people-list');
  const row = (name: string) => list.getByRole('listitem').filter({ hasText: name });
  await expect(row('Meera Made-up')).toContainText('Signs in with a password');
  await expect(row('Meera Made-up')).toContainText('Not moved yet');
  await expect(row('Asha Made-up')).toContainText('Signs in with your company account');
  await expect(row('Asha Made-up')).not.toContainText('Not moved yet');
  // Ravi has no company account yet: nothing to move him to.
  await expect(row('Ravi Made-up')).toContainText('Not moved yet');
  await expect(page.getByRole('button', { name: 'Move Ravi Made-up to company sign-in' })).toHaveCount(0);
  await shot(page, '91-people-company-sign-in');

  page.once('dialog', d => { expect(d.message()).toContain('Move Meera Made-up to their company account?'); void d.accept(); });
  await page.getByRole('button', { name: 'Move Meera Made-up to company sign-in' }).click();
  await expect(page.getByTestId('moved')).toHaveText('Meera Made-up now signs in with their company account, in 1 workspace.');
  await expect(row('Meera Made-up')).toContainText('Signs in with your company account');
  await expect(row('Meera Made-up')).not.toContainText('Not moved yet');
  await expect(page.getByRole('button', { name: 'Move Meera Made-up to company sign-in' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByTestId('audit')).toContainText('moved Meera Made-up from a password to their company account');

  await openSettings(page, 'Your name');
  await expect(page.getByTestId('how-you-sign-in')).toContainText('Acme Made-up requires its company account. Your password is not needed for it: your company’s sign-in covers it.');
});

test('required: a password sign-in reaches none of its workspaces, and the line above the page says why and how', async ({ page }) => {
  await standIn(page, { domains: ['acme-made-up.test'], required: true, secondStep: true });
  await page.goto('/signin');
  await signInWithCompany(page, 'analyst@acme-made-up.test');
  await createOrganization(page);
  await expect(page.getByTestId('company-sign-in-notice')).toHaveCount(0);
  await openSettings(page, 'Your name');
  await expect(page.getByTestId('how-you-sign-in')).toContainText('Your password and an authenticator app are not needed for it');

  await signOut(page);
  await page.getByLabel('Email').fill('analyst@acme-made-up.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const notice = page.getByTestId('company-sign-in-notice');
  await expect(notice).toContainText('Acme Made-up signs in with its company account, so its workspaces are not shown. Sign out, then choose “Sign in with your company account”.');
  // Its workspace is not offered.
  await expect(page.getByRole('heading', { name: 'Set up your organization' })).toBeVisible();
  await notice.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in with your company account' })).toBeVisible();
});
