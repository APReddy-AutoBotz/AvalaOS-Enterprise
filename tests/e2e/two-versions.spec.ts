// A process through two approved versions (second chat, block 3 of the night of 12 to 13 December 2026), the AI stood
// in for. The sample's process is confirmed to the board and approved as version 1; then a person renames a step by
// hand, and a later reading brings a rule that was not there; it is approved as version 2. What History, each
// document, the evidence pack and the board's "Upstream changed" say of each version is checked, and version 1's
// documents still read as approved. Approving itself is checked in versions.spec.ts on a small process.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8')) as ProcessModel;
const CALL = 'eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt';
const OLD_NAME = 'Log invoice';
const NEW_NAME = 'Register invoice';
const RULE = 'Made-up: invoices over 50,000 need a second approver';
const REASON = 'Step renamed and the second approver rule added';
const reading = (() => {
  const m = structuredClone(gold);
  m.rules.push({ ...structuredClone(m.rules[0]!), id: 'r-made-up', name: RULE, condition: 'The invoice total is over 50,000', action: 'A second approver approves it' });
  return m;
})();
// Each document a version keeps, and whether it names the steps and the rules (read from the documents the sample builds).
const DOCS: [RegExp, boolean, boolean][] = [[/^BRD/, false, true], [/^PDD/, true, true], [/^FRD/, true, true], [/^SDD/, true, true], [/^Test/, true, false]];
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const status = (page: Page) => page.getByTestId('revision-status');

test('two approved versions: what History, the documents, the evidence pack and the board say of each, and version 1 as approved', async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [reading] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });

  // The documents first (they keep the requirements), then every proposal confirmed to a new project.
  await page.goto(`${processUrl}/documents`);
  await expect(page.getByTestId('document')).toContainText(OLD_NAME, { timeout: 30_000 });
  await stage(page, 'Work items');
  const items = page.getByTestId('work-items');
  await items.getByRole('button', { name: 'Select all' }).click();
  const panel = page.getByTestId('confirm-panel');
  const selected = Number((await panel.textContent())!.match(/(\d+) selected/)![1]);
  await panel.getByLabel('New project name').fill('Made-up AP automation');
  await panel.getByRole('button', { name: `Confirm ${selected} to the board` }).click();
  await expect(panel.getByRole('status')).toContainText(`${selected} items added to the board`);

  // Version 1.
  await page.getByTestId('approve').click();
  await expect(status(page)).toHaveText('Approved version 1');

  // A person renames a step by hand.
  await stage(page, 'Process');
  await page.getByRole('tab', { name: /^Steps/ }).click();
  const names = page.getByLabel(/^Name of step \d+$/);
  const at = (await names.evaluateAll(els => els.map(e => (e as HTMLTextAreaElement).value))).indexOf(OLD_NAME);
  expect(at).toBeGreaterThanOrEqual(0);
  await names.nth(at).fill(NEW_NAME);
  await names.nth(at).press('Enter');
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
  await expect(status(page)).toHaveText('Approved version 1 · unapproved changes');

  // A later reading brings a rule; its review is applied as ticked.
  await stage(page, 'Sources');
  await page.getByLabel('Upload source files').setInputFiles([CALL]);
  await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  const apply = page.getByTestId('change-review').getByRole('button', { name: /^Apply \d+ changes?$/ });
  await expect(apply).toBeEnabled({ timeout: 30_000 });
  await apply.click();
  await expect(page.getByTestId('change-review')).toHaveCount(0, { timeout: 20_000 });

  // The documents: the draft holds both changes, says it differs from version 1, and marks what changed.
  await stage(page, 'Documents');
  const line = page.getByTestId('version-line');
  await expect(line).toContainText('You are looking at the working draft', { timeout: 30_000 });
  await expect(line).toContainText(/sections? reads? differently\. Approve again to make (it|them) version 2\./);
  await page.getByRole('tab', { name: /^PDD/ }).click();
  const doc = page.getByTestId('document');
  await expect(doc).toContainText(NEW_NAME);
  await expect(doc).toContainText(RULE);
  await expect(doc.getByTestId('chip-changed').first()).toHaveText('Changed since version 1');

  // The board: the item whose requirement named the step says its source changed.
  await page.getByRole('link', { name: 'Delivery board' }).click();
  await expect(page.getByText('Upstream changed').first()).toBeVisible({ timeout: 20_000 });

  // Version 2, with what changed listed and a reason.
  await page.goto(`${processUrl}/documents`);
  await page.getByTestId('approve').click();
  const dialog = page.getByTestId('approve-dialog');
  await expect(dialog.getByRole('heading', { name: 'Approve version 2' })).toBeVisible();
  await expect(dialog.getByTestId('approve-changes')).toContainText(/PDD: .+ changed/);
  await dialog.getByTestId('approve-reason').fill(REASON);
  await dialog.getByTestId('approve-confirm').click();
  await expect(status(page)).toHaveText('Approved version 2');

  // The versions: version 1 reads as it was approved, version 2 holds both changes.
  await stage(page, 'Documents');
  await page.getByTestId('versions').getByRole('button', { name: 'Approved versions (2)' }).click();
  const rows = page.getByTestId('version-row');
  await expect(rows.nth(0).getByTestId('version-reason')).toHaveText(REASON);
  await expect(rows.nth(1).getByTestId('version-reason')).toHaveText('The first approved version.');
  await rows.nth(1).getByTestId('version-open').click();
  const kept = page.getByTestId('kept-version');
  await expect(kept).toHaveAttribute('data-number', '1');
  // Each document of version 1: the step as it was named then, and no rule from the later reading. The BRD names no
  // step; the test pack names steps, not rules.
  const keptDoc = kept.getByTestId('document');
  for (const [tab, step, rule] of DOCS) {
    await kept.getByRole('tab', { name: tab }).click();
    if (step) { await expect(keptDoc).toContainText(OLD_NAME); await expect(keptDoc).not.toContainText(NEW_NAME); }
    if (rule) await expect(keptDoc).not.toContainText(RULE);
  }
  await page.getByTestId('version-back').click();
  // Each document of version 2: the step renamed and the rule.
  await page.getByTestId('version-row').nth(0).getByTestId('version-open').click();
  for (const [tab, step, rule] of DOCS) {
    await kept.getByRole('tab', { name: tab }).click();
    if (step) await expect(keptDoc).toContainText(NEW_NAME);
    if (rule) await expect(keptDoc).toContainText(RULE);
  }
  // Version 2's evidence pack lists both versions, each with its reason.
  await page.getByTestId('kept-version').getByRole('tab', { name: /Evidence pack/ }).click();
  const pack = page.getByTestId('kept-version').getByTestId('document');
  await expect(pack).toContainText(/Approved version 2, approved by .+ on/);
  await expect(pack).toContainText(REASON);
  await expect(pack).toContainText('The first approved version.');
  await page.getByTestId('version-back').click();

  // History: each version kept on its revision; the hand edit and the reading among the edits.
  await page.getByRole('button', { name: 'History' }).click();
  const history = page.getByTestId('history');
  await expect(history.getByTestId('history-kept-as')).toHaveText(['Kept as approved version 2', 'Kept as approved version 1'].map(t => new RegExp(t)));
  await expect(history).toContainText(`Changed the name of "${OLD_NAME}"`);
  await expect(history).toContainText(/Extraction: \d+ changes? applied/);
});
