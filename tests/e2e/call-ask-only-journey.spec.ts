// A whole "Ask only" call, as a journey (third chat, block 2 of the review of 12 December 2026,
// `claude/review-long-day-first-pass-12-dec.md`): the briefing, the call with no notes box, the meeting's transcript
// added in the review and read by the stand-in, Save, and then where the call shows afterwards: the Sources, History's
// line for its Save, the evidence pack's "Questions answered" and "Calls", and the effort scorecard. Every transcript
// and name here is made up for Avala OS. What the journey found is in the third chat's report
// (`claude/long-day-third-chat-13-dec.md`, block 2); two of them are fixed since (block 3 of the second pass): History
// names the call, its transcript and where the answer came from, and "Calls" lists the call. The third is held as it is.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { CALL_WORDS as W, readCallSummary } from '../../domain/meeting/words.ts';
import { HOW_TRANSCRIPT } from '../../domain/docs/answeredQuestions.ts';
import { CALLS_WORDS } from '../../domain/docs/evidenceCalls.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const FIRST = 'Which is right? Price tolerance: policy is 2% or INR 5,000 (whichever is lower); SAP is configured at 5% with no amount limit.';
const SECOND = 'Which is right? Monthly volume: about 9,000 to 10,000 in recent months versus about 8,500 as the FY 2025-26 average in the SOP.';
const THIRD = 'Is the work done today?';
const SLA = 'What turnaround should buyers meet when AP refers a variance?';
const QUOTE = 'buyers answer a variance within two working days';
const TITLE = 'Made up meeting transcript';
const VTT = [
  'WEBVTT', '',
  '00:00:05.000 --> 00:00:09.000', '<v Priya Shah>Made up for Avala OS: good morning, shall we start?', '',
  '00:04:10.000 --> 00:04:20.000', '<v Ravi Kumar>Made up for Avala OS: buyers answer a variance within two working days.', '',
  '00:06:30.000 --> 00:06:40.000', '<v Priya Shah>Made up for Avala OS: thank you, that is all.', '',
].join('\n');
const replies = {
  answerFromNotes: [{ answers: [{ questionId: `@${SLA}`, value: 'Within two working days.', interface: '', certainty: 'stated', segmentId: `@${QUOTE.replace(/^buyers answer a variance /, '')}`, excerpt: QUOTE }] }],
  discoveryQuestions: [{ questions: [], wanted: [] }],
};

const sent = (page: Page) => page.evaluate(() => (window as unknown as { __avalaStandInSent?: { task: string; sentFrom: string[] }[] }).__avalaStandInSent ?? []);
const memory = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);

async function processWithRecord(page: Page, context: BrowserContext) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });
  return processUrl;
}

/** The effort scorecard's value for a line, from the Assessment stage. */
async function effort(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  const card = page.getByTestId('effort-card');
  await expect(card).toBeVisible();
  const value = async (key: string) => ((await card.getByTestId(`effort-${key}`).count()) ? (await card.getByTestId(`effort-${key}`).locator('dd').innerText()).trim() : null);
  return { people: await value('people'), sources: await value('sources'), held: await value('held') };
}

