// A whole journey on the screens (plan of 12 to 13 December 2026, second chat, block 2): a made-up finance process,
// vendor invoice processing, from its Teams meeting transcript and its SOP (with the case's two other call transcripts
// and its flowchart: eval/journeys/journeys.ts says why), through the reading, Discovery's questions and an answer, the
// assessment, the documents and the Word file, the work items, to the board. Each stage's result is checked against
// what the next shows. The reading is stood in for by the case's hand-checked model (`readingFor`); the same journey
// in the domain is eval/journeys/journeys.test.ts.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { FINANCE, readingFor } from '../../eval/journeys/journeys.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { triage } from '../../domain/questions/triage.ts';
import { planQuestions } from '../../domain/questions/firstList.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const reading = readingFor(FINANCE, JSON.parse(fs.readFileSync(`${FINANCE.caseDir}/expected.model.json`, 'utf8')) as ProcessModel);
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model as ProcessModel, KEY);
const flat = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
/** The API's score for a step in the reading's own assessment: 52 while SAP's supplier invoice API is not confirmed. */
const apiScore = (m: ProcessModel, stepId: string) => assessProcess(m).steps.find(r => r.stepId === stepId)!.scores.find(x => x.approach === 'api')!.score;
const POST = reading.steps.find(s => s.id === 's-post')!.name;
const SAP_QUESTION = 'Which SAP S/4HANA interfaces can the automation use? 3 are not confirmed.';
// Discovery asks an application's interfaces in words and reads the answer (the AI stood in for here): one finding per
// interface the words settle, by its number in the question.
const SAP_INTERFACES = planQuestions(triage(reading, assessProcess(reading)), reading).now.find(i => i.target.kind === 'system' && i.target.id === 'sys-sap')!.interfaces!;
const SAID = 'Made-up answer: the SAP basis team has released all three for us: the supplier invoice API, the goods receipt API and attaching the PDF to the SAP record.';

