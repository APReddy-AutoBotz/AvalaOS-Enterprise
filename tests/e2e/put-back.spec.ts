// Put a process back as it was before a change, from History (night plan 3 of 13 December 2026, third chat, task 2;
// kept open for the owner). A step deleted on the Process stage is put back from History: the window says first what
// will change, the step comes back whole (its description and applications, not bare), History reads the put-back in
// order, and the put-back can itself be put back. The rules: domain/processModel/putBack.test.ts. Made-up edits on the
// invoice sample.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const saved = (page: Page) => expect(page.getByTestId('save-state')).toHaveText('All changes saved');
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model, KEY);

test('a deleted step put back from History comes back whole, said first, and the put-back can be put back', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByRole('tab', { name: /^Steps/ })).toBeVisible();
  // The sample, saved as the draft's first edit, as every change is kept: with its patch.
  const patch = Object.keys(gold).map(k => ({ op: 'add', path: `/${k}`, value: gold[k] }));
  await page.evaluate(({ gold, patch, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const rev = s.revisions.find((r: { state: string }) => r.state === 'working');
    rev.model = gold;
    rev.seq = 1;
    s.edits.push({ processId: rev.processId, revisionId: rev.id, seq: 1, origin: 'import', summary: 'Made-up: the invoice sample', createdAt: new Date().toISOString(), operations: patch.length, patch });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, patch, KEY });
  await page.reload();
  const vendor = gold.steps.find((s: { name: string }) => s.name === 'Validate vendor');

  // The step deleted on the Process stage.
  await page.getByRole('button', { name: 'Delete step "Validate vendor"' }).click();
  await page.getByRole('button', { name: 'Delete step "Validate vendor"?' }).click();
  await saved(page);
  expect((await working(page)).steps.some((s: { id: string }) => s.id === vendor.id)).toBe(false);

  // History: put back as it was before the deletion. What will change is said first.
  await page.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  const deletion = history.getByTestId('history-edit').filter({ hasText: 'Deleted "Validate vendor"' });
  await deletion.getByRole('button', { name: 'Put the process back as it was before this change' }).click();
  const window = history.getByTestId('put-back');
  await expect(window).toContainText('This makes one more change to the working draft. The approved version is not touched');
  await expect(window.getByTestId('put-back-lines')).toContainText('Brings back the step "Validate vendor"');
  await window.getByRole('button', { name: 'Put it back' }).click();
  await expect(history.getByTestId('put-back-done')).toContainText('Put back:');
  await expect(history.getByTestId('history-edit').last()).toContainText(/^Put back as it was before edit \d+ of revision 1/);

  // The step is back whole: its description, applications and role, as before.
  expect((await working(page)).steps.find((s: { id: string }) => s.id === vendor.id)).toEqual(vendor);

  // The put-back put back: the step goes again.
  const putBackRow = history.getByTestId('history-edit').filter({ hasText: /Put back as it was before edit \d+ of revision 1/ });
  await putBackRow.getByRole('button', { name: 'Put the process back as it was before this change' }).click();
  await expect(history.getByTestId('put-back-lines')).toContainText('Takes out the step "Validate vendor"');
  await history.getByTestId('put-back').getByRole('button', { name: 'Put it back' }).click();
  await expect(history.getByTestId('history-edit').filter({ hasText: /Put back as it was before edit \d+ of revision 1/ })).toHaveCount(2);
  expect((await working(page)).steps.some((s: { id: string }) => s.id === vendor.id)).toBe(false);
});

test('a viewer reads History but is not offered the put-back', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByRole('tab', { name: /^Steps/ })).toBeVisible();
  await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const rev = s.revisions.find((r: { state: string }) => r.state === 'working');
    rev.seq = 1;
    s.edits.push({ processId: rev.processId, revisionId: rev.id, seq: 1, origin: 'user', summary: 'Made-up: an edit', createdAt: new Date().toISOString(), operations: 1, patch: [{ op: 'replace', path: '/meta/name', value: 'Made-up: renamed' }] });
    for (const w of s.workspaces) w.role = 'viewer';
    localStorage.setItem(KEY, JSON.stringify(s));
  }, KEY);
  await page.reload();
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('dialog', { name: 'History' }).getByTestId('history-edit')).toContainText('Made-up: an edit');
  await expect(page.getByRole('button', { name: 'Put the process back as it was before this change' })).toHaveCount(0);
});
