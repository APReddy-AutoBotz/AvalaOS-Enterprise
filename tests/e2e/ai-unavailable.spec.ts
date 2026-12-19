// Every screen of the second chat's that reads with AI, when the AI cannot be used (overnight plan of 9 December
// 2026, second chat, item 1): the platform's key out of credit, a workspace's key refused, the month's allowance used
// up, and the minute's limit. On each: no screen says nothing was found when nothing was read; none promises to try
// again where trying again cannot work; what the person typed stays in the box. The server's refusals are the
// browser tests' stand-in (`standInError`, journey/store/standIns.ts), with the server's own codes and words.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { keyTroubleWords, PLATFORM_UNAVAILABLE } from '../../domain/ai/refused.ts';
import { rateLimitedMessage } from '../../domain/ai/usage.ts';
import { SEVERAL_WORDS } from '../../domain/questions/several.ts';
import { TYPING_STILL_WORKS } from '../../domain/ai/unavailable.ts';
import { plainFailure } from '../../domain/extract/failure.ts';

test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['microphone'],
});

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

const ALLOWANCE = 'This workspace has used its AI allowance for the month.';
const FAILURES = {
  platform: { status: 502, code: 'KEY_NO_CREDIT', message: PLATFORM_UNAVAILABLE },
  key: { status: 502, code: 'KEY_REFUSED', message: keyTroubleWords('refused', 'workspace', true) },
  allowance: { status: 429, code: 'BUDGET_EXCEEDED', message: ALLOWANCE },
  minute: { status: 429, code: 'RATE_LIMITED', message: rateLimitedMessage('person', 40) },
} as const;
type Kind = keyof typeof FAILURES;
const KINDS = Object.keys(FAILURES) as Kind[];
const refusal = (kind: Kind) => ({ standInError: FAILURES[kind] });
// Words that would claim the words were read and said nothing.
const NOTHING_FOUND = /does not answer|do not say|does not settle|does not name|did not answer|nothing to tick|no answer was found/i;
const PROMISE = /try again/i;

const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

/** A process holding the sample, the page at its process URL. */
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

async function openAskPanel(page: Page, processUrl: string, tab: RegExp) {
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: tab }).click();
  return panel;
}

