import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

// The audit trail, complete (migration audit_complete; the in-browser store writes the same lines): changes saved in
// Settings show on People's audit trail, by the admin's name, each once. Made-up content only.
test('changes saved in Settings show in the audit trail', async ({ page }) => {
  await signInAndCreateProcess(page);

  await page.goto('/settings/applications');
  await page.getByRole('button', { name: 'Add an application' }).click();
  const form = page.getByRole('form', { name: 'New application' });
  await form.getByLabel('Name', { exact: true }).fill('Made-up ERP');
  await form.getByRole('button', { name: 'Add application' }).click();
  await expect(page.getByRole('form', { name: 'New application' })).toHaveCount(0);

  await page.goto('/settings/ai');
  const keep = page.getByTestId('keep-from-ai');
  await keep.getByRole('switch').click();
  await expect(keep.getByRole('switch')).toHaveAttribute('aria-checked', 'true');

  await page.goto('/settings/people');
  await page.getByTestId('people').getByRole('button', { name: 'Show' }).click();
  const audit = page.getByTestId('audit');
  await expect(audit).toContainText('analyst added the application Made-up ERP');
  await expect(audit).toContainText('analyst switched on keeping what people type, say or note away from the AI');
  await expect(audit.getByText('added the application Made-up ERP')).toHaveCount(1);
});
