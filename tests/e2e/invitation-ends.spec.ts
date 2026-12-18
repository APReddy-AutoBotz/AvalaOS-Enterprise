// An invitation ends 14 days after it was sent: the admin's line on People, before and after. The database's side
// (who may sign up, what sending it again does) is in supabase/tests/invite_ends.sql.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';

test('People says when an invitation ends, and once ended that it can be sent again', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/people');
  const people = page.getByTestId('people');
  for (const email of ['open@example.test', 'ended@example.test']) {
    await people.getByLabel('Work email').fill(email);
    await people.getByRole('button', { name: 'Add person' }).click();
    await expect(page.getByTestId('invites')).toContainText(email);
  }
  // One was sent 15 days ago.
  await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    for (const i of s.people[s.workspaces[0].id].invites) if (i.email === 'ended@example.test') i.at = new Date(Date.now() - 15 * 86_400_000).toISOString();
    localStorage.setItem(KEY, JSON.stringify(s));
  }, KEY);
  await page.reload();
  const row = (email: string) => page.getByTestId('invites').getByRole('listitem').filter({ hasText: email });
  await expect(row('open@example.test')).toContainText(/Sent (just now|\d+ min ago)\. Ends /);
  await expect(row('ended@example.test')).toContainText(/Ended .+\. They cannot sign up with it\. Send it again to give them 14 more days\./);
  await expect(row('ended@example.test').getByRole('button', { name: 'Email the invitation to ended@example.test again' })).toBeVisible();

  // Adding the same address again starts its 14 days again.
  await people.getByLabel('Work email').fill('ended@example.test');
  await people.getByRole('button', { name: 'Add person' }).click();
  await expect(row('ended@example.test')).toContainText(/Sent (just now|\d+ min ago)\. Ends /);
});
