// A whole journey on the screens (plan of 12 to 13 December 2026, second chat, block 2): a made-up HR onboarding,
// documented as it is, from a workshop transcript, the SOP and a short policy: the reading, Discovery's question of
// who owns onboarding as a whole and its answer, the process document and its Word file. Each stage's result is
// checked against what the next shows. The reading is stood in for by the case's hand-checked model (`readingFor`);
// the same journey in the domain is eval/journeys/journeys.test.ts.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { ONBOARDING, readingFor } from '../../eval/journeys/journeys.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const reading = readingFor(ONBOARDING, JSON.parse(fs.readFileSync(`${ONBOARDING.caseDir}/expected.model.json`, 'utf8')) as ProcessModel);
const rail = (page: Page) => page.getByRole('navigation', { name: 'Stages' });
const stage = (page: Page, name: string) => rail(page).getByRole('link', { name }).click();
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model as ProcessModel, KEY);
const flat = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const OWNER_QUESTION = 'Who owns onboarding as a whole?';
const SAID = 'Made-up answer: Dana Whitfield, the head of people operations, owns onboarding as a whole.';
const OWNER = 'Dana Whitfield, head of people operations';

test('HR onboarding, documented as it is: sources, reading, the owner asked and answered, the process document and its Word file', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, {
    extraction: [reading],
    answerFromNotes: [{ answers: [{ questionId: `@${OWNER_QUESTION}`, value: OWNER, interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: SAID }] }],
    discoveryQuestions: [{ questions: [], wanted: [] }],
  });
  await page.goto('/processes');
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Organization').fill('Brightmoor Engineering');
  await page.getByLabel('First workspace').fill('People Operations');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await page.getByLabel('Process name').fill(ONBOARDING.process);
  await page.getByTestId('new-purpose').getByLabel(/Document it as it is/).check();
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
  await expect(rail(page).getByRole('link')).toHaveText(['Sources', 'Process', 'Documents', 'Flows'].map(s => new RegExp(s)));

  // Sources: each file as the browser reads it, with the key the reading's quotes name.
  const passages: number[] = [];
  for (const f of ONBOARDING.files) {
    const r = await parseFile({ name: f.path.split('/').pop()!, bytes: new Uint8Array(fs.readFileSync(f.path)), sourceId: f.key });
    passages.push(r.status === 'ok' ? r.segments.length : -1);
  }
  await page.getByLabel('Upload source files').setInputFiles(ONBOARDING.files.map(f => f.path));
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(ONBOARDING.files.length, { timeout: 30_000 });
  for (const [i, f] of ONBOARDING.files.entries()) await expect(notes.filter({ hasText: f.path.split('/').pop()! })).toContainText(`Added: ${passages[i]} passages.`);
  const keys = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources.map((s: { key: string; fileName: string }) => [s.fileName, s.key]), KEY);
  expect(keys).toEqual(ONBOARDING.files.map(f => [f.path.split('/').pop(), f.key]));

  // The reading: its review counts what the process then holds, and the process stays documented as it is.
  await page.getByRole('button', { name: `Read ${ONBOARDING.files.length} sources` }).click();
  const review = page.getByTestId('change-review');
  await expect(review).toContainText(`${reading.steps.length} steps, ${reading.roles.length} roles and ${reading.systems.length} applications`, { timeout: 30_000 });
  await review.getByRole('button', { name: 'Start the process from this' }).click();
  await expect.poll(async () => (await working(page)).steps.length, { timeout: 20_000 }).toBe(reading.steps.length);
  expect((await working(page)).meta.purpose?.value).toBe('as_is');
  await expect(rail(page).getByRole('link')).toHaveCount(4);

  // Process: the steps the reading gave, every one.
  await stage(page, 'Process');
  await page.getByRole('tab', { name: /^Steps/ }).click();
  const names = page.getByLabel(/^Name of step \d+$/);
  await expect(names).toHaveCount(reading.steps.length);
  expect([...await names.evaluateAll(els => els.map(e => (e as HTMLInputElement).value))].sort()).toEqual(orderedSteps(reading).map(s => s.name).sort());

  // Discovery: who owns onboarding as a whole, answered in the person's words.
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: 'Discovery' }).click();
  const card = panel.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  await expect(question).toBeVisible({ timeout: 20_000 });
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const q = (await question.textContent())!;
    if (q === OWNER_QUESTION || seen.includes(q)) break;
    seen.push(q);
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  // Nothing about automation is asked of a process documented as it is.
  for (const q of seen) expect(q).not.toMatch(/automat|robot|\bAPI\b|interfaces/i);
  await expect(question).toHaveText(OWNER_QUESTION);
  await card.getByLabel('Or answer in your own words').fill(SAID);
  await card.getByRole('button', { name: 'Read my answer' }).click();
  await expect(card).toContainText('This will record');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByTestId('discovery-notice')).toContainText('Recorded:');
  await expect.poll(async () => (await working(page)).meta.owner?.value ?? null).toContain('Dana Whitfield');
  const answered = await working(page);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // Documents: the process document and the evidence pack; the PDD holds every step and the owner, and no future
  // process; its Word file holds the same, steps in order.
  await stage(page, 'Documents');
  const tabs = page.getByRole('tablist', { name: 'Documents' }).getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toContainText('PDD');
  await tabs.nth(0).click();
  const doc = page.getByTestId('document');
  for (const s of answered.steps) await expect(doc).toContainText(s.name);
  await expect(doc).toContainText('Dana Whitfield');
  for (const words of ['To-Be', 'In scope for automation']) await expect(doc).not.toContainText(words);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Word' }).first().click()]);
  expect(download.suggestedFilename()).toMatch(/PDD\.docx$/);
  const word = await parseFile({ name: 'pdd.docx', bytes: new Uint8Array(fs.readFileSync(await download.path())), sourceId: 'word' });
  expect(word.status).toBe('ok');
  const text = word.status === 'ok' ? flat(word.segments.map(x => x.text).join(' ')) : '';
  for (const s of orderedSteps(answered)) expect(text, s.name).toContain(flat(s.name));
  expect(text).toContain('dana whitfield');

  // Flows: one map, the process as it is.
  await stage(page, 'Flows');
  await expect(page.getByRole('tab', { name: 'As-Is map' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'To-Be map' })).toHaveCount(0);
});
