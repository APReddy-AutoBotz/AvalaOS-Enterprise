// The call screens when the workspace keeps notes away from the AI (domain/ai/keepFromAi.ts; night of 11 to 12
// December 2026, block 1, on #417). The briefing says so before the call starts; the panel makes no reading and offers
// no microphone, and says why once, not as a failure; Asked, Skip and "Someone else knows" work as today; at the end
// no reading is made, the review says the notes were not read and lists what was asked and left with someone, and
// Save keeps the notes with the process. A whole made-up call is run, and the calls to the AI are counted: none.
// With the setting off, every screen is as it is without the setting.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { SENT_LINE } from '../../domain/ai/sentLine.ts';
import { CALL_WORDS as W } from '../../domain/meeting/words.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
// Replies the stand-in would give, so the store has AI as a workspace does; with the setting on none may be used.
const replies = { answerFromNotes: [{ answers: [] }, { answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }, { questions: [], wanted: [] }], transcribe: ['made-up words'] };
const FIRST = 'Which is right? Price tolerance: policy is 2% or INR 5,000 (whichever is lower); SAP is configured at 5% with no amount limit.';
const SECOND = 'Which is right? Monthly volume: about 9,000 to 10,000 in recent months versus about 8,500 as the FY 2025-26 average in the SOP.';
const THIRD = 'Is the work done today?';

/** Every call the page made to the AI: the stand-in's own record of what it was asked, answered or refused. */
const aiCalls = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __avalaStandInLog?: unknown[]; __avalaStandInSent?: unknown[] };
  return (w.__avalaStandInLog?.length ?? 0) + (w.__avalaStandInSent?.length ?? 0);
});
const memory = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);

async function processWithRecord(page: Page, context: BrowserContext, keep: boolean) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY, keep }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    if (keep) s.keepFromAi = [s.workspaces[0].id];
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY, keep });
  return processUrl;
}

async function prepareCall(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  return call;
}

async function startPanel(call: Page) {
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('start-panel').click();
  const panel = call.getByTestId('call-panel');
  await expect(panel).toBeVisible();
  const privateLine = panel.getByTestId('private-line');
  if (await privateLine.count()) await privateLine.getByRole('button', { name: 'Got it' }).click();
  return panel;
}

async function addNote(call: Page, text: string) {
  await call.getByRole('textbox', { name: 'Your notes' }).fill(text);
  await call.getByRole('textbox', { name: 'Your notes' }).press('Enter');
  await expect(call.getByTestId('notes')).toContainText(text);
}

