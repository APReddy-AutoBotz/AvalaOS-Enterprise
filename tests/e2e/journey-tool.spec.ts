// A whole journey on the screens (second pass of 12 December 2026, second chat, block 1): work not done today, a
// made-up visitor badge request tool to be built (eval/corpus/badge-tool: a requirements note and the kickoff call),
// from the files through the reading and The brief said by a person, to the BRD, its Word file and the PDD of the
// intended process. Each stage's result is checked against what the next shows. The reading is stood in for by the
// case's hand-checked model without its brief, which the extraction never reads (`readingFor`); the same journey in
// the domain is eval/journeys/more.test.ts. It found that the BRD pointed to a PDD section this process does not have
// (fixed with it).
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { readingFor, TOOL, TOOL_BRIEF } from '../../eval/journeys/journeys.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const reading = readingFor(TOOL, JSON.parse(fs.readFileSync(`${TOOL.caseDir}/expected.model.json`, 'utf8')) as ProcessModel);
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model as ProcessModel, KEY);
const flat = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

test('a tool to be built, from a requirements note and a kickoff call to the documents: the brief said, the intended process, BRD, FRD and SDD', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [reading] });
  await signInAndCreateProcess(page);

  // Sources: each file as the browser reads it, with the key the reading's quotes name.
  const passages: number[] = [];
  for (const f of TOOL.files) {
    const r = await parseFile({ name: f.path.split('/').pop()!, bytes: new Uint8Array(fs.readFileSync(f.path)), sourceId: f.key });
    passages.push(r.status === 'ok' ? r.segments.length : -1);
  }
  await page.getByLabel('Upload source files').setInputFiles(TOOL.files.map(f => f.path));
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(TOOL.files.length, { timeout: 30_000 });
  for (const [i, f] of TOOL.files.entries()) await expect(notes.filter({ hasText: f.path.split('/').pop()! })).toContainText(`Added: ${passages[i]} passages.`);
  const keys = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources.map((s: { key: string; fileName: string }) => [s.fileName, s.key]), KEY);
  expect(keys).toEqual(TOOL.files.map(f => [f.path.split('/').pop(), f.key]));

  // The reading, and its review's counts.
  await page.getByRole('button', { name: `Read ${TOOL.files.length} sources` }).click();
  const review = page.getByTestId('change-review');
  await expect(review).toContainText(`${reading.steps.length} steps, ${reading.roles.length} roles and ${reading.systems.length} applications`, { timeout: 30_000 });
  await review.getByRole('button', { name: 'Start the process from this' }).click();
  await expect.poll(async () => (await working(page)).steps.length, { timeout: 20_000 }).toBe(reading.steps.length);

  // Process: the steps, and The brief said by a person: not done today, a tool to be built, which application.
  await stage(page, 'Process');
  await page.getByRole('tab', { name: /^Steps/ }).click();
  const names = page.getByLabel(/^Name of step \d+$/);
  await expect(names).toHaveCount(reading.steps.length);
  expect([...await names.evaluateAll(els => els.map(e => (e as HTMLInputElement).value))].sort()).toEqual(orderedSteps(reading).map(s => s.name).sort());
  const brief = page.getByTestId('brief');
  await brief.getByTestId('brief-doneToday').getByRole('button', { name: 'Add' }).click();
  await brief.getByLabel('Done today?').selectOption({ label: 'Not done today' });
  await brief.getByRole('button', { name: 'Save' }).click();
  await brief.getByTestId('brief-kind').getByRole('button', { name: 'Add' }).click();
  await brief.getByLabel('What kind of thing').selectOption({ label: 'A tool to be built' });
  await brief.getByRole('button', { name: 'Save' }).click();
  await brief.getByTestId('brief-building').getByRole('button', { name: 'Add' }).click();
  await brief.getByLabel('What is being built').selectOption({ label: TOOL_BRIEF.buildingName });
  await brief.getByRole('button', { name: 'Save' }).click();
  await expect(brief.getByTestId('brief-building')).toContainText(TOOL_BRIEF.buildingName);
  await expect(brief.getByTestId('brief-applications')).not.toContainText(TOOL_BRIEF.buildingName);
  await expect.poll(async () => (await working(page)).meta.brief?.building?.value ?? null).toBe(TOOL_BRIEF.building);

  // Assessment: no hours to save, and the plan follows the brief.
  await stage(page, 'Assessment');
  await expect(page.getByTestId('value')).toContainText('Nothing of this work is done today, so there are no hours to save');
  await expect(page.getByTestId('delivery-why')).toContainText('The work is not done today (confirmed by a person)');

  // Flows: the intended process only.
  await stage(page, 'Flows');
  await expect(page.getByRole('tablist', { name: 'Flow view' }).getByRole('tab')).toHaveText(['Intended process', 'Edit the intended flow']);

  // Documents: BRD, FRD and SDD planned; the BRD's summary of the intended process, sent to the PDD section that
  // exists, and the same in its Word file; the PDD of the intended process holds every step.
  await stage(page, 'Documents');
  const tabs = page.getByRole('tablist', { name: 'Documents' }).getByRole('tab');
  for (const t of ['BRD', 'FRD', 'SDD']) await expect(tabs.filter({ hasText: t })).toHaveCount(1);
  const doc = page.getByTestId('document');
  await tabs.filter({ hasText: 'BRD' }).click();
  await expect(doc).toContainText('Intended process summary');
  await expect(doc).toContainText('The step-by-step detail is in the PDD section "Detailed intended steps".');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Word' }).first().click()]);
  expect(download.suggestedFilename()).toMatch(/BRD\.docx$/);
  const word = await parseFile({ name: 'brd.docx', bytes: new Uint8Array(fs.readFileSync(await download.path())), sourceId: 'word' });
  expect(word.status).toBe('ok');
  const text = word.status === 'ok' ? flat(word.segments.map(x => x.text).join(' ')) : '';
  expect(text).toContain('intended process summary');
  expect(text).toContain('"detailed intended steps"');
  await tabs.filter({ hasText: 'PDD' }).click();
  await expect(doc).toContainText('Detailed intended steps');
  await expect(doc).toContainText(`${TOOL_BRIEF.buildingName} is what is being built, so it is not listed`);
  await expect(doc).not.toContainText('As-Is');
  for (const s of reading.steps) await expect(doc).toContainText(s.name);
});
