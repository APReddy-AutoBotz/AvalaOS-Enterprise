// Readiness 2.3 (night 2, item 9; awaits the owner's decision): a workspace that keeps Discovery answers and notes
// away from the AI. The server refuses with KEPT_FROM_AI (domain/ai/keepFromAi.ts); here the stand-in refuses as the
// server would, and each screen of the second chat's that reads a person's words says why, offers no "Try again",
// and keeps what was typed so choosing and typing go on. Off by default: no other test sees any of this.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { KEPT_FROM_AI, KEPT_FROM_AI_WORDS, KEPT_SOURCES_LINE } from '../../domain/ai/keepFromAi.ts';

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

test('kept from the AI: one question in Closing the gaps says why, offers no "Try again", and the words stay', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { answerFromNotes: [kept] });
  const assistant = await openGaps(page, await sampleProcess(page));
  await assistant.getByRole('list', { name: 'Questions' }).getByRole('button').first().click();
  const card = assistant.getByTestId('gap-question');
  await card.getByLabel('Or say it').fill('The AP lead does it.');
  await card.getByRole('button', { name: 'Fill in from my answer' }).click();
  await expect(card.getByRole('status').filter({ hasText: KEPT_FROM_AI_WORDS })).toHaveText(KEPT_FROM_AI_WORDS);
  await expect(card.getByRole('button', { name: /try again/i })).toHaveCount(0);
  await expect(card.getByLabel('Or say it')).toHaveValue('The AP lead does it.');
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

// Review of 11 December 2026 (#383): with the setting on, the readings that send source passages leave a person's own
// sources out and read the uploaded documents, and the Sources stage leaves those sources unticked with one line.
// The process holds one uploaded document ("sop") and two sources of a person's own words ("own-1", Discovery's;
// "ans-1", a saved call's), all made up. Each test fails if own-1 or ans-1 is ticked or sent while the setting is on.
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __avalaStandInSent?: { task: string; sentFrom: string[] }[] }).__avalaStandInSent ?? []);

async function withOwnSources(page: Page, keep: boolean): Promise<string> {
  const processUrl = await sampleProcess(page);
  await page.evaluate(({ KEY, keep }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const p = s.processes[0];
    const row = (key: string, title: string, text: string) => ({
      id: `row-${key}`, key, title, fileName: `${key}.txt`, format: 'txt', kind: 'document', inferred: false, segmentCount: 1, warnings: [],
      createdAt: new Date().toISOString(), archived: false, processId: p.id,
      segments: [{ id: `${key}:1`, sourceId: key, kind: 'paragraph', text, locator: { section: '1' } }],
    });
    // The first step's own passage (the sample's SOP), so the step facts read it; then a change (profile facts) and a question (Ask, the look).
    const words = 'Paper invoices received at the Pune office are scanned by the AP Clerk. Currently the team plans to move to a new tool. Who approves invoices above tolerance?';
    s.sources.push(row('sop', 'Invoice SOP (made up)', `UPLOADED ${words}`), row('own-1', 'Described in own words (made up)', `OWNWORDS ${words}`), row('ans-1', 'Call notes (made up)', `ANSWERWORDS ${words}`));
    if (keep) s.keepFromAi = [p.workspaceId];
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, keep });
  return processUrl;
}

test('kept from the AI: the Sources stage leaves a person\'s own sources unticked and says why; the document is ticked', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, {});
  const processUrl = await withOwnSources(page, true);
  await page.goto(`${processUrl}/sources`);
  await expect(page.getByTestId('kept-sources')).toHaveText(KEPT_SOURCES_LINE);
  for (const title of ['Described in own words (made up)', 'Call notes (made up)']) {
    const box = page.getByLabel(`Use ${title} for extraction`);
    await expect(box).not.toBeChecked();
    await expect(box).toBeDisabled();
  }
  await expect(page.getByLabel('Use Invoice SOP (made up) for extraction')).toBeChecked();
  await expect(page.getByRole('button', { name: 'Read 1 source' })).toBeEnabled();
});

test('the setting off: every source is ticked and no line is shown', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, {});
  const processUrl = await withOwnSources(page, false);
  await page.goto(`${processUrl}/sources`);
  await expect(page.getByRole('button', { name: 'Read 3 sources' })).toBeEnabled();
  await expect(page.getByTestId('kept-sources')).toHaveCount(0);
});

test('kept from the AI: the brief\'s reading, Ask Avala\'s Ask tab and the step facts send the document and nothing of a person\'s own words', async ({ page }) => {
  test.setTimeout(180_000);
  await withStandIns(page, { askProcess: [{ sentences: [], missing: 'Not in the record (made up).' }] });
  const processUrl = await withOwnSources(page, true);

  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: /^Read it (again )?from the sources$/ }).click();
  await expect.poll(async () => (await sent(page)).some(c => c.task === 'readBrief'), { timeout: 20_000 }).toBe(true);

  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: /^Ask$/ }).click();
  const box = panel.getByLabel('Your question');
  await box.fill('Who approves invoices above tolerance?');
  await box.press('Enter');
  await expect(panel.getByTestId('ask-turn')).toContainText('Not in the record (made up).', { timeout: 20_000 });
  // The stand-in's record starts afresh with each page load: keep this page's calls before going on.
  const calls = [...(await sent(page))];

  await page.goto(`${processUrl}/assessment`);
  await page.getByRole('tab', { name: /^Inputs/ }).click();
  await page.getByRole('button', { name: 'Read facts from the sources' }).click();
  await expect.poll(async () => (await sent(page)).some(c => c.task === 'stepTraits'), { timeout: 20_000 }).toBe(true);
  calls.push(...(await sent(page)));

  for (const task of ['readBrief', 'askProcess', 'stepTraits']) {
    const mine = calls.filter(c => c.task === task);
    expect(mine.length, task).toBeGreaterThan(0);
    expect(mine.some(c => c.sentFrom.includes('sop')), `${task} reads the document`).toBe(true);
  }
  // No call of any task, the look in the sources and the profile facts included, sent own-1 or ans-1.
  expect(calls.filter(c => c.sentFrom.some(k => /^(own|ans)-\d+$/.test(k)))).toEqual([]);
});

test('the setting off: the same readings send a person\'s own sources too (what the test above would catch)', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, {});
  const processUrl = await withOwnSources(page, false);
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: /^Read it (again )?from the sources$/ }).click();
  await expect.poll(async () => (await sent(page)).find(c => c.task === 'readBrief')?.sentFrom.sort() ?? [], { timeout: 20_000 }).toEqual(['ans-1', 'own-1', 'sop']);
});