for (const kind of KINDS) {
  const f = FAILURES[kind];
  // What the reading screens of Closing the gaps say: the allowance in their own plain words, the rest as the server says.
  const gapsLine = kind === 'allowance' ? SEVERAL_WORDS.allowance : f.message;

  test(`"Answer several", ${kind}: the server's words, no answers claimed, the words stay`, async ({ page }) => {
    test.setTimeout(120_000);
    await withStandIns(page, { answerFromNotes: [refusal(kind)] });
    const assistant = await openGaps(page, await sampleProcess(page));
    await assistant.getByRole('tab', { name: /^Several at once/ }).click();
    const box = assistant.getByLabel('Your answers');
    await box.fill('Invoices are approved by the AP lead within two days.');
    await assistant.getByRole('button', { name: 'Find the answers' }).click();
    await expect(assistant.getByTestId('several-error')).toHaveText(gapsLine);
    await expect(assistant.getByTestId('proposals')).toHaveCount(0);
    await expect(assistant).not.toContainText(NOTHING_FOUND);
    await expect(box).toHaveValue('Invoices are approved by the AP lead within two days.');
  });

  test(`Closing the gaps on one question, ${kind}: "Fill in from my answer" says why, never that the words settle nothing`, async ({ page }) => {
    test.setTimeout(120_000);
    await withStandIns(page, { answerFromNotes: [refusal(kind)] });
    const assistant = await openGaps(page, await sampleProcess(page));
    await assistant.getByRole('list', { name: 'Questions' }).getByRole('button').first().click();
    const card = assistant.getByTestId('gap-question');
    await card.getByLabel('Or say it').fill('The AP lead does it.');
    await card.getByRole('button', { name: 'Fill in from my answer' }).click();
    await expect(card.getByRole('status').filter({ hasText: gapsLine })).toHaveText(gapsLine);
    await expect(card).not.toContainText(NOTHING_FOUND);
    await expect(card.getByLabel('Or say it')).toHaveValue('The AP lead does it.');
  });

  test(`Ask Avala's Questions tab, ${kind}: the server's words, no follow-up asked, the answer stays in the box`, async ({ page }) => {
    test.setTimeout(120_000);
    await withStandIns(page, { answerFromNotes: [refusal(kind)] });
    const panel = await openAskPanel(page, await sampleProcess(page), /^Questions/);
    const interview = panel.getByTestId('interview');
    const box = interview.getByLabel('Your answer, in your own words');
    await box.fill('The AP lead, usually within a day.');
    await interview.getByRole('button', { name: 'Read my answer' }).click();
    await expect(interview.getByRole('alert')).toHaveText(f.message);
    await expect(interview.getByTestId('interview-follow-up')).toHaveCount(0);
    await expect(interview).not.toContainText(NOTHING_FOUND);
    await expect(box).toHaveValue('The AP lead, usually within a day.');
  });

  test(`Ask Avala's Ask tab, ${kind}: the server's words on the question, and the question back in the box`, async ({ page }) => {
    test.setTimeout(120_000);
    await withStandIns(page, { askProcess: [refusal(kind)] });
    const panel = await openAskPanel(page, await sampleProcess(page), /^Ask$/);
    const box = panel.getByLabel('Your question');
    await box.fill('Who approves the invoices?');
    await box.press('Enter');
    const turn = panel.getByTestId('ask-turn');
    await expect(turn.getByRole('alert')).toHaveText(f.message);
    await expect(box).toHaveValue('Who approves the invoices?');
  });

  test(`a spoken answer, ${kind}: the server's words, and typing still works where speaking cannot soon`, async ({ page }) => {
    test.setTimeout(120_000);
    await withStandIns(page, { transcribe: [refusal(kind)], answerFromNotes: [{ answers: [] }] });
    const panel = await openAskPanel(page, await sampleProcess(page), /^Questions/);
    const interview = panel.getByTestId('interview');
    const box = interview.getByLabel('Your answer, in your own words');
    await box.fill('Typed first.');
    await interview.getByRole('button', { name: 'Speak your answer' }).click();
    await interview.getByRole('button', { name: 'Speak your answer', pressed: true }).click();
    const line = kind === 'allowance' || kind === 'key' ? `${f.message.trim().replace(/([^.!?…])$/, '$1.')} ${TYPING_STILL_WORKS}` : f.message;
    await expect(interview.getByText(line, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(box).toHaveValue('Typed first.');
  });
}

// A reading of the sources: the server stores one sentence for the run (domain/extract/failure.ts). On the platform's
// key or a workspace's, Discovery's first reading says it and offers "Read it", never "Try again".
const RUN = '0123456789abcdef0123456789abcdef';
const SENTENCES = {
  platform: plainFailure({ key: 'passes' }, 'KEY_NO_CREDIT', RUN, 'platform openai HTTP 429'),
  key: plainFailure({ key: 'passes' }, 'KEY_REFUSED', RUN, 'workspace openai HTTP 401'),
};
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order in SAP.';

async function describe(page: Page, replies: unknown) {
  await withStandIns(page, replies);
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  return discovery;
}

for (const kind of ['platform', 'key'] as const) {
  test(`"Tell us in your own words" and Discovery's first reading, ${kind}: the reading's sentence, "Read it", no "Try again"`, async ({ page }) => {
    test.setTimeout(120_000);
    const discovery = await describe(page, { extraction: [{ failedWith: SENTENCES[kind] }] });
    const first = discovery.getByTestId('discovery-first');
    await expect(first.getByRole('alert')).toHaveText(`The last reading stopped. ${SENTENCES[kind]}`, { timeout: 20_000 });
    await expect(first.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await expect(first.getByRole('button', { name: 'Read it' })).toBeVisible();
    await expect(first).not.toContainText(NOTHING_FOUND);
    // The words were kept as a source before anything was read.
    const sources = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources.map((x: { key: string }) => x.key), KEY);
    expect(sources).toEqual(['own-1']);
  });
}

test('"Tell us in your own words", the allowance used up at the reading\'s start: Discovery says so and the words are kept', async ({ page }) => {
  test.setTimeout(120_000);
  const discovery = await describe(page, { extraction: [refusal('allowance')] });
  await expect(discovery.getByTestId('discovery-allowance')).toContainText('This workspace has used its AI allowance for the month, so Ask Avala cannot read words');
  await expect(discovery).not.toContainText(NOTHING_FOUND);
  const sources = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources.map((x: { key: string }) => x.key), KEY);
  expect(sources).toEqual(['own-1']);
});

test('reading sources on the Sources stage, the platform\'s key out of credit: the sentence, and no promise to try again', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { extraction: [{ failedWith: SENTENCES.platform }] });
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles(['eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt']);
  await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'The last reading stopped.' })).toHaveText(`The last reading stopped. ${SENTENCES.platform}`, { timeout: 20_000 });
  await expect(page.getByRole('alert').filter({ hasText: 'The last reading stopped.' })).not.toContainText(PROMISE);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});
