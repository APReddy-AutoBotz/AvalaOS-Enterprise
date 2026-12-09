// Night 2 of 9 to 10 December 2026, second chat, item 1: the second chat's screens when a save or a load fails apart
// from the AI. Four failures: the server cannot be reached, the session has ended, someone else saved first, the
// person has no access any more. Each screen says which in plain words (domain/workspace/storeFailure.ts), never the
// server's or the browser's own text, and nothing is saved. The failures are the test build's stand-in for the server
// (`window.__avalaFaults`, journey/store/standIns.ts): the named store call throws once per failure listed, as the live
// store would, then works as before.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { STORE_FAILURE_WORDS } from '../../domain/workspace/storeFailure.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

const FAULT = {
  offline: { status: 0, message: 'TypeError: Failed to fetch' },
  signedOut: { status: 401, message: 'JWT expired', code: 'PGRST301' },
  stale: { status: 409, message: 'The draft changed since you opened it. Reload and try again.' },
  forbidden: { status: 403, message: 'new row violates row-level security policy for table "process_revisions"' },
} as const;
type Kind = keyof typeof FAULT;
const KINDS = Object.keys(FAULT) as Kind[];
// The browser's or the server's own words never reach the screen.
const RAW = /Failed to fetch|JWT|row-level security|PGRST|draft changed since you opened it/;

/** The faults for one store call: twice for a save that is tried again once after "someone saved first". */
const faults = (page: Page, calls: Record<string, unknown[]>) => page.addInitScript(f => { (window as unknown as { __avalaFaults: unknown }).__avalaFaults = f; }, calls);
const times = (kind: Kind) => (kind === 'stale' ? [FAULT[kind], FAULT[kind]] : [FAULT[kind]]);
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
    await faults(page, { addSource: times(kind) });
    await signInAndCreateProcess(page);
    await page.getByLabel('Upload source files').setInputFiles(['eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt']);
    const note = page.getByTestId('upload-note');
    await expect(note).toContainText(kind === 'stale' ? STORE_FAILURE_WORDS.save.stale : STORE_FAILURE_WORDS.save[kind], { timeout: 20_000 });
    await expect(note).not.toContainText(RAW);
    await expect(page.getByTestId('source-row')).toHaveCount(0);
  });

  test(`Process, ${kind}: an edit that could not be saved says why in plain words`, async ({ page }) => {
    test.setTimeout(90_000);
    await faults(page, { savePatch: times(kind) });
    await signInAndCreateProcess(page);
    await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
    await page.getByRole('button', { name: 'Start the process model' }).click();
    await page.getByRole('tab', { name: /^Roles and systems/ }).click();
    await page.getByLabel('New role', { exact: true }).fill('AP Clerk');
    await page.getByRole('button', { name: 'Add role' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'not saved' });
    await expect(alert).toHaveText(STORE_FAILURE_WORDS.save[kind]);
    expect((await working(page)).roles).toEqual([]);
  });

  test(`Closing the gaps, ${kind}: an answer that could not be saved says why in plain words, and the question stays open`, async ({ page }) => {
    test.setTimeout(120_000);
    const processUrl = await sampleProcess(page);
    await faults(page, { savePatch: times(kind) });
    await page.goto(`${processUrl}/assessment`);
    await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
    const assistant = page.getByTestId('gaps-assistant');
    await assistant.getByTestId('gaps-view-wait').click();
    await assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /vendor credit notes/ }).click();
    const card = assistant.getByTestId('gap-question');
    await card.getByLabel('Answer').fill('Credit notes go to the AP lead.');
    await card.getByRole('button', { name: 'Save answer' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'not saved' })).toHaveText(STORE_FAILURE_WORDS.save[kind]);
    const q = (await working(page)).openQuestions.find((x: { question: string }) => x.question === 'How are vendor credit notes processed?');
    expect(q.status).toBe('open');
  });

  test(`Discovery, ${kind}: "Save and read it" that could not save says why in plain words, and the words stay`, async ({ page }) => {
    test.setTimeout(90_000);
    // The opening form's choice is saved first (savePatch); then the words as a source (addSource).
    await faults(page, kind === 'stale' ? { savePatch: times(kind) } : { addSource: times(kind) });
    await withStandIns(page, { extraction: [gold] });
    await signInAndCreateProcess(page);
    await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
    const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
    await discovery.getByLabel('Assess it and document it').check();
    await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox.');
    await discovery.getByRole('button', { name: 'Save and read it' }).click();
    const line = kind === 'stale' ? STORE_FAILURE_WORDS.save.stale : STORE_FAILURE_WORDS.load[kind];
    await expect(discovery.getByRole('alert').filter({ hasText: line })).toHaveText(line);
    await expect(discovery).not.toContainText(RAW);
    await expect(discovery.getByLabel('In your own words')).toHaveValue('Supplier invoices arrive in the AP shared mailbox.');
  });
}

// Ask Avala reads with the AI; a failure to reach the server, an ended session or no access is not the AI's. Someone
// saving first does not apply: reading saves nothing (the save after it is the editor tested above).
for (const kind of ['offline', 'signedOut', 'forbidden'] as const) {
  test(`Ask Avala's Ask tab, ${kind}: the question says why in plain words and goes back into the box`, async ({ page }) => {
    test.setTimeout(120_000);
    const processUrl = await sampleProcess(page);
    await withStandIns(page, { askProcess: [{ sentences: [] }] });
    await faults(page, { runAiTask: times(kind) });
    await page.goto(`${processUrl}/process`);
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    const panel = page.getByTestId('ask-panel');
    await panel.getByRole('tab', { name: /^Ask$/ }).click();
    const box = panel.getByLabel('Your question');
    await box.fill('Who approves the invoices?');
    await box.press('Enter');
    await expect(panel.getByTestId('ask-turn').getByRole('alert')).toHaveText(STORE_FAILURE_WORDS.load[kind]);
    await expect(box).toHaveValue('Who approves the invoices?');
  });

  test(`Ask Avala's Questions tab, ${kind}: the reading says why in plain words and the answer stays`, async ({ page }) => {
    test.setTimeout(120_000);
    const processUrl = await sampleProcess(page);
    await withStandIns(page, { answerFromNotes: [{ answers: [] }] });
    await faults(page, { runAiTask: times(kind) });
    await page.goto(`${processUrl}/process`);
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    const panel = page.getByTestId('ask-panel');
    await panel.getByRole('tab', { name: /^Questions/ }).click();
    const interview = panel.getByTestId('interview');
    const box = interview.getByLabel('Your answer, in your own words');
    await box.fill('The AP lead, usually within a day.');
    await interview.getByRole('button', { name: 'Read my answer' }).click();
    await expect(interview.getByRole('alert')).toHaveText(STORE_FAILURE_WORDS.load[kind]);
    await expect(box).toHaveValue('The AP lead, usually within a day.');
  });
}

test('a failure listed once is used once: the next save works as before', async ({ page }) => {
  test.setTimeout(90_000);
  await faults(page, { savePatch: [FAULT.offline] });
  await signInAndCreateProcess(page);
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await page.getByRole('tab', { name: /^Roles and systems/ }).click();
  await page.getByLabel('New role', { exact: true }).fill('AP Clerk');
  await page.getByRole('button', { name: 'Add role' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'not saved' })).toHaveText(STORE_FAILURE_WORDS.save.offline);
  await page.getByLabel('New role', { exact: true }).fill('AP Team Lead');
  await page.getByRole('button', { name: 'Add role' }).click();
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
  expect((await working(page)).roles.map((r: { name: string }) => r.name)).toContain('AP Team Lead');
});
