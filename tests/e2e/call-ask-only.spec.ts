// "Ask only", and the meeting's transcript afterwards (plan `claude/plan-12-to-13-dec.md`, third chat, block 1; the
// owner's question of 11 December 2026: an analyst cannot type and run a meeting). A made-up call is run with no notes
// box and no reading; after it, a made-up transcript is added in the review, read against the questions asked, then
// the others, by the stand-in, and Save keeps it as a source with the answer it gave. Then the same once the call is
// saved, with the workspace keeping notes away from the AI, and with files that are not transcripts. Every transcript
// here is made up for Avala OS.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { CALL_WORDS as W } from '../../domain/meeting/words.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const FIRST = 'Which is right? Price tolerance: policy is 2% or INR 5,000 (whichever is lower); SAP is configured at 5% with no amount limit.';
const SECOND = 'Which is right? Monthly volume: about 9,000 to 10,000 in recent months versus about 8,500 as the FY 2025-26 average in the SOP.';
const THIRD = 'Is the work done today?';
const SLA = 'What turnaround should buyers meet when AP refers a variance?';
const VTT = [
  'WEBVTT', '',
  '00:00:05.000 --> 00:00:09.000', '<v Priya Shah>Made up for Avala OS: good morning, shall we start?', '',
  '00:04:10.000 --> 00:04:20.000', '<v Ravi Kumar>Made up for Avala OS: buyers answer a variance within two working days.', '',
  '00:06:30.000 --> 00:06:40.000', '<v Priya Shah>Made up for Avala OS: thank you, that is all.', '',
].join('\n');
const vttFile = { name: 'Made-up meeting transcript.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT) };
// What the stand-in finds in the transcript: one answer, quoting Ravi's line.
const replies = {
  answerFromNotes: [{ answers: [{ questionId: `@${SLA}`, value: 'Within two working days.', interface: '', certainty: 'stated', segmentId: '@within two working days', excerpt: 'buyers answer a variance within two working days' }] }],
  discoveryQuestions: [{ questions: [], wanted: [] }],
};

/** Every call the page made to the AI, and the sources each was labelled with. */
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __avalaStandInSent?: { task: string; sentFrom: string[] }[] }).__avalaStandInSent ?? []);
const memory = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);
const working = (m: { revisions: { state: string; model: { openQuestions: { id: string; status: string; answer?: string }[] } }[] }) => m.revisions.find(r => r.state === 'working')!.model;

async function processWithRecord(page: Page, context: BrowserContext, keep = false) {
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

async function askOnlyPanel(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  // The briefing's choice: Ask only, with what it means.
  const mode = call.getByTestId('call-mode');
  await expect(mode.getByRole('button', { name: W.modeNotes })).toHaveAttribute('aria-pressed', 'true');
  await mode.getByRole('button', { name: W.modeAskOnly }).click();
  await expect(mode.getByRole('button', { name: W.modeAskOnly })).toHaveAttribute('aria-pressed', 'true');
  await expect(call.getByTestId('ask-only-help')).toHaveText(W.askOnlyHelp);
  await call.getByTestId('start-panel').click();
  const panel = call.getByTestId('call-panel');
  await expect(panel).toHaveAttribute('data-mode', 'ask-only');
  await panel.getByTestId('private-line').getByRole('button', { name: 'Got it' }).click();
  return { call, panel };
}

async function askThree(call: Page, panel: ReturnType<Page['getByTestId']>) {
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);
  await panel.getByTestId('asked').click();
  await expect(panel.getByTestId('ask-next-question')).toHaveText(SECOND);
  await panel.getByRole('button', { name: 'Skip' }).click();
  await expect(panel.getByTestId('ask-next-question')).toHaveText(THIRD);
  await panel.getByRole('button', { name: 'Someone else knows' }).click();
  await panel.getByLabel('Who knows?').fill('Meera');
  await panel.getByRole('button', { name: 'Leave it with them' }).click();
  await expect(panel.getByTestId('asked-list')).toContainText(FIRST);
  await call.getByTestId('end-call').click();
  // No notes to read once more (walk of the twenty-third release, 18 December 2026).
  await expect(call.getByRole('dialog', { name: W.endCall })).toContainText(W.endAskOnly);
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  return review;
}