test('finance, from a Teams transcript and an SOP to the board: each stage shows what the one before it gave', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, {
    extraction: [reading], discoveryQuestions: [{ questions: [], wanted: [] }],
    answerFromNotes: [{ answers: SAP_INTERFACES.map(x => ({ questionId: `@${SAP_QUESTION.split('?')[0]}?`, value: 'confirmed', interface: String(x.index), certainty: 'stated', segmentId: 'n:1', excerpt: SAID })) }],
  });
  await signInAndCreateProcess(page);

  // Sources: each file as the browser reads it, with the key the reading's quotes name.
  const passages: number[] = [];
  for (const f of FINANCE.files) {
    const r = await parseFile({ name: f.path.split('/').pop()!, bytes: new Uint8Array(fs.readFileSync(f.path)), sourceId: f.key });
    passages.push(r.status === 'ok' ? r.segments.length : -1);
  }
  await page.getByLabel('Upload source files').setInputFiles(FINANCE.files.map(f => f.path));
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(FINANCE.files.length, { timeout: 30_000 });
  for (const [i, f] of FINANCE.files.entries()) await expect(notes.filter({ hasText: f.path.split('/').pop()! })).toContainText(`Added: ${passages[i]} passages.`);
  const keys = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources.map((s: { key: string; fileName: string }) => [s.fileName, s.key]), KEY);
  expect(keys).toEqual(FINANCE.files.map(f => [f.path.split('/').pop(), f.key]));

  // The reading: its review counts what the process then holds.
  await page.getByRole('button', { name: `Read ${FINANCE.files.length} sources` }).click();
  const review = page.getByTestId('change-review');
  await expect(review).toContainText(`${reading.steps.length} steps, ${reading.roles.length} roles and ${reading.systems.length} applications`, { timeout: 30_000 });
  await review.getByRole('button', { name: 'Start the process from this' }).click();
  await expect.poll(async () => (await working(page)).steps.length, { timeout: 20_000 }).toBe(reading.steps.length);

  // Process: the steps the reading gave, every one.
  await stage(page, 'Process');
  await page.getByRole('tab', { name: /^Steps/ }).click();
  const names = page.getByLabel(/^Name of step \d+$/);
  await expect(names).toHaveCount(reading.steps.length);
  const shown = await names.evaluateAll(els => els.map(e => (e as HTMLInputElement).value));
  expect([...shown].sort()).toEqual(orderedSteps(reading).map(s => s.name).sort());

  // Assessment: one row per step; posting the invoice is held at the cap for an API nobody confirmed.
  await stage(page, 'Assessment');
  const rows = page.getByTestId('assessment-row');
  await expect(rows).toHaveCount(reading.steps.length, { timeout: 20_000 });
  const postRow = rows.filter({ hasText: POST });
  await expect(postRow).toContainText(String(apiScore(reading, 's-post')));

  // Discovery: the SAP interfaces question, answered in words; the working draft records all three as confirmed.
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: 'Discovery' }).click();
  const card = panel.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  await expect(question).toBeVisible({ timeout: 20_000 });
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) {
    const q = (await question.textContent())!;
    if (q === SAP_QUESTION || seen.includes(q)) break;
    seen.push(q);
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  await expect(question).toHaveText(SAP_QUESTION);
  expect(SAP_INTERFACES).toHaveLength(3);
  await card.getByLabel('Or answer in your own words').fill(SAID);
  await card.getByRole('button', { name: 'Read my answer' }).click();
  await expect(card).toContainText('This will record');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(question).not.toHaveText(SAP_QUESTION);
  await expect.poll(async () => (await working(page)).systems.find(s => s.id === 'sys-sap')!.access.filter(a => a.method === 'api' && a.access !== 'confirmed').length).toBe(0);
  const answered = await working(page);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // The assessment follows the answer, as the domain says it does.
  await stage(page, 'Assessment');
  expect(apiScore(answered, 's-post')).toBeGreaterThan(apiScore(reading, 's-post'));
  await expect(rows.filter({ hasText: POST })).toContainText(String(apiScore(answered, 's-post')));

  // Documents: the PDD holds every step, and so does its Word file.
  await stage(page, 'Documents');
  await page.getByRole('tablist', { name: 'Documents' }).getByRole('tab', { name: /PDD/ }).click();
  const doc = page.getByTestId('document');
  for (const s of answered.steps) await expect(doc).toContainText(s.name);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Word' }).first().click()]);
  expect(download.suggestedFilename()).toMatch(/PDD\.docx$/);
  const word = await parseFile({ name: 'pdd.docx', bytes: new Uint8Array(fs.readFileSync(await download.path())), sourceId: 'word' });
  expect(word.status).toBe('ok');
  const wordText = word.status === 'ok' ? flat(word.segments.map(x => x.text).join(' ')) : '';
  for (const s of answered.steps) expect(wordText, s.name).toContain(flat(s.name));

  // Work items: every proposal confirmed reaches the board once.
  await stage(page, 'Work items');
  const items = page.getByTestId('work-items');
  const proposals = items.getByTestId('proposal');
  await expect(proposals.first()).toBeVisible({ timeout: 20_000 });
  const total = await proposals.count();
  expect(total).toBeGreaterThanOrEqual(4);
  await items.getByRole('button', { name: 'Select all' }).click();
  const confirm = page.getByTestId('confirm-panel');
  await expect(confirm).toContainText(`${total} selected`);
  await confirm.getByLabel('New project name').fill('Invoice automation');
  await confirm.getByRole('button', { name: `Confirm ${total} to the board` }).click();
  await expect(confirm.getByRole('status')).toContainText(`${total} items added to the board`);
  await expect(items.getByText('On the board')).toHaveCount(total);

  await page.setViewportSize({ width: 1680, height: 1000 });
  await page.getByRole('link', { name: 'Delivery board' }).click();
  const epics = await page.getByTestId('epic-lane').count();
  expect(epics).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId('column-todo').getByTestId('board-card')).toHaveCount(total - epics);
});
