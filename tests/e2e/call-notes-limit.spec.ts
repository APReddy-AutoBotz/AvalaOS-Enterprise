// The notes' limit raised with the call's length (readiness plan 5.2; overnight plan, round 2, item 10): 20,000
// characters for each 30 minutes, so a 60-minute call keeps 40,000. Awaits a call replay before it is merged.
// No AI run: the browser tests' stand-in answers every reading with nothing.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const NOTHING = { answers: [] };
const QUIET = { questions: [], wanted: [] };
const FULL = "This call's notes are full. End the call to keep them.";
/** A made-up note of 2,000 characters, the most one note holds. */
const long = (i: number) => `Made-up note ${i}: ${'the made-up clerk checks a made-up claim and files it '.repeat(40)}`.slice(0, 2_000).trim();
const quiet = { answerFromNotes: Array.from({ length: 30 }, () => NOTHING), discoveryQuestions: Array.from({ length: 30 }, () => QUIET) };

type Logged = { task: string; answered: boolean };
const standInLog = (page: Page) => page.evaluate(() => (window as unknown as { __avalaStandInLog?: Logged[] }).__avalaStandInLog ?? []);
const reads = async (page: Page) => (await standInLog(page)).filter(c => c.task === 'answerFromNotes').length;
const memory = (page: Page) => page.evaluate(K => JSON.parse(localStorage.getItem(K)!), KEY);
const working = (m: any) => m.revisions.find((r: { state: string }) => r.state === 'working').model;

/** An answer the stand-in gives whenever the reading sends both the question and the note with these words. */
const said = (question: string, note: string, value: string, excerpt = note) =>
  ({ questionId: `@${question}`, value, interface: '', certainty: 'stated', segmentId: `@${note}`, excerpt });

async function withStandIns(context: BrowserContext, r: unknown) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, r);
}

async function processWith(page: Page, model: unknown) {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model, KEY });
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

/** The briefing's choices, then the panel: who is on the call and how long it is planned for. */
async function startPanel(call: Page, minutes: 30 | 45 | 60, people: string[] = ['Process owner or SME']) {
  for (const p of people) await call.getByRole('checkbox', { name: p, exact: true }).check();
  await call.getByRole('button', { name: `${minutes} minutes` }).click();
  await expect(call.getByRole('button', { name: `${minutes} minutes` })).toHaveAttribute('aria-pressed', 'true');
  await call.getByTestId('start-panel').click();
  const panel = call.getByTestId('call-panel');
  await expect(panel).toBeVisible();
  return panel;
}

async function addNote(call: Page, text: string) {
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill(text);
  await box.press('Enter');
  await expect(call.getByTestId('notes')).toContainText(text);
}

/** Adds notes of 2,000 characters until `count` are in; each is shown as kept. */
async function addLong(call: Page, count: number, from = 0) {
  for (let i = from; i < from + count; i++) await addNote(call, long(i));
}

async function oneTooMany(call: Page, panel: ReturnType<Page['locator']>) {
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill('One note too many.');
  await box.press('Enter');
  await expect(panel.getByTestId('notes-full')).toHaveText(FULL);
  await expect(call.getByTestId('notes')).not.toContainText('One note too many.');
  await expect(box).toHaveValue('One note too many.');
}

test('a 60-minute call keeps 40,000 characters of notes: nearly full from 32,000, full past 40,000, and the notes kept through a reload', async ({ page, context }) => {
  test.setTimeout(240_000);
  await withStandIns(context, quiet);
  const processUrl = await processWith(page, gold);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call, 60);

  // Past today's 20,000 characters, with nothing said yet.
  await addLong(call, 11);
  await expect(panel.getByTestId('notes-full')).toHaveCount(0);
  await expect(panel.getByTestId('nearly-full')).toHaveCount(0);
  // From 80% of 40,000.
  await addLong(call, 5, 11);
  await expect(panel.getByTestId('nearly-full')).toContainText('Your notes are nearly full: 8,000 characters or 284 notes left.');
  await addLong(call, 4, 16);
  await oneTooMany(call, panel);

  // The kept call, read back after a reload, holds all twenty.
  await call.reload();
  await call.getByRole('button', { name: 'Continue' }).click();
  await expect(call.getByTestId('call-panel')).toBeVisible();
  await expect(call.getByTestId('notes').locator('li')).toHaveCount(20);
});

test('a 30-minute call is full past 20,000 characters, as before', async ({ page, context }) => {
  test.setTimeout(180_000);
  await withStandIns(context, quiet);
  const processUrl = await processWith(page, gold);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call, 30);
  await addLong(call, 10);
  await expect(panel.getByTestId('nearly-full')).toContainText('Your notes are nearly full: 0 characters or 290 notes left.');
  await oneTooMany(call, panel);
});
