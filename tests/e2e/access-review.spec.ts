import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { signInAndCreateProcess } from './helpers.ts';

// Settings → People, the access review for an admin (domain/people/accessReview.ts; kept open for the owner): people and
// their roles, who invited them and when, invitations not yet taken up, who can see a process, and the CSV. Made-up only.
const KEY = 'avala.journey.memory.v1';

test('an admin reviews who has access, who invited them, who can see a process, and downloads it by name', async ({ page }) => {
  await signInAndCreateProcess(page);
  // A colleague who joined by invitation, as the database records it: a member, and the trail's "invited" line.
  await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const ws = s.workspaces[0].id, at = '2026-12-01T09:00:00.000Z';
    s.people = s.people ?? {};
    const me = { userId: s.me.id, name: 'analyst', email: s.me.email, role: 'admin', job: null, canApprove: true, since: at };
    const ravi = { userId: 'a0000000-0000-4000-8000-000000000002', name: 'Ravi Made-up', email: 'ravi@made-up.example', role: 'editor', job: 'business_analyst', canApprove: false, since: '2026-12-02T09:00:00.000Z' };
    s.people[ws] = { members: [me, ravi], invites: [], audit: [{ id: 'x1', at: '2026-12-01T10:00:00.000Z', kind: 'invited', actor: 'analyst', subject: 'ravi@made-up.example', detail: 'Business analyst' }] };
    localStorage.setItem(KEY, JSON.stringify(s));
  }, KEY);
  await page.goto('/settings/people');
  const people = page.getByTestId('people');
  await people.getByLabel('Work email').fill('lee@made-up.example');
  await people.getByLabel('Role for the new person').selectOption({ label: 'Viewer' });
  await people.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByTestId('invites')).toContainText('lee@made-up.example');
  await page.reload();

  const review = page.getByTestId('access-review');
  await expect(review.getByRole('heading', { name: 'Access review' })).toBeVisible();
  const table = review.getByTestId('access-review-people');
  await expect(table).toContainText('Ravi Made-up');
  await expect(table).toContainText('Business analyst');
  await expect(table).toContainText('Invited on 1 December 2026 by analyst');
  await expect(table).toContainText('No invitation recorded');
  await expect(table).not.toContainText('ravi@made-up.example');
  // The table's box scrolls on a phone; the keyboard reaches it too (the walk of every screen, 13 December 2026).
  await expect(review.getByRole('region', { name: 'People and their roles' })).toHaveAttribute('tabindex', '0');
  await expect(review.getByTestId('access-review-pending')).toContainText('lee@made-up.example');
  await expect(review.getByTestId('access-review-pending')).toContainText('Viewer');

  await review.getByLabel('Process').selectOption({ label: 'Vendor invoice processing (Finance Operations)' });
  const who = review.getByTestId('access-review-who-can-see');
  await expect(who.locator('li')).toHaveCount(2);
  await expect(who).toContainText('Ravi Made-up');
  await expect(review).toContainText('Nobody outside Finance Operations can see it in Avala OS.');

  const [file] = await Promise.all([page.waitForEvent('download'), review.getByRole('button', { name: 'Download the access review (CSV)' }).click()]);
  expect(file.suggestedFilename()).toMatch(/access review \d{4}-\d{2}-\d{2}\.csv$/);
  const text = fs.readFileSync((await file.path())!, 'utf8');
  expect(text).toContain('Person,Workspace,Role,Can approve,Member since,Invited on,Invited by,Status');
  expect(text).toContain('Ravi Made-up,Finance Operations,Business analyst');
  expect(text).not.toContain('ravi@made-up.example');
  expect(text).toContain('lee@made-up.example,Finance Operations,Viewer');
});

test('an editor is not shown the access review', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.evaluate(KEY => { const s = JSON.parse(localStorage.getItem(KEY)!); s.workspaces[0].role = 'editor'; localStorage.setItem(KEY, JSON.stringify(s)); }, KEY);
  await page.goto('/settings/people');
  await expect(page.getByTestId('people')).toBeVisible();
  await expect(page.getByTestId('access-review')).toHaveCount(0);
});
