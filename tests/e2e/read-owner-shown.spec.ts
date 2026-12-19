// An owner read from the sources, and how it shows (overnight plan of 18 December 2026, third chat, item 3). The
// reading is stood in with the process it gives; the owner is stated in one made-up source. It is offered as a change,
// and once taken, The brief shows it "From the sources" with its quote, and the PDD names it in "Key contacts" and in
// the process's own table. Every name is made up.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const OWNER = 'Made-up Meera Iyer, Manager - Accounts Payable';
const PASSAGE = `Process owner: ${OWNER}.`;
const read = { ...gold, meta: { ...gold.meta, owner: { value: OWNER, status: 'stated', sources: [{ sourceId: 'sop-1', locator: { heading: 'Document control' }, excerpt: PASSAGE }] } } };

test('an owner read from the sources: offered as a change, then in The brief with its quote and in the PDD', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [read] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ KEY, gold, PASSAGE }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const p = s.processes[0];
    s.revisions.find((r: { state: string }) => r.state === 'working').model = { ...gold, meta: { ...gold.meta, owner: { value: null, status: 'unknown', sources: [] } } };
    s.sources.push({ id: 'row-sop-1', key: 'sop-1', title: 'Invoice SOP (made up)', fileName: 'sop-1.txt', format: 'txt', kind: 'document', inferred: false, segmentCount: 1, warnings: [],
      createdAt: new Date().toISOString(), archived: false, processId: p.id,
      segments: [{ id: 'sop-1:1', sourceId: 'sop-1', kind: 'paragraph', text: PASSAGE, locator: { heading: 'Document control' } }] });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, gold, PASSAGE });

  // Before: not stated.
  const brief = page.getByTestId('brief-owner');
  await page.reload();
  await expect(brief).toContainText('Not stated yet.');

  await page.goto(`${processUrl}/sources`);
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  const review = page.getByTestId('change-review');
  const change = review.getByRole('listitem').filter({ hasText: 'Process owner' });
  await expect(change).toContainText(OWNER, { timeout: 20_000 });
  await expect(change.getByRole('checkbox')).toBeChecked();
  await review.getByRole('button', { name: 'Apply 1 change' }).click();
  await expect(review).toHaveCount(0, { timeout: 20_000 });

  await page.goto(`${processUrl}/process`);
  await expect(brief).toContainText(OWNER);
  await expect(brief).toContainText('From the sources');
  await expect(brief).toContainText(`“${PASSAGE}” (Invoice SOP (made up))`);

  await page.goto(`${processUrl}/documents`);
  await page.getByRole('tab', { name: /^PDD/ }).click();
  const doc = page.getByTestId('document');
  await expect(doc.getByRole('row').filter({ hasText: `Process owner: ${OWNER}` })).toContainText('Owner');
  await expect(doc.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Owner', exact: true }) }).first()).toContainText(OWNER);
});
