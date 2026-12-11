// The screens know the setting before a person tries (#383, choice 3B; night of 11 to 12 December 2026, second
// chat, block 1). With the workspace keeping a person's words from the AI, each place on my screens that would read
// or hear them shows one line instead, and nothing is sent to the AI. With it off, each offers what it offers today.
// Made-up process and words only. Each test fails if a place offers to read or hear a person's words with the
// setting on (or stops offering it with the setting off), or if a call to the AI is made.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { KEPT_LINES } from '../../domain/questions/keptOffers.ts';

test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['microphone'],
});

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt. (Made up.)';
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __avalaStandInLog?: unknown[] }).__avalaStandInLog ?? []);

/** Switch the setting for the signed-in person's workspace, as an admin would in Settings → AI (#417). */
const keep = (page: Page, on: boolean) => page.evaluate(({ KEY, on }) => {
  const s = JSON.parse(localStorage.getItem(KEY)!);
  const ws = s.processes[0].workspaceId;
  s.keepFromAi = on ? [ws] : [];
  localStorage.setItem(KEY, JSON.stringify(s));
}, { KEY, on });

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
  const assistant = page.getByTestId('gaps-assistant');
  await assistant.getByRole('list', { name: 'Questions' }).getByRole('button').first().click();
  return assistant;
}

async function askTab(page: Page, tab: RegExp | null) {
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  // On a process with no steps, Discovery is the panel's only view, with no tabs.
  if (tab) await panel.getByRole('tab', { name: tab }).click();
  return panel;
}

test('kept: Closing the gaps offers no "Several at once", no "Fill in from my answer" and no microphone, each with its line', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, {});
  const processUrl = await sampleProcess(page);
  await keep(page, true);
  const assistant = await openGaps(page, processUrl);
  await expect(assistant.getByTestId('kept-several')).toHaveText(KEPT_LINES.several);
  await expect(assistant.getByRole('tab', { name: /^Several at once/ })).toHaveCount(0);
  const card = assistant.getByTestId('gap-question');
  await expect(card.getByTestId('kept-fill')).toHaveText(KEPT_LINES.fill);
  await expect(card.getByRole('button', { name: 'Fill in from my answer' })).toHaveCount(0);
  await expect(assistant.getByRole('button', { name: 'Speak your answer' })).toHaveCount(0);
  // Choosing still works: Save is there, and nothing went to the AI.
  await expect(card.getByRole('button', { name: 'Save answer' })).toBeVisible();
  expect(await calls(page)).toEqual([]);
});

test('kept: Ask Avala\'s Questions tab reads no answer, has no microphone and no "Answer several", with its line', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, {});
  const processUrl = await sampleProcess(page);
  await keep(page, true);
  await page.goto(`${processUrl}/process`);
  const interview = (await askTab(page, /^Questions/)).getByTestId('interview');
  await expect(interview.getByTestId('kept-interview')).toHaveText(KEPT_LINES.interview);
  await expect(interview.getByRole('button', { name: 'Read my answer' })).toHaveCount(0);
  await expect(interview.getByRole('button', { name: 'Speak your answer' })).toHaveCount(0);
  await expect(interview.getByTestId('interview-several')).toHaveCount(0);
  await expect(interview.getByRole('button', { name: 'Skip' })).toBeVisible();
  expect(await calls(page)).toEqual([]);
});

test('kept: "Tell us in your own words" keeps the words without reading them, and Discovery cannot read a description', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, {});
  await signInAndCreateProcess(page);
  await keep(page, true);
  await page.reload();
  const own = page.getByTestId('own-words');
  await expect(own.getByTestId('kept-start-with-ask')).toHaveText(KEPT_LINES.startWithAsk);
  await expect(own.getByRole('button', { name: 'Start with Ask Avala' })).toHaveCount(0);
  await expect(own.getByTestId('no-voice')).toHaveText(KEPT_LINES.voice);
  await expect(own.getByRole('button', { name: 'Speak your answer' })).toHaveCount(0);
  await own.getByLabel('In your own words').fill(WORDS);
  await expect(own).toContainText(KEPT_LINES.ownWordsKept);

  const discovery = (await askTab(page, null)).getByTestId('discovery');
  await expect(discovery.getByTestId('kept-describe')).toHaveText(KEPT_LINES.describe);
  await expect(discovery.getByRole('button', { name: 'Save and read it' })).toHaveCount(0);
  await expect(discovery.getByLabel('In your own words')).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
});

