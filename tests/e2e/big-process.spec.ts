// A big process on the third chat's screens (round 2 of the night of 11 to 12 December 2026, block 1): 150 steps, 15
// roles, 20 decisions, 60 rules, 40 exceptions and 40 sources (domain/docs/bigModel.ts, made up), with 400 work items
// and 2,000 edits in History. Each screen is timed from the action to what the person waits for, and must stay within
// its limit; the Word file is downloaded and its size and map pictures counted. The times are written to the test's
// annotations, so the run's report shows them.
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { BIG, bigModel, bigSources } from '../../domain/docs/bigModel.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { emptyDecisions } from '../../domain/assess/decisions.ts';
import { deriveRequirements } from '../../domain/requirements/derive.ts';
import { reconcile } from '../../domain/requirements/register.ts';
import { deriveProposals } from '../../domain/workitems/derive.ts';

const KEY = 'avala.journey.memory.v1';
const model = bigModel();
const EDITS = 2_000, ITEMS = 400;
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
/** The limits, in milliseconds, on the CI runner (a slower machine than a person's laptop). */
const LIMIT = { documents: 8_000, word: 20_000, evidence: 8_000, map: 6_000, workItems: 10_000, history: 8_000 };
/** The Word file of the PDD, with its maps a page at a time, stays under this many bytes. */
const WORD_MAX = 6_000_000;

/** The derived work items as the Work items stage stores them, then items a person added, 400 in all. */
function items() {
  const assessment = assessProcess(model);
  const requirements = reconcile(deriveRequirements(model, assessment), []).requirements;
  const drafts = deriveProposals({ model, assessment, decisions: emptyDecisions(), sources: bigSources(), requirements, revision: { label: 'r', state: 'working', date: 'd' } }, []).proposals;
  return [
    ...drafts.map((p, i) => ({ ...p, state: 'proposed', rejectedReason: null, edited: false, order: i, workItemId: null, baseHash: null })),
    ...Array.from({ length: ITEMS - drafts.length }, (_, i) => ({ key: `user:${i + 1}`, type: 'task', parentKey: null, title: `Made-up item added by a person ${i + 1}`, description: '', acceptance: [], stepIds: [], requirements: [], state: 'proposed', rejectedReason: null, edited: true, order: drafts.length + i, workItemId: null, baseHash: null })),
  ];
}

async function bigProcess(page: Page) {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ model, KEY, sources, edits, proposals }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const w = s.revisions.find((r: { state: string }) => r.state === 'working');
    w.model = model;
    w.seq = edits;
    const at = new Date().toISOString();
    for (const [i, src] of sources.entries()) {
      s.sources.push({ id: `src-${i + 1}`, processId: w.processId, key: src.key, title: src.title, fileName: '', format: 'txt', kind: 'Made up', inferred: false, segmentCount: 6, warnings: [], createdAt: at, archived: false,
        segments: Array.from({ length: 6 }, (_, j) => ({ id: `${src.key}:${j + 1}`, sourceId: src.key, kind: 'paragraph', text: `Made-up passage ${j + 1} of ${src.title}.`, locator: { lineStart: j + 1 } })) });
    }
    for (let i = 1; i <= edits; i++) s.edits.push({ processId: w.processId, revisionId: w.id, seq: i, origin: 'user', summary: `Made-up edit ${i}`, createdAt: at, operations: 1 });
    s.proposals ??= {};
    s.proposals[w.processId] = proposals.map((p: Record<string, unknown>) => ({ ...p, updatedAt: at }));
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model, KEY, sources: bigSources(), edits: EDITS, proposals: items() });
  await page.reload();
  return processUrl;
}

/** How long `wait` takes after `act`, noted on the test. */
async function timed(name: string, act: () => Promise<unknown>, wait: () => Promise<unknown>): Promise<number> {
  const t0 = Date.now();
  await act();
  await wait();
  const ms = Date.now() - t0;
  test.info().annotations.push({ type: 'timing', description: `${name}: ${ms} ms` });
  console.log(`big process: ${name} ${ms} ms`);
  return ms;
}

test('a process of 150 steps, 15 roles, 60 rules and 40 exceptions: Documents, the Word file, the evidence pack, Flows, 400 work items and 2,000 edits in History, each within its limit', async ({ page }) => {
  test.setTimeout(300_000);
  await bigProcess(page);
  const doc = page.getByTestId('document');

  expect(await timed('Documents, the PDD', () => stage(page, 'Documents'), () => expect(doc.getByTestId('doc-section').first()).toBeVisible({ timeout: 60_000 }))).toBeLessThan(LIMIT.documents);
  await expect(doc).toContainText(model.steps.at(-1)!.name);
  await expect(doc).toContainText(model.exceptions.at(-1)!.name);

  // The Word file: its maps are cut a page at a time (domain/docs/figureSlices.ts), so there are several pictures.
  let word = '';
  expect(await timed('the PDD as a Word file', async () => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'Download Word' }).click()]);
    word = (await d.path())!;
  }, async () => undefined)).toBeLessThan(LIMIT.word);
  const bytes = readFileSync(word);
  const pictures = new Set(bytes.toString('latin1').match(/word\/media\/[\w.-]+\.png/g) ?? []).size;
  test.info().annotations.push({ type: 'size', description: `PDD Word file: ${Math.round(bytes.length / 1024)} KB, ${pictures} map pictures` });
  console.log(`big process: Word ${bytes.length} bytes, ${pictures} pictures`);
  expect(bytes.length).toBeLessThan(WORD_MAX);
  expect(pictures).toBeGreaterThan(1);

  expect(await timed('the evidence pack', () => page.getByRole('tab', { name: /^Evidence pack/ }).click(), () => expect(page.locator('section#s-10')).toBeVisible({ timeout: 60_000 }))).toBeLessThan(LIMIT.evidence);
  await expect(page.locator('section#s-2')).toContainText(bigSources().at(-1)!.title);

  const map = page.getByTestId('flow-map');
  expect(await timed('Flows, the map', () => stage(page, 'Flows'), () => expect(map.locator('svg')).toBeVisible({ timeout: 60_000 }))).toBeLessThan(LIMIT.map);
  // Fifteen roles: drawn as a simple flow, every step on it.
  await expect(map).toHaveAttribute('data-shape', 'simple');
  await expect(map.locator('svg rect[rx="9"]')).toHaveCount(BIG.steps);

  const list = page.getByTestId('work-items');
  expect(await timed('Work items, 400 items', () => stage(page, 'Work items'), () => expect(list.getByTestId('proposal')).toHaveCount(ITEMS, { timeout: 60_000 }))).toBeLessThan(LIMIT.workItems);

  expect(await timed('History, 2,000 edits', () => page.getByRole('button', { name: 'History', exact: true }).click(), () => expect(page.getByRole('dialog', { name: 'History' })).toContainText(`Made-up edit ${EDITS}`, { timeout: 60_000 }))).toBeLessThan(LIMIT.history);
  await expect(page.getByRole('dialog', { name: 'History' }).getByText('Made-up edit 1', { exact: true })).toBeVisible();
});
