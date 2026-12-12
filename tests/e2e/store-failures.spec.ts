// Night 2 of 9 to 10 December 2026, second chat, item 1: the second chat's screens when a save or a load fails apart
// from the AI. Four failures: the server cannot be reached, the session has ended, someone else changed it first, the
// person has no access. Each screen says which in the one set of plain words (domain/site/trouble.ts), never the
// server's or the browser's own text, and nothing is saved. The failures are the test build's one way to make the
// store fail (`window.__avalaTrouble = { kind, methods }`, journey/store/troubleForTests.ts): the named store calls throw
// what the live store throws in that case while it is set.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { TROUBLE_WORDS, type TroubleKind } from '../../domain/site/trouble.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

const KINDS: TroubleKind[] = ['unreachable', 'session', 'changed', 'access'];
// The browser's or the server's own words never reach the screen.
const RAW = /Failed to fetch|JWT|row-level security|PGRST|JSON object requested/;

/** The store's named calls fail in this way from the page's start until `clear`. */
const trouble = (page: Page, kind: TroubleKind, methods: string[]) => page.addInitScript(t => { (window as unknown as { __avalaTrouble: unknown }).__avalaTrouble = t; }, { kind, methods });
const clear = (page: Page) => page.evaluate(() => { delete (window as unknown as { __avalaTrouble?: unknown }).__avalaTrouble; });
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working')?.model ?? null, KEY);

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

for (const kind of KINDS) {
  test(`Sources, ${kind}: a file that could not be saved says why in plain words, and is not listed`, async ({ page }) => {
    test.setTimeout(90_000);
    await trouble(page, kind, ['addSource']);
    await signInAndCreateProcess(page);
    await page.getByLabel('Upload source files').setInputFiles(['eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt']);
    const note = page.getByTestId('upload-note');
    await expect(note).toContainText(TROUBLE_WORDS[kind], { timeout: 20_000 });
    await expect(note).not.toContainText(RAW);
    await expect(page.getByTestId('source-row')).toHaveCount(0);
  });

  test(`Process, ${kind}: an edit that could not be saved says why in plain words`, async ({ page }) => {
    test.setTimeout(90_000);
    await trouble(page, kind, ['savePatch']);
    await signInAndCreateProcess(page);
    await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
    await page.getByRole('button', { name: 'Start the process model' }).click();
    await page.getByRole('tab', { name: /^Roles and systems/ }).click();
    await page.getByLabel('New role', { exact: true }).fill('AP Clerk');
    await page.getByRole('button', { name: 'Add role' }).click();
    await expect(page.getByRole('alert').filter({ hasText: TROUBLE_WORDS[kind] })).toHaveText(TROUBLE_WORDS[kind]);
    expect((await working(page)).roles).toEqual([]);
  });

  test(`Closing the gaps, ${kind}: an answer that could not be saved says why in plain words, and the question stays open`, async ({ page }) => {
    test.setTimeout(120_000);
    const processUrl = await sampleProcess(page);
    await trouble(page, kind, ['savePatch']);
    await page.goto(`${processUrl}/assessment`);
    await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
    const assistant = page.getByTestId('gaps-assistant');
    await assistant.getByTestId('gaps-view-wait').click();
    await assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /vendor credit notes/ }).click();
    const card = assistant.getByTestId('gap-question');
    await card.getByLabel('Answer').fill('Credit notes go to the AP lead.');
    await card.getByRole('button', { name: 'Save answer' }).click();
    await expect(page.getByRole('alert').filter({ hasText: TROUBLE_WORDS[kind] })).toHaveText(TROUBLE_WORDS[kind]);
    const q = (await working(page)).openQuestions.find((x: { question: string }) => x.question === 'How are vendor credit notes processed?');
    expect(q.status).toBe('open');
  });

  test(`Discovery, ${kind}: "Save and read it" that could not save says why in plain words, and the words stay`, async ({ page }) => {
    test.setTimeout(90_000);
    // The opening form's choice is saved first (savePatch); then the words as a source (addSource).
    await trouble(page, kind, kind === 'changed' ? ['savePatch'] : ['addSource']);
    await withStandIns(page, { extraction: [gold] });
    await signInAndCreateProcess(page);
    await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
    const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
    await discovery.getByLabel('Assess it and document it').check();
    await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox.');
    await discovery.getByRole('button', { name: 'Save and read it' }).click();
    const line = TROUBLE_WORDS[kind];
    await expect(discovery.getByRole('alert').filter({ hasText: line })).toHaveText(line);
    await expect(discovery).not.toContainText(RAW);
    await expect(discovery.getByLabel('In your own words')).toHaveValue('Supplier invoices arrive in the AP shared mailbox.');
  });
}

// Ask Avala reads with the AI; a failure to reach the server, an ended session or no access is not the AI's. Someone
// saving first does not apply: reading saves nothing (the save after it is the editor tested above).
for (const kind of ['unreachable', 'session', 'access'] as const) {
  test(`Ask Avala's Ask tab, ${kind}: the question says why in plain words and goes back into the box`, async ({ page }) => {
    test.setTimeout(120_000);
    const processUrl = await sampleProcess(page);
    await withStandIns(page, { askProcess: [{ sentences: [] }] });
    await trouble(page, kind, ['runAiTask']);
    await page.goto(`${processUrl}/process`);
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    const panel = page.getByTestId('ask-panel');
    await panel.getByRole('tab', { name: /^Ask$/ }).click();
    const box = panel.getByLabel('Your question');
    await box.fill('Who approves the invoices?');
    await box.press('Enter');
    await expect(panel.getByTestId('ask-turn').getByRole('alert')).toHaveText(TROUBLE_WORDS[kind]);
    await expect(box).toHaveValue('Who approves the invoices?');
  });

  test(`Ask Avala's Questions tab, ${kind}: the reading says why in plain words and the answer stays`, async ({ page }) => {
    test.setTimeout(120_000);
    const processUrl = await sampleProcess(page);
    await withStandIns(page, { answerFromNotes: [{ answers: [] }] });
    await trouble(page, kind, ['runAiTask']);
    await page.goto(`${processUrl}/process`);
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    const panel = page.getByTestId('ask-panel');
    await panel.getByRole('tab', { name: /^Questions/ }).click();
    const interview = panel.getByTestId('interview');
    const box = interview.getByLabel('Your answer, in your own words');
    await box.fill('The AP lead, usually within a day.');
    await interview.getByRole('button', { name: 'Read my answer' }).click();
    await expect(interview.getByRole('alert')).toHaveText(TROUBLE_WORDS[kind]);
    await expect(box).toHaveValue('The AP lead, usually within a day.');
  });
}

test('once the failure has passed, the next save works as before', async ({ page }) => {
  test.setTimeout(90_000);
  await trouble(page, 'unreachable', ['savePatch']);
  await signInAndCreateProcess(page);
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await page.getByRole('tab', { name: /^Roles and systems/ }).click();
  await page.getByLabel('New role', { exact: true }).fill('AP Clerk');
  await page.getByRole('button', { name: 'Add role' }).click();
  await expect(page.getByRole('alert').filter({ hasText: TROUBLE_WORDS.unreachable })).toHaveText(TROUBLE_WORDS.unreachable);
  await clear(page);
  await page.getByLabel('New role', { exact: true }).fill('AP Team Lead');
  await page.getByRole('button', { name: 'Add role' }).click();
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
  expect((await working(page)).roles.map((r: { name: string }) => r.name)).toContain('AP Team Lead');
});
