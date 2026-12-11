// "Someone else is running a call on this process" (readiness plan 1.4; overnight plan, round 2, item 10). Awaits the
// owner's decision and its migration. The in-browser store follows the migration's rules: one row per person per
// process, no notes, removed at Save and at Discard, read as gone after the call's length plus one hour.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const NOTHING = { answers: [] };
const QUIET = { questions: [], wanted: [] };
const quiet = { answerFromNotes: Array.from({ length: 10 }, () => NOTHING), discoveryQuestions: Array.from({ length: 10 }, () => QUIET) };
const NOTE = 'Invoices arrive by email every morning.';
type Running = { processId: string; workspaceId: string; userId: string; startedAt: string; minutes: number };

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

/** Another member, Asha Rao, of the process's workspace, with a call of hers that started `ago` minutes earlier. */
async function ashaRunning(page: Page, processUrl: string, ago: number, minutes = 30) {
  const processId = processUrl.split('/').filter(Boolean).at(-1)!;
  await page.evaluate(({ KEY, processId, ago, minutes }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const workspaceId = s.processes.find((p: { id: string }) => p.id === processId).workspaceId;
    s.people ??= {};
    s.people[workspaceId] ??= { members: [{ userId: s.me.id, name: 'Test Analyst', email: s.me.email, role: 'admin', job: null, canApprove: true, since: new Date().toISOString() }], invites: [], audit: [] };
    s.people[workspaceId].members.push({ userId: 'u-asha', name: 'Asha Rao', email: 'asha@example.test', role: 'editor', job: null, canApprove: false, since: new Date().toISOString() });
    s.runningCalls = [{ processId, workspaceId, userId: 'u-asha', startedAt: new Date(Date.now() - ago * 60_000).toISOString(), minutes }];
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, processId, ago, minutes });
  return processId;
}
const running = async (page: Page): Promise<Running[]> => (await memory(page)).runningCalls ?? [];

async function toReview(call: Page) {
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  await expect(call.getByTestId('call-review')).toBeVisible({ timeout: 20_000 });
}

test('another member\'s call is named on the briefing, by name only; mine is noted at Start and removed at Save, hers stays', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, quiet);
  const processUrl = await processWith(page, gold);
  const processId = await ashaRunning(page, processUrl, 5);
  const call = await prepareCall(page, processUrl);
  const line = call.getByTestId('someone-running');
  await expect(line).toContainText('Someone else is running a call on this process: Asha Rao, since ');
  await expect(line).toContainText('You can still start yours. Each Save keeps its own notes, and the second review shows any answer given since its call started.');
  await expect(line).not.toContainText('@');

  await startPanel(call, 45);
  await expect.poll(async () => (await running(call)).filter(r => r.processId === processId).map(r => [r.userId === 'u-asha' ? 'asha' : 'me', r.minutes]).sort())
    .toEqual([['asha', 30], ['me', 45]]);
  const mine = (await running(call)).find(r => r.userId !== 'u-asha')!;
  expect(Object.keys(mine).sort()).toEqual(['minutes', 'processId', 'startedAt', 'userId', 'workspaceId']);

  await addNote(call, NOTE);
  await toReview(call);
  await call.getByTestId('call-review').getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toBeVisible();
  await expect.poll(async () => (await running(call)).map(r => r.userId)).toEqual(['u-asha']);
});

test('Discard removes my running call; a call past its length plus one hour is not named', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, quiet);
  const processUrl = await processWith(page, gold);
  // Asha's 30-minute call started 91 minutes ago: past its time.
  await ashaRunning(page, processUrl, 91);
  const call = await prepareCall(page, processUrl);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await expect(call.getByTestId('someone-running')).toHaveCount(0);

  await startPanel(call, 30);
  await expect.poll(async () => (await running(call)).filter(r => r.userId !== 'u-asha').length).toBe(1);
  await addNote(call, NOTE);
  await toReview(call);
  call.once('dialog', d => d.accept());
  await call.getByRole('button', { name: 'Discard the call' }).click();
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await expect.poll(async () => (await running(call)).filter(r => r.userId !== 'u-asha').length).toBe(0);
});

test('with nobody else on a call there is no line', async ({ page, context }) => {
  await withStandIns(context, quiet);
  const processUrl = await processWith(page, gold);
  const call = await prepareCall(page, processUrl);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await expect(call.getByTestId('someone-running')).toHaveCount(0);
});
