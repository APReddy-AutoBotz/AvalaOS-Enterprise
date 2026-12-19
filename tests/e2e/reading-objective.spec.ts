// The reading looks for what the process is for (19 December 2026). The AI is stood in task by task
// (domain/extract/standInRun.ts): two made-up sources state the purpose, the merge part says it once, and assembly
// keeps the passages. It is offered as a change; once taken, The brief shows it "From the sources" with its quote, and
// the BRD's first requirement is it. An objective a person confirmed is not set against the sources.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const SOP = 'This procedure exists so that suppliers are paid accurately and on time.';
const CALL = 'The whole point is that suppliers get paid on time and correctly.';
const OBJECTIVE = 'suppliers are paid accurately and on time';
const TASKS = {
  source_facts: {
    'sop-1': { objectives: [{ text: SOP, segmentId: 'sop-1:1', excerpt: SOP }] },
    'call-1': { objectives: [{ text: CALL, segmentId: 'call-1:1', excerpt: CALL }] },
  },
  merge_facts_objective: { objective: [{ text: OBJECTIVE, members: ['G1', 'G2'] }] },
};

async function withSources(page: Page, objective: unknown) {
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [{ tasks: TASKS }] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ KEY, gold, objective, SOP, CALL }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const p = s.processes[0];
    s.revisions.find((r: { state: string }) => r.state === 'working').model = { ...gold, meta: { ...gold.meta, objective } };
    const row = (key: string, title: string, text: string) => ({
      id: `row-${key}`, key, title, fileName: `${key}.txt`, format: 'txt', kind: 'document', inferred: false, segmentCount: 1, warnings: [],
      createdAt: new Date().toISOString(), archived: false, processId: p.id,
      segments: [{ id: `${key}:1`, sourceId: key, kind: 'paragraph', text, locator: { section: '1' } }],
    });
    s.sources.push(row('sop-1', 'Invoice SOP (made up)', SOP), row('call-1', 'Kick-off call (made up)', CALL));
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, gold, objective, SOP, CALL });
  return processUrl;
}

test('an objective read from two sources: offered, then in The brief with its quote, and the BRD\'s first requirement', async ({ page }) => {
  test.setTimeout(120_000);
  const processUrl = await withSources(page, { value: null, status: 'unknown', sources: [] });
  await page.goto(`${processUrl}/sources`);
  await page.getByRole('button', { name: 'Read 2 sources' }).click();
  const review = page.getByTestId('change-review');
  const change = review.getByRole('listitem').filter({ hasText: 'Process objective' });
  await expect(change).toContainText(OBJECTIVE, { timeout: 20_000 });
  await expect(change.getByRole('checkbox')).toBeChecked();
  await review.getByRole('button', { name: /^Apply \d+ changes?$/ }).click();
  await expect(review).toHaveCount(0, { timeout: 20_000 });

  await page.goto(`${processUrl}/process`);
  const brief = page.getByTestId('brief-objective');
  await expect(brief).toContainText(OBJECTIVE);
  await expect(brief).toContainText('From the sources');
  await expect(brief).toContainText(`“${SOP}” (Invoice SOP (made up))`);

  await page.goto(`${processUrl}/documents`);
  await page.getByRole('tab', { name: /^BRD/ }).click();
  await expect(page.getByTestId('document').getByRole('row').filter({ hasText: 'BR-001' }).first()).toContainText(OBJECTIVE);
});

test('an objective a person confirmed: the reading offers no change to it, and it stays as typed', async ({ page }) => {
  test.setTimeout(120_000);
  const TYPED = 'Made up: pay every supplier on time, every time.';
  const processUrl = await withSources(page, { value: TYPED, status: 'user-confirmed', sources: [] });
  await page.goto(`${processUrl}/sources`);
  await page.getByRole('button', { name: 'Read 2 sources' }).click();
  const review = page.getByTestId('change-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review).not.toContainText('Process objective');
  const model = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model, KEY);
  expect(model.meta.objective.value).toBe(TYPED);
});