test('Ask only: the question large, no notes box and no reading; the transcript added in the review is read and kept, with its answer', async ({ page, context }) => {
  test.setTimeout(150_000);
  const processUrl = await processWithRecord(page, context);
  const { call, panel } = await askOnlyPanel(page, processUrl);
  const sourcesBefore = (await memory(call)).sources.length;

  // The panel: the question in large type, its line, no notes box, no microphone, no "Read now".
  await expect(panel.getByTestId('panel-line')).toHaveText(W.askOnlyLine);
  const size = await panel.getByTestId('ask-next-question').evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  expect(size).toBeGreaterThanOrEqual(24);
  await expect(panel.getByRole('textbox', { name: 'Your notes' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Speak your answer' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: W.readNow })).toHaveCount(0);
  await expect(panel.getByTestId('ask-only-progress')).toHaveText(/^0 asked · \d+ still to ask$/);
  // Past the panel's 5-second ticks, nothing is read.
  await call.waitForTimeout(7_000);
  expect(await sent(call)).toEqual([]);

  // The review asks for the transcript, and lists what was asked and left with someone.
  const review = await askThree(call, panel);
  await expect(review.getByTestId('review-line')).toHaveText(W.reviewAskOnly);
  await expect(review.getByTestId('review-asked')).toContainText(FIRST);
  await expect(review.getByTestId('review-asked')).toContainText(W.askedHelpAskOnly);
  await expect(review.getByTestId('review-left')).toContainText('Meera');
  await expect(review.getByTestId('notes-kept')).toHaveCount(0);
  await expect(review.getByRole('button', { name: W.download, exact: true })).toHaveCount(0);
  expect(await sent(call)).toEqual([]);

  // The transcript: read against the questions, once, as a person's words; its answer listed, ticked, quoting its line.
  await review.getByTestId('transcript-file').setInputFiles(vttFile);
  const box = review.getByTestId('call-transcript');
  await expect(box.getByTestId('transcript-added')).toHaveText(W.transcriptAdded('Made up meeting transcript', 3));
  await expect(box.getByTestId('transcript-status')).toContainText('answered in it', { timeout: 20_000 });
  const calls = await sent(call);
  expect(calls.map(c => c.task)).toEqual(['answerFromNotes']);
  expect(calls[0]!.sentFrom).toEqual(['answers']);
  const answers = review.getByTestId('review-answers');
  await expect(answers).toContainText(SLA);
  await expect(answers).toContainText(W.quoteInTranscript('buyers answer a variance within two working days', '00:04:10'));
  await expect(answers.getByRole('checkbox').first()).toBeChecked();
  await expect(review.getByTestId('review-line')).toHaveText(W.reviewLine);

  // Save: the transcript kept as a source, under a transcript's key, with who said what and when; no notes source; the answer recorded citing it.
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toBeVisible();
  const after = await memory(call);
  expect(after.sources.length).toBe(sourcesBefore + 1);
  const kept = after.sources.at(-1);
  expect(kept.key).toMatch(/^call-\d+$/);
  expect(kept.kind).toBe('Meeting transcript');
  expect(kept.segments[1].locator.speaker).toBe('Ravi Kumar');
  expect(kept.segments[1].text).toContain('within two working days');
  const q = working(after).openQuestions.find(x => x.id === 'q-buyer-sla')!;
  expect(q.status).toBe('answered');
  expect(q.answer).toContain(`(from ${kept.key}: "buyers answer a variance within two working days")`);
  expect((await sent(call)).length).toBe(1);
  // Its transcript was read and kept: the saved screen does not offer to add one (walk of 18 December 2026).
  await expect(call.getByTestId('after-save-transcript')).toHaveCount(0);
});

test('a transcript added once the call is saved: its own review, and Save keeps only the transcript and its answer', async ({ page, context }) => {
  test.setTimeout(150_000);
  const processUrl = await processWithRecord(page, context);
  const { call, panel } = await askOnlyPanel(page, processUrl);
  const review = await askThree(call, panel);
  await review.getByTestId('save-call').click();
  const saved = call.getByTestId('call-saved');
  await expect(saved).toBeVisible();
  const before = await memory(call);

  // On the saved screen: add the meeting's transcript.
  await expect(saved.getByTestId('after-save-transcript')).toContainText(W.afterSaveHelp);
  await saved.getByTestId('transcript-file').setInputFiles(vttFile);
  const again = call.getByTestId('call-review');
  await expect(again).toBeVisible();
  await expect(again.getByTestId('review-answers')).toContainText(SLA, { timeout: 20_000 });
  // What the first Save recorded is not listed again.
  await expect(again.getByTestId('review-left')).toHaveCount(0);
  await again.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toBeVisible();
  const after = await memory(call);
  expect(after.sources.length).toBe(before.sources.length + 1);
  expect(after.sources.at(-1).kind).toBe('Meeting transcript');
  expect(working(after).openQuestions.find(x => x.id === 'q-buyer-sla')!.status).toBe('answered');
});

test('kept from the AI: the transcript is not read for answers, the review says why, and Save still keeps it as a source', async ({ page, context }) => {
  test.setTimeout(120_000);
  const processUrl = await processWithRecord(page, context, true);
  const { call, panel } = await askOnlyPanel(page, processUrl);
  const review = await askThree(call, panel);
  const before = (await memory(call)).sources.length;
  await review.getByTestId('transcript-file').setInputFiles(vttFile);
  await expect(review.getByTestId('transcript-status')).toHaveText(W.transcriptKept);
  await expect(review.getByTestId('review-answers')).toHaveCount(0);
  await call.waitForTimeout(2_000);
  expect(await sent(call)).toEqual([]);
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toBeVisible();
  const after = await memory(call);
  expect(after.sources.length).toBe(before + 1);
  expect(working(after).openQuestions.find(x => x.id === 'q-buyer-sla')!.status).toBe('open');
  expect(await sent(call)).toEqual([]);
});

test('files that are not a meeting\'s transcript are refused in plain words, and nothing is kept or read', async ({ page, context }) => {
  test.setTimeout(120_000);
  const processUrl = await processWithRecord(page, context);
  const { call, panel } = await askOnlyPanel(page, processUrl);
  const review = await askThree(call, panel);
  const file = review.getByTestId('transcript-file');
  await file.setInputFiles({ name: 'Made-up slides.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') });
  await expect(review.getByTestId('transcript-status')).toHaveText(W.transcriptWrongKind);
  await file.setInputFiles({ name: 'Made-up notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Made up for Avala OS: a few notes with no times and no speakers.\nAnother line.') });
  await expect(review.getByTestId('transcript-status')).toHaveText(W.transcriptNotOne);
  await expect(review.getByTestId('transcript-added')).toHaveCount(0);
  expect(await sent(call)).toEqual([]);
  // Remove after a good one: it goes, with what it answered.
  await file.setInputFiles(vttFile);
  await expect(review.getByTestId('review-answers')).toContainText(SLA, { timeout: 20_000 });
  await review.getByTestId('transcript-remove').click();
  await expect(review.getByTestId('review-answers')).toHaveCount(0);
  await expect(review.getByTestId('transcript-added')).toHaveCount(0);
});
