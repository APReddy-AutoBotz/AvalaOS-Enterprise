// A whole journey on the screens (second pass of 12 December 2026, second chat, block 1): a made-up process whose
// approach is already decided, customer refunds (eval/corpus/refunds: the SOP, the flowchart and a review call),
// added as "already decided: rule-based RPA", through the reading to its documents and their Word file. Each stage's
// result is checked against what the next shows. The reading is stood in for by the case's hand-checked model
// (`readingFor`); the same journey in the domain is eval/journeys/more.test.ts. It found that the first reading
// dropped the decided approach, so the process could not be started (fixed with it).
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { DECIDED, DECIDED_APPROACH, readingFor } from '../../eval/journeys/journeys.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const reading = readingFor(DECIDED, JSON.parse(fs.readFileSync(`${DECIDED.caseDir}/expected.model.json`, 'utf8')) as ProcessModel);
const rail = (page: Page) => page.getByRole('navigation', { name: 'Stages' });
const stage = (page: Page, name: string) => rail(page).getByRole('link', { name }).click();
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model as ProcessModel, KEY);
const flat = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

test('decided as RPA, from the SOP, the flowchart and a call to the documents: the decision stays through the reading and is in every document', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [reading] });
  await page.goto('/processes');
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Organization').fill('Kestrel Lane Homewares');
  await page.getByLabel('First workspace').fill('Customer Service');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await page.getByLabel('Process name').fill(DECIDED.process);
  const asked = page.getByTestId('new-purpose');
  await asked.getByLabel(/already decided/).check();
  await asked.getByLabel('Why this approach').fill(DECIDED_APPROACH.reason);
  await asked.getByLabel('Which approach').selectOption(DECIDED_APPROACH.approach);
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
  await expect(rail(page).getByRole('link')).toHaveText(['Sources', 'Process', 'Documents', 'Flows', 'Work items'].map(s => new RegExp(s)));
  await expect(page.getByTestId('purpose-tag')).toHaveText(`Approach decided: ${DECIDED_APPROACH.label}`);

  // Sources: each file as the browser reads it, with the key the reading's quotes name.
  const passages: number[] = [];
  for (const f of DECIDED.files) {
    const r = await parseFile({ name: f.path.split('/').pop()!, bytes: new Uint8Array(fs.readFileSync(f.path)), sourceId: f.key });
    passages.push(r.status === 'ok' ? r.segments.length : -1);
  }
  await page.getByLabel('Upload source files').setInputFiles(DECIDED.files.map(f => f.path));
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(DECIDED.files.length, { timeout: 30_000 });
  for (const [i, f] of DECIDED.files.entries()) await expect(notes.filter({ hasText: f.path.split('/').pop()! })).toContainText(`Added: ${passages[i]} passages.`);
  const keys = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources.map((s: { key: string; fileName: string }) => [s.fileName, s.key]), KEY);
  expect(keys).toEqual(DECIDED.files.map(f => [f.path.split('/').pop(), f.key]));

  // The reading: its review counts what the process then holds; the decision stays with it.
  await page.getByRole('button', { name: `Read ${DECIDED.files.length} sources` }).click();
  const review = page.getByTestId('change-review');
  await expect(review).toContainText(`${reading.steps.length} steps, ${reading.roles.length} roles and ${reading.systems.length} applications`, { timeout: 30_000 });
  await review.getByRole('button', { name: 'Start the process from this' }).click();
  await expect.poll(async () => (await working(page)).steps.length, { timeout: 20_000 }).toBe(reading.steps.length);
  const m = await working(page);
  expect(m.meta.purpose?.value).toBe('decided');
  expect(m.meta.decidedApproach).toMatchObject({ approach: DECIDED_APPROACH.approach, reason: DECIDED_APPROACH.reason });
  await expect(rail(page).getByRole('link')).toHaveCount(5);

  // Process: the steps the reading gave.
  await stage(page, 'Process');
  await page.getByRole('tab', { name: /^Steps/ }).click();
  const names = page.getByLabel(/^Name of step \d+$/);
  await expect(names).toHaveCount(reading.steps.length);
  expect([...await names.evaluateAll(els => els.map(e => (e as HTMLInputElement).value))].sort()).toEqual(orderedSteps(reading).map(s => s.name).sort());

  // Documents: the line on the decision, the PDD naming only RPA and people, every step, and the same in Word.
  await stage(page, 'Documents');
  const line = page.getByTestId('decided-line');
  await expect(line).toContainText(`${DECIDED_APPROACH.label}, decided by`);
  await expect(line).toContainText(`"${DECIDED_APPROACH.reason}"`);
  await page.getByRole('tablist', { name: 'Documents' }).getByRole('tab').filter({ hasText: 'PDD' }).click();
  const doc = page.getByTestId('document');
  await expect(doc).toContainText('was decided for the whole process');
  for (const other of ['API integration', 'AI-assisted', 'Agentic AI', 'recommended']) await expect(doc).not.toContainText(other);
  for (const s of m.steps) await expect(doc).toContainText(s.name);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Word' }).first().click()]);
  expect(download.suggestedFilename()).toMatch(/PDD\.docx$/);
  const word = await parseFile({ name: 'pdd.docx', bytes: new Uint8Array(fs.readFileSync(await download.path())), sourceId: 'word' });
  expect(word.status).toBe('ok');
  const text = word.status === 'ok' ? flat(word.segments.map(x => x.text).join(' ')) : '';
  for (const s of m.steps) expect(text, s.name).toContain(flat(s.name));
  expect(text).toContain('was decided for the whole process');
  expect(text).toContain(flat(DECIDED_APPROACH.reason));
});
