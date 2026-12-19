// A large process on the third chat's screens (overnight plan, round 2, item 7): 150 steps, 400 answered questions and
// 40 sources (domain/docs/largeModel.ts), with 400 edits in History. Each screen is timed from the action to what the
// person waits for, and must stay within its limit: the documents, the evidence pack, the maps and the flow editor,
// and History. The times are written to the test's annotations, so the run's report shows them.
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { LARGE, largeModel, largeSources } from '../../domain/docs/largeModel.ts';

const KEY = 'avala.journey.memory.v1';
const model = largeModel();
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
/** The limits, in milliseconds, on the CI runner (a slower machine than a person's laptop). */
const LIMIT = { documents: 8_000, evidence: 8_000, maps: 6_000, editor: 20_000, history: 5_000 };

async function largeProcess(page: Page) {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ model, KEY, sources, edits }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const w = s.revisions.find((r: { state: string }) => r.state === 'working');
    w.model = model;
    w.seq = edits;
    const at = new Date().toISOString();
    for (const [i, src] of sources.entries()) {
      s.sources.push({ id: `src-${i + 1}`, processId: w.processId, key: src.key, title: src.title, fileName: '', format: 'txt', kind: 'Made up', inferred: false, segmentCount: 2, warnings: [], createdAt: at, archived: false,
        segments: [{ id: `${src.key}:1`, sourceId: src.key, kind: 'paragraph', text: `Made-up passage one of ${src.title}.`, locator: { lineStart: 1 } }, { id: `${src.key}:2`, sourceId: src.key, kind: 'paragraph', text: `Made-up passage two of ${src.title}.`, locator: { lineStart: 2 } }] });
    }
    for (let i = 1; i <= edits; i++) s.edits.push({ processId: w.processId, revisionId: w.id, seq: i, origin: 'user', summary: `Made-up edit ${i}`, createdAt: at, operations: 1 });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model, KEY, sources: largeSources(), edits: 400 });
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
  console.log(`large process: ${name} ${ms} ms`);
  return ms;
}

test('a process of 150 steps, 400 answered questions and 40 sources: documents, evidence pack, maps, flow editor and History each within their limit', async ({ page }) => {
  test.setTimeout(300_000);
  await largeProcess(page);
  const doc = page.getByTestId('document');

  expect(await timed('Documents, the PDD', () => stage(page, 'Documents'), () => expect(doc.getByTestId('doc-section').first()).toBeVisible({ timeout: 60_000 }))).toBeLessThan(LIMIT.documents);
  await expect(doc).toContainText(`Step ${LARGE.steps} of the made-up work`);
  for (const tab of ['BRD', 'FRD']) {
    expect(await timed(`Documents, the ${tab}`, () => page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click(), () => expect(page.getByRole('tab', { name: new RegExp(`^${tab}`) })).toHaveAttribute('aria-selected', 'true'))).toBeLessThan(LIMIT.documents);
  }
  expect(await timed('the evidence pack', () => page.getByRole('tab', { name: /^Evidence pack/ }).click(), () => expect(page.locator('section#s-10')).toBeVisible({ timeout: 60_000 }))).toBeLessThan(LIMIT.evidence);
  await expect(page.locator('section#s-2')).toContainText(`Made-up source ${LARGE.sources}`);

  const map = page.getByTestId('flow-map');
  expect(await timed('Flows, the map', () => stage(page, 'Flows'), () => expect(map.locator('svg')).toBeVisible({ timeout: 60_000 }))).toBeLessThan(LIMIT.maps);
  expect(await timed('Flows, the editor', () => page.getByRole('tab', { name: /^Edit the/ }).click(), () => expect(page.locator('.djs-container .djs-shape').nth(LARGE.steps - 1)).toBeAttached({ timeout: 60_000 }))).toBeLessThan(LIMIT.editor);

  expect(await timed('History', () => page.getByRole('button', { name: 'History', exact: true }).click(), () => expect(page.getByRole('dialog', { name: 'History' })).toContainText('Made-up edit 400', { timeout: 60_000 }))).toBeLessThan(LIMIT.history);
});
