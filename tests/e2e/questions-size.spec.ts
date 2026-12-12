// Questions at size on the screens (plan of 12 to 13 December 2026, second chat, block 3): Closing the gaps, Ask
// Avala's Questions tab and Discovery on the big made-up process (150 steps, 80 open questions and 200 answered) and
// with 400 open (domain/questions/fixtures/manyOpen.ts). Each is timed from the action to what the person waits for and
// must stay within its limit; what a person sees is counted against the domain's lists. The times are written to the
// test's annotations. The lists themselves are timed in domain/questions/size.test.ts.
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { withOpen } from '../../domain/questions/fixtures/manyOpen.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { triage } from '../../domain/questions/triage.ts';
import { FIRST_LIST, planQuestions } from '../../domain/questions/firstList.ts';

const KEY = 'avala.journey.memory.v1';
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
/** The limits, in milliseconds, on the CI runner. */
const LIMIT = { gaps: 6_000, waitList: 4_000, questionsTab: 6_000, discovery: 8_000, skip: 3_000 };

async function timed(name: string, act: () => Promise<unknown>, wait: () => Promise<unknown>): Promise<number> {
  const t0 = Date.now();
  await act();
  await wait();
  const ms = Date.now() - t0;
  test.info().annotations.push({ type: 'timing', description: `${name}: ${ms} ms` });
  console.log(`questions at size: ${name} ${ms} ms`);
  return ms;
}

for (const open of [80, 400]) {
  test(`${open} open questions and 200 answered: Closing the gaps, the Questions tab and Discovery, each within its limit`, async ({ page }) => {
    test.setTimeout(180_000);
    const model = withOpen(open);
    const plan = planQuestions(triage(model, assessProcess(model)), model);
    // Discovery is offered where the AI is: the browser tests' stand-in, which no step here calls.
    await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { discoveryQuestions: [{ questions: [], wanted: [] }] });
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
    await page.reload();

    // Closing the gaps: the first list at its cap, the rest can wait, every one listed and numbered in full.
    await stage(page, 'Documents');
    const assistant = page.getByTestId('gaps-assistant');
    expect(await timed(`${open} open, Closing the gaps`, () => page.getByTestId('gaps-banner').getByRole('button', { name: 'Answer them' }).click(), () => expect(assistant.getByTestId('gaps-count')).toBeVisible({ timeout: 20_000 }))).toBeLessThan(LIMIT.gaps);
    await expect(assistant.getByTestId('gaps-view-now')).toContainText(String(FIRST_LIST.cap));
    await expect(assistant.getByTestId('gaps-view-wait')).toContainText(String(plan.wait.length));
    const list = assistant.getByRole('list', { name: 'Questions' });
    expect(await timed(`${open} open, can wait (${plan.wait.length})`, () => assistant.getByTestId('gaps-view-wait').click(), () => expect(list.locator('li')).toHaveCount(plan.wait.length))).toBeLessThan(LIMIT.waitList);
    // The last number fits its place: "117." and "437." do not run into the question.
    const last = list.locator('li').last().getByTestId('gap-number');
    await expect(last).toHaveText(`${plan.wait.length}.`);
    expect(await last.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.screenshot({ path: `test-results/screens/questions-size-${open}-wait.jpg`, type: 'jpeg', quality: 70 });

    // Ask Avala's Questions tab counts the first list, whatever is open.
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    const panel = page.getByTestId('ask-panel');
    const tab = panel.getByRole('tab', { name: /^Questions \(\d+\)$/ });
    expect(await timed(`${open} open, Questions tab`, () => tab.click(), () => expect(tab).toHaveAttribute('aria-selected', 'true'))).toBeLessThan(LIMIT.questionsTab);
    await expect(tab).toHaveText(`Questions (${FIRST_LIST.cap})`);

    // Discovery: one card at a time; the questions that can wait until sign-off are not in the count until the person
    // goes on with them (Discovery at size, tests/e2e/discovery-at-size.spec.ts); Skip moves on.
    await panel.getByRole('tab', { name: 'Discovery' }).click();
    const card = panel.getByTestId('discovery-card');
    const heading = card.locator('p').first();
    expect(await timed(`${open} open, Discovery's first card`, async () => {}, () => expect(heading).toHaveText(/^Question 1 of \d+/, { timeout: 20_000 }))).toBeLessThan(LIMIT.discovery);
    const of = Number((await heading.textContent())!.match(/^Question 1 of (\d+)/)![1]);
    expect(of).toBeLessThan(open);
    test.info().annotations.push({ type: 'seen', description: `${open} open: Discovery says "Question 1 of ${of}"` });
    expect(await timed(`${open} open, Skip`, () => card.getByRole('button', { name: 'Skip' }).click(), () => expect(heading).toHaveText(new RegExp(`^Question 2 of ${of}`)))).toBeLessThan(LIMIT.skip);
    await page.screenshot({ path: `test-results/screens/questions-size-${open}-discovery.jpg`, type: 'jpeg', quality: 70 });
  });
}