test('a whole Ask only call: briefing, call, transcript, review, Save; then Sources, History, the evidence pack and the effort scorecard', async ({ page, context }) => {
  test.setTimeout(180_000);
  const processUrl = await processWithRecord(page, context);
  const before = await effort(page, processUrl);
  expect(before).toEqual({ people: '0', sources: '0', held: null });

  // The briefing, from "Answer them" on the Assessment stage: Ask only.
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('call-mode').getByRole('button', { name: W.modeAskOnly }).click();
  await call.getByTestId('start-panel').click();

  // The call: one question at a time, no notes box, nothing read.
  const panel = call.getByTestId('call-panel');
  await expect(panel).toHaveAttribute('data-mode', 'ask-only');
  await panel.getByTestId('private-line').getByRole('button', { name: 'Got it' }).click();
  await expect(panel.getByRole('textbox', { name: 'Your notes' })).toHaveCount(0);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);
  await panel.getByTestId('asked').click();
  await expect(panel.getByTestId('ask-next-question')).toHaveText(SECOND);
  await panel.getByRole('button', { name: 'Skip' }).click();
  await expect(panel.getByTestId('ask-next-question')).toHaveText(THIRD);
  await panel.getByRole('button', { name: 'Someone else knows' }).click();
  await panel.getByLabel('Who knows?').fill('Meera');
  await panel.getByRole('button', { name: 'Leave it with them' }).click();
  expect(await sent(call)).toEqual([]);
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();

  // The review: the transcript, read once as a person's words; its answer ticked, quoting the transcript at its time.
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('review-line')).toHaveText(W.reviewAskOnly);
  await review.getByTestId('transcript-file').setInputFiles({ name: 'Made-up meeting transcript.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT) });
  await expect(review.getByTestId('transcript-status')).toContainText('answered in it', { timeout: 20_000 });
  const answers = review.getByTestId('review-answers');
  await expect(answers).toContainText(W.quoteInTranscript(QUOTE, '00:04:10'));
  await expect(answers.getByRole('checkbox').first()).toBeChecked();
  await expect(review.getByTestId('review-left')).toContainText('Meera');
  expect((await sent(call)).map(c => [c.task, c.sentFrom])).toEqual([['answerFromNotes', ['answers']]]);

  // Save: one source, the transcript; one edit.
  const stored = await memory(call);
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toBeVisible();
  const after = await memory(call);
  expect(after.sources.length).toBe(stored.sources.length + 1);
  const kept = after.sources.at(-1);
  expect([kept.key, kept.title, kept.kind]).toEqual([expect.stringMatching(/^call-\d+$/), TITLE, 'Meeting transcript']);
  expect(after.edits.length).toBe(stored.edits.length + 1);
  const line: string = after.edits.at(-1).summary;
  // History's own line for a call, with what was planned and who took part; no notes named, since none were kept.
  expect(line).toMatch(/^Call of [^(]+\(30 minutes planned, with Process owner or SME\): 1 answer, \d+ questions? kept open, 1 left with someone/);
  expect(line).not.toContain('Notes kept as');
  // An Ask only call keeps no notes, so the line names the call and its transcript (block 3 of 12 December 2026's
  // second pass), and says the answer came from the transcript.
  const read = readCallSummary(line)!;
  expect(read.asked).toMatch(/^Call(?: by .+)?, \d{1,2} [A-Za-z]+ \d{4}, \d{2}:\d{2} to \d{2}:\d{2}$/);
  expect(read.transcript).toBe(kept.key);
  expect(line).toContain(`${W.historyTranscript}: ${SLA}`);
  expect(line).not.toContain('Answered from call notes');
  await call.close();

  // Sources: the transcript, under its own title.
  await page.goto(`${processUrl}/sources`);
  await expect(page.getByText(TITLE).first()).toBeVisible();

  // History: the Save's line.
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  await expect(history).toContainText(line);
  await expect(history).not.toContainText('Answered from call notes');

  // The evidence pack: "Questions answered" lists the answer, how it was read and the transcript's words, and the
  // question left with Meera.
  await page.goto(`${processUrl}/documents?doc=evidence`);
  const answered = page.locator('section#s-7');
  await expect(answered.getByRole('heading', { name: /Questions answered/ })).toBeVisible();
  const row = answered.getByRole('row').filter({ hasText: SLA });
  await expect(row).toContainText('Within two working days.');
  await expect(row).toContainText(HOW_TRANSCRIPT);
  await expect(row).toContainText(`“${QUOTE}” (${TITLE}, ${kept.key})`);
  await expect(answered.getByRole('row').filter({ hasText: THIRD })).toContainText('Meera');
  // "Calls" lists the call from History's line: when, what was planned, no notes but the transcript, and what it recorded.
  const calls = page.locator('section#s-8');
  await expect(calls.getByRole('heading', { name: /Calls/ })).toBeVisible();
  await expect(calls).not.toContainText(CALLS_WORDS.none);
  await expect(calls).toContainText(CALLS_WORDS.askedIntro);
  const block = calls.getByRole('table', { name: read.asked! });
  await expect(block.getByRole('row', { name: /^Notes/ })).toContainText(CALLS_WORDS.askedNotes(kept.key));
  await expect(block.getByRole('row', { name: /Planned, and who took part/ })).toContainText('30 minutes planned, with Process owner or SME');
  await expect(block.getByRole('row', { name: /Answered on this call/ })).toContainText('1');
  await expect(block.getByRole('row', { name: /Left with someone on this call/ })).toContainText('1');

  // The effort scorecard: the answer counted, the question left with Meera counted; nothing else moved.
  // Finding (report, block 2, and #446's): an answer read from the meeting's transcript counts as "answered from the
  // sources", not "by people".
  const later = await effort(page, processUrl);
  expect(later).toEqual({ people: '0', sources: '1', held: '1' });
});