test('kept after a first reading: Discovery\'s cards and its update read nothing, and the answers kept stay kept', async ({ page }) => {
  test.setTimeout(180_000);
  await withStandIns(page, { extraction: [gold], discoveryQuestions: [{ questions: [], wanted: [] }, { questions: [], wanted: [] }] });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  let discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await expect(discovery.getByTestId('discovery-steps')).toBeVisible({ timeout: 20_000 });
  await discovery.getByRole('button', { name: 'Start the process from this' }).click();
  await expect(discovery.getByTestId('discovery-card')).toBeVisible({ timeout: 20_000 });

  // Switched on now, with an answer about the shape already kept with the session (made up): it stays kept.
  const kept = { key: 'end', question: 'When is a case finished: what is the last thing that happens?', words: 'When the invoice is paid. (Made up.)', at: new Date().toISOString() };
  await page.evaluate(({ KEY, kept }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.keepFromAi = [s.processes[0].workspaceId];
    const session = s.discovery[0];
    const state = typeof session.state === 'string' ? JSON.parse(session.state) : session.state;
    state.waiting = [...(state.waiting ?? []), kept];
    session.state = state;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, kept });
  await page.reload();
  discovery = (await askTab(page, /^Discovery/)).getByTestId('discovery');
  await expect(discovery.getByTestId('kept-update')).toHaveText(KEPT_LINES.update);
  await expect(discovery.getByRole('button', { name: /^Update the draft from your answers/ })).toHaveCount(0);
  await expect(discovery.getByTestId('discovery-waiting')).toContainText('1 answer is not in the draft yet.');

  // Skip to a card answered in words: its line in place of "Read my answer", and no microphone anywhere.
  const card = discovery.getByTestId('discovery-card');
  for (let i = 0; i < 40 && !(await card.getByTestId('kept-card').count()); i++) await card.getByRole('button', { name: 'Skip' }).click();
  await expect(card.getByTestId('kept-card')).toHaveText(KEPT_LINES.card);
  await expect(card.getByRole('button', { name: 'Read my answer' })).toHaveCount(0);
  await expect(discovery.getByRole('button', { name: 'Speak your answer' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Not known, ask someone' })).toBeVisible();
  expect(await calls(page)).toEqual([]);
  const waiting = await page.evaluate(KEY => { const s = JSON.parse(localStorage.getItem(KEY)!).discovery[0].state; return (typeof s === 'string' ? JSON.parse(s) : s).waiting.map((w: { key: string }) => w.key); }, KEY);
  expect(waiting).toEqual(['end']);
});

test('the setting off: every one of those places offers what it offers today, with no line', async ({ page }) => {
  test.setTimeout(180_000);
  await withStandIns(page, {});
  await signInAndCreateProcess(page);
  const own = page.getByTestId('own-words');
  await expect(own.getByRole('button', { name: 'Start with Ask Avala' })).toBeVisible();
  await expect(own.getByRole('button', { name: 'Speak your answer' })).toBeVisible();
  const discovery = (await askTab(page, null)).getByTestId('discovery');
  await expect(discovery.getByRole('button', { name: 'Save and read it' })).toBeVisible();
  await page.keyboard.press('Escape');

  const processUrl = page.url().replace(/\/sources.*$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });
  const assistant = await openGaps(page, processUrl);
  await expect(assistant.getByRole('tab', { name: /^Several at once/ })).toBeVisible();
  await expect(assistant.getByTestId('gap-question').getByRole('button', { name: 'Fill in from my answer' })).toBeVisible();
  await expect(assistant.getByRole('button', { name: 'Speak your answer' }).first()).toBeVisible();

  await page.goto(`${processUrl}/process`);
  const interview = (await askTab(page, /^Questions/)).getByTestId('interview');
  await expect(interview.getByRole('button', { name: 'Read my answer' })).toBeVisible();
  await expect(interview.getByRole('button', { name: 'Speak your answer' })).toBeVisible();
  for (const id of ['kept-several', 'kept-fill', 'kept-interview', 'kept-describe', 'kept-start-with-ask', 'kept-card', 'kept-update', 'kept-again']) await expect(page.getByTestId(id)).toHaveCount(0);
});