test('kept from the AI: a whole made-up call, with no call to the AI at any point, and the notes kept with the process', async ({ page, context }) => {
  test.setTimeout(150_000);
  const processUrl = await processWithRecord(page, context, true);
  const call = await prepareCall(page, processUrl);
  const sourcesBefore = (await memory(call)).sources.length;

  // The briefing says so before the call starts, in place of telling people the notes are read.
  await expect(call.getByTestId('no-ai-line')).toHaveText(W.keptBriefing);
  await expect(call.getByTestId('tell-them')).toHaveCount(0);

  // The panel: its line says why, once; no microphone, no "Read now", no line saying the notes are sent.
  const panel = await startPanel(call);
  await expect(panel.getByTestId('panel-line')).toHaveText(W.keptPanel);
  await expect(panel.getByRole('button', { name: 'Speak your answer' })).toHaveCount(0);
  await expect(panel.getByTestId('sent-line')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: W.readNow })).toHaveCount(0);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);

  // Notes are typed and kept; past two of the panel's 5-second ticks, still no reading.
  await addNote(call, 'Made up for Avala OS: the clerk checks the price against the order.');
  await addNote(call, 'Made up for Avala OS: about nine thousand invoices a month.');
  await call.waitForTimeout(11_000);
  expect(await aiCalls(call)).toBe(0);
  await expect(panel.getByTestId('read-status')).toHaveText('');

  // Asked, Skip and "Someone else knows" work as today.
  await panel.getByTestId('asked').click();
  await expect(panel.getByTestId('asked-list')).toContainText(FIRST);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(SECOND);
  await panel.getByRole('button', { name: 'Skip' }).click();
  await expect(panel.getByTestId('ask-next-question')).toHaveText(THIRD);
  await panel.getByRole('button', { name: 'Someone else knows' }).click();
  await panel.getByLabel('Who knows?').fill('Meera');
  await panel.getByRole('button', { name: 'Leave it with them' }).click();
  await expect(panel.getByTestId('ask-next-question')).not.toHaveText(THIRD);
  await expect(panel.getByTestId('panel-line')).toHaveText(W.keptPanel);

  // At the end no reading is made; the review says the notes were not read, and lists what was asked and left.
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('review-partly-read')).toHaveText(W.reviewKept);
  await expect(review.getByTestId('review-asked')).toContainText(FIRST);
  await expect(review.getByTestId('review-asked')).not.toContainText(THIRD);
  await expect(review.getByTestId('review-left')).toContainText('Meera');
  await expect(review.getByTestId('review-answers')).toHaveCount(0);
  await expect(review.getByTestId('review-ai-down')).toHaveCount(0);
  await expect(review.getByTestId('notes-kept')).toContainText('Call notes');
  expect(await aiCalls(call)).toBe(0);

  // Save keeps the notes with the process, as today.
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toBeVisible();
  const after = await memory(call);
  expect(after.sources.length).toBe(sourcesBefore + 1);
  expect(after.sources.at(-1).segments.map((x: { text: string }) => x.text).join(' ')).toContain('the clerk checks the price');
  expect(await aiCalls(call)).toBe(0);
});

test('kept from the AI when the setting cannot be read: counted as on, as the readings do', async ({ page, context }) => {
  test.setTimeout(90_000);
  const processUrl = await processWithRecord(page, context, false);
  await context.addInitScript(() => { (window as unknown as { __avalaTrouble: unknown }).__avalaTrouble = { kind: 'unreachable', methods: ['getKeepFromAi'] }; });
  const call = await prepareCall(page, processUrl);
  await expect(call.getByTestId('no-ai-line')).toHaveText(W.keptBriefing);
  const panel = await startPanel(call);
  await expect(panel.getByTestId('panel-line')).toHaveText(W.keptPanel);
  await addNote(call, 'Made up for Avala OS: invoices arrive by email.');
  await call.waitForTimeout(7_000);
  expect(await aiCalls(call)).toBe(0);
});

test('with the setting off, every call screen is as today: the line to tell people, the microphone, the readings', async ({ page, context }) => {
  test.setTimeout(90_000);
  const processUrl = await processWithRecord(page, context, false);
  const call = await prepareCall(page, processUrl);
  await expect(call.getByTestId('tell-them')).toHaveText(W.tellThem);
  await expect(call.getByTestId('no-ai-line')).toHaveCount(0);
  const panel = await startPanel(call);
  await expect(panel.getByTestId('panel-line')).toHaveCount(0);
  // The microphone is offered wherever the browser can record. The WebKit that browser tests use has no MediaRecorder
  // (Safari itself has had it since 14.1), and there the answer box rightly offers typing only.
  const canRecord = await call.evaluate(() => typeof MediaRecorder !== 'undefined');
  await expect(panel.getByRole('button', { name: 'Speak your answer' })).toHaveCount(canRecord ? 1 : 0);
  await expect(call.getByRole('textbox', { name: 'Your notes' })).toHaveAccessibleDescription(SENT_LINE);
  await addNote(call, 'Made up for Avala OS: invoices arrive by email.');
  await expect.poll(() => aiCalls(call), { timeout: 20_000 }).toBeGreaterThan(0);
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('review-asked')).toHaveCount(0);
  await expect(review.getByTestId('review-line')).not.toHaveText(W.reviewKeptNothing);
  // The kept line is nowhere: with the setting off, the review's second line is today's or absent (not.toHaveText
  // fails on an absent element, so the words are looked for instead).
  await expect(review.getByText(W.reviewKept)).toHaveCount(0);
});
