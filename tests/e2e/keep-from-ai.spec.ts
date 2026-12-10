// Readiness 2.3 (night 2, item 9; awaits the owner's decision): a workspace that keeps Discovery answers and notes
// away from the AI. The server refuses with KEPT_FROM_AI (domain/ai/keepFromAi.ts); here the stand-in refuses as the
// server would, and each screen of the second chat's that reads a person's words says why, offers no "Try again",
// and keeps what was typed so choosing and typing go on. Off by default: no other test sees any of this.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { KEPT_FROM_AI, KEPT_FROM_AI_WORDS } from '../../domain/ai/keepFromAi.ts';

test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['microphone'],
});

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const kept = { standInError: { status: 422, code: KEPT_FROM_AI, message: KEPT_FROM_AI_WORDS } };
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

async function sampleProcess(page: Page): Promise<string> {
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

async function openGaps(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  return page.getByTestId('gaps-assistant');
}

async function questionsTab(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: /^Questions/ }).click();
  return panel.getByTestId('interview');
}

test('kept from the AI: "Answer several" says why, claims nothing, and the notes stay', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { answerFromNotes: [kept] });
  const assistant = await openGaps(page, await sampleProcess(page));
  await assistant.getByRole('tab', { name: /^Several at once/ }).click();
  const box = assistant.getByLabel('Your answers');
  await box.fill('Invoices are approved by the AP lead within two days.');
  await assistant.getByRole('button', { name: 'Find the answers' }).click();
  await expect(assistant.getByTestId('several-error')).toHaveText(KEPT_FROM_AI_WORDS);
  await expect(assistant.getByTestId('proposals')).toHaveCount(0);
  await expect(box).toHaveValue('Invoices are approved by the AP lead within two days.');
});

test('kept from the AI: one question in Closing the gaps says why, and the answer is still saved by typing', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { answerFromNotes: [kept] });
  const assistant = await openGaps(page, await sampleProcess(page));
  // The question can wait until sign-off: it is listed under that view.
  await assistant.getByTestId('gaps-view-wait').click();
  await assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /vendor credit notes/ }).click();
  const card = assistant.getByTestId('gap-question');
  await card.getByLabel('Or say it').fill('Credit notes go to the AP lead.');
  await card.getByRole('button', { name: 'Fill in from my answer' }).click();
  await expect(card.getByRole('status').filter({ hasText: KEPT_FROM_AI_WORDS })).toHaveText(KEPT_FROM_AI_WORDS);
  await expect(card.getByRole('button', { name: /try again/i })).toHaveCount(0);
  // Typing the answer still saves it.
  await card.getByLabel('Answer').fill('Credit notes go to the AP lead.');
  await card.getByRole('button', { name: 'Save answer' }).click();
  await expect.poll(() => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model.openQuestions
    .find((q: { question: string }) => q.question === 'How are vendor credit notes processed?').status, KEY)).toBe('answered');
});

test('kept from the AI: Ask Avala\'s Questions tab says why, asks no follow-up, and the answer stays', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { answerFromNotes: [kept] });
  const interview = await questionsTab(page, await sampleProcess(page));
  const box = interview.getByLabel('Your answer, in your own words');
  await box.fill('The AP lead, usually within a day.');
  await interview.getByRole('button', { name: 'Read my answer' }).click();
  await expect(interview.getByRole('alert')).toHaveText(KEPT_FROM_AI_WORDS);
  await expect(interview.getByTestId('interview-follow-up')).toHaveCount(0);
  await expect(box).toHaveValue('The AP lead, usually within a day.');
});

test('kept from the AI: a spoken answer is not written down, and the line says typing works', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { transcribe: [kept], answerFromNotes: [{ answers: [] }] });
  const interview = await questionsTab(page, await sampleProcess(page));
  const box = interview.getByLabel('Your answer, in your own words');
  await box.fill('Typed first.');
  await interview.getByRole('button', { name: 'Speak your answer' }).click();
  await interview.getByRole('button', { name: 'Speak your answer', pressed: true }).click();
  await expect(interview.getByText(KEPT_FROM_AI_WORDS, { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(box).toHaveValue('Typed first.');
});

test('kept from the AI: Discovery\'s first reading of the person\'s own words says why, offers no "Try again", and keeps the words', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { extraction: [kept] });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox and an AP clerk keys them into SAP.');
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await expect(discovery.getByText(KEPT_FROM_AI_WORDS)).toBeVisible({ timeout: 20_000 });
  await expect(discovery.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  const sources = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources.map((x: { key: string }) => x.key), KEY);
  expect(sources).toEqual(['own-1']);
});
