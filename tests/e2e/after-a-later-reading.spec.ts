// Everything a person said or confirmed survives a later reading, on the screens (second chat, block 3 of the evening of
// 12 December 2026). The process holds the sample after a person's work on it (`domain/extract/fixtures/afterReading.ts`,
// walked rule by rule in domain/extract/afterLaterReading.test.ts), and, kept apart from the model, the people's choices
// of approach for a step, the rate, the costs and the map's shape. It is approved as version 1; then a source is read
// on the Sources stage and its review applied as ticked. Discovery's update applies its reading through the same review.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { LATER_FIELDS, withLaterEdits } from '../../domain/extract/fixtures/afterReading.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8')) as ProcessModel;
const CALL = 'eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt';
// Waiting for a decision (marked to do in the domain walk): left out here.
const FIELDS = LATER_FIELDS.filter(f => !f.decision);
const before = withLaterEdits(gold, FIELDS.flatMap(f => f.edits));
// The later reading brings one more rule, so its review has a change to apply whatever the person did.
const reading = (() => {
  const m = structuredClone(gold);
  m.rules.push({ ...structuredClone(m.rules[0]!), id: 'r-made-up', name: 'Made-up: invoices over 50,000 need a second approver', condition: 'The invoice total is over 50,000', action: 'A second approver approves it' });
  return m;
})();
// Kept apart from the model: a person's choice of approach for a step, the rate, the costs and the map's shape.
const AT = '2026-12-12T15:30:00.000Z';
const DECISIONS = {
  overrides: { 's-post': { stepId: 's-post', approach: 'api', rationale: 'Made-up: the supplier invoice API is coming in January.', by: 'Made-up AP Manager', at: AT } },
  rate: { amount: 40, currency: 'EUR', enteredBy: 'Made-up AP Manager' },
  costs: { build: 30000, running: 4000, enteredBy: 'Made-up AP Manager' },
  map: { shape: 'simple', by: 'Made-up AP Manager', at: AT },
};

const store = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);

test('a later reading, applied as ticked, keeps everything a person said, their choices, the map\'s shape and the approved version', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [reading] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ before, DECISIONS, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const working = s.revisions.find((r: { state: string }) => r.state === 'working');
    working.model = before;
    (s.assessments ??= []).push({ processId: working.processId, revisionId: working.id, decisions: DECISIONS, result: null, updatedAt: new Date().toISOString() });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { before, DECISIONS, KEY });

  // Approved as version 1.
  await page.goto(`${processUrl}/process`);
  await page.getByTestId('approve').click();
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1');
  const approved = await store(page);
  const approvedRevision = JSON.stringify(approved.revisions.find((r: { state: string }) => r.state === 'approved'));

  // A source read, and its review applied as ticked.
  await page.goto(`${processUrl}/sources`);
  await page.getByLabel('Upload source files').setInputFiles([CALL]);
  await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  const apply = page.getByTestId('change-review').getByRole('button', { name: /^Apply \d+ changes?$/ });
  await expect(apply).toBeEnabled({ timeout: 30_000 });
  await apply.click();
  await expect.poll(async () => ((await store(page)).revisions as { state: string }[]).some(r => r.state === 'working'), { timeout: 20_000 }).toBe(true);
  await expect(page.getByText(/model is invalid/)).toHaveCount(0);

  const after = await store(page);
  const working = after.revisions.find((r: { state: string }) => r.state === 'working').model as ProcessModel;
  // The reading's own change is in.
  expect(working.rules.some(r => r.name.startsWith('Made-up: invoices over 50,000'))).toBe(true);
  // Everything a person said or confirmed in the model.
  for (const f of FIELDS) expect(f.kept(working), f.name).toEqual(f.kept(before));
  // The approved version as it was, and the choices and the map's shape as they were.
  expect(JSON.stringify(after.revisions.find((r: { state: string }) => r.state === 'approved'))).toBe(approvedRevision);
  const decisions = after.assessments.filter((a: { processId: string }) => a.processId === approved.revisions[0].processId).at(-1).decisions;
  expect(decisions).toMatchObject(DECISIONS);
  await page.goto(`${processUrl}/process`);
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1 · unapproved changes');
});
