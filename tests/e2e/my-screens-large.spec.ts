// Named apart from the third chat's large-process.spec.ts (review of 10 December 2026).
// A large process on the second chat's screens (night 2 of 9 to 10 December 2026, item 3): 150 steps, 400 open
// questions and 40 sources, made up (eval/large/model.ts). Each screen opens and answers within a time a person can
// work with, and "Answer several" works through the questions that can wait in parts of 30. The times are printed for
// the report; the bounds are wide for a slow machine. The AI is the browser tests' stand-in.
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { largeModel, largeSources } from '../../eval/large/model.ts';

const KEY = 'avala.journey.memory.v1';
const BOUND_MS = 10_000;

async function largeProcess(page: Page): Promise<string> {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  const processId = processUrl.split('/').pop()!;
  await page.evaluate(({ model, sources, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = model;
    s.sources.push(...sources);
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model: largeModel(), sources: largeSources(processId, new Date().toISOString()), KEY });
  return processUrl;
}

/** How long from the start of an action until `until` is true, in ms; fails past the bound. */
async function timed(what: string, act: () => Promise<unknown>, until: () => Promise<unknown>): Promise<number> {
  const start = Date.now();
  await act();
  await until();
  const ms = Date.now() - start;
  console.log(`large process: ${what} in ${ms} ms`);
  expect(ms, what).toBeLessThan(BOUND_MS);
  return ms;
}

test('a large process: Sources, Process, Assessment and Closing the gaps open and answer within the bound', async ({ page }) => {
  test.setTimeout(240_000);
  const processUrl = await largeProcess(page);
  await timed('Sources with 40 sources', () => page.goto(`${processUrl}/sources`), () => expect(page.getByTestId('source-row')).toHaveCount(40, { timeout: BOUND_MS }));
  await timed('Process with 150 steps', () => page.goto(`${processUrl}/process`), () => expect(page.getByLabel(/^Name of step \d+$/)).toHaveCount(150, { timeout: BOUND_MS }));
  // An edit on the large process saves.
  await timed('a step renamed and saved', async () => {
    const first = page.getByLabel(/^Name of step \d+$/).first();
    await first.fill('Claims step 001: open the claim');
    await first.press('Enter');
  }, () => expect(page.getByTestId('save-state')).toHaveText('All changes saved', { timeout: BOUND_MS }));
  await timed('Assessment', () => page.goto(`${processUrl}/assessment`), () => expect(page.getByTestId('questions-line')).toBeVisible({ timeout: BOUND_MS }));
  const assistant = page.getByTestId('gaps-assistant');
  await timed('Closing the gaps opened', () => page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click(), () => expect(assistant).toBeVisible({ timeout: BOUND_MS }));
  await timed('what can wait, listed', () => assistant.getByTestId('gaps-view-wait').click(),
    () => expect(assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /Made-up large question 300/ })).toBeVisible({ timeout: BOUND_MS }));
  await assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /Made-up large question 300/ }).click();
  const card = assistant.getByTestId('gap-question');
  await card.getByLabel('Answer').fill('By the claims lead.');
  await timed('an answer saved', () => card.getByRole('button', { name: 'Save answer' }).click(), async () => {
    await expect.poll(() => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model.openQuestions
      .find((q: { question: string }) => q.question.startsWith('Made-up large question 300')).status, KEY), { timeout: BOUND_MS }).toBe('answered');
  });
});

test('a large process: "Answer several" works through what can wait in parts of 30', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: [{ answers: [] }] }; });
  const processUrl = await largeProcess(page);
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const assistant = page.getByTestId('gaps-assistant');
  await assistant.getByTestId('gaps-view-wait').click();
  const tab = assistant.getByRole('tab', { name: /^Several at once \(\d+\)$/ });
  const count = Number((await tab.textContent())!.match(/\((\d+)\)/)![1]);
  expect(count).toBeGreaterThan(300);
  await tab.click();
  await assistant.getByLabel('Your answers').fill('Nothing here answers these.');
  // The page's own look in the sources uses the same task when it opens (at most three calls): count only what
  // "Answer several" sends, once the look has settled.
  const asked = () => page.evaluate(() => ((window as unknown as { __avalaStandInLog?: { task: string }[] }).__avalaStandInLog ?? []).filter(c => c.task === 'answerFromNotes').length);
  let before = await asked();
  await expect.poll(async () => { await page.waitForTimeout(500); const now = await asked(); const settled = now === before; before = now; return settled; }, { timeout: 20_000 }).toBe(true);
  await timed(`"Answer several" over ${count} questions`, () => assistant.getByRole('button', { name: 'Find the answers' }).click(),
    () => expect(assistant.getByTestId('proposals')).toBeVisible({ timeout: BOUND_MS * 3 }));
  expect((await asked()) - before).toBe(Math.ceil(count / 30));
});

test('a large process: Ask Avala\'s Questions and Discovery tabs open within the bound', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: [{ answers: [] }] }; });
  const processUrl = await largeProcess(page);
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await timed('the Questions tab', () => panel.getByRole('tab', { name: /^Questions/ }).click(), () => expect(panel.getByTestId('interview-question')).toBeVisible({ timeout: BOUND_MS }));
  await timed('the Discovery tab', () => panel.getByRole('tab', { name: /^Discovery/ }).click(), () => expect(panel.getByTestId('discovery')).toBeVisible({ timeout: BOUND_MS }));
});
