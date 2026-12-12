// Discovery at size (review of 12 December 2026, from #455): Discovery asks first what only people can tell us and
// what could change the recommendation; once those are asked it says how many questions can wait until sign-off and
// offers to go on with them. On the invoice sample (14 first, 6 that can wait) and on the big made-up process with 400
// open questions (50 first, not 450). The rule is domain/discovery/atSize.test.ts.
import fs from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { withOpen } from '../../domain/questions/fixtures/manyOpen.ts';
import { canWaitLine } from '../../domain/discovery/queue.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const WAITING = [
  'How should the GL account be chosen for a non-PO invoice from a vendor with no posting history?',
  'What turnaround should buyers meet when AP refers a variance?',
  'Where is the authoritative mapping of department heads for DoA approvals?',
  'How are vendor credit notes processed?',
  'How can Office scanner (Pune) be accessed by the automation (API, screens, file)?',
  'How long does a non-PO invoice take to handle?',
];

/** A process holding `model` as its working draft, and Discovery open on it (the AI is the stand-in; nothing calls it). */
async function discoveryOn(page: Page, model: unknown): Promise<Locator> {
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
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: 'Discovery' }).click();
  return panel.getByTestId('discovery');
}

test('the invoice sample: the first part asked, then "6 more questions can wait", and going on asks those six', async ({ page }) => {
  test.setTimeout(240_000);
  const discovery = await discoveryOn(page, gold);
  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  const canWait = discovery.getByTestId('discovery-can-wait');
  await expect(question).toBeVisible({ timeout: 20_000 });
  // Every card of the first part answered: the first choice saved where the card offers one, otherwise left with a
  // named person (as whole-sessions.spec.ts works through a session). None of the six that can wait is asked meanwhile.
  const asked: string[] = [];
  for (let i = 0; i < 40 && await card.isVisible(); i++) {
    const q = (await question.textContent())!;
    expect(WAITING).not.toContain(q);
    asked.push(q);
    const radios = card.getByRole('radio');
    const save = card.getByRole('button', { name: 'Save', exact: true });
    let chose = false;
    if (await radios.count()) {
      await radios.first().check();
      if (await save.isVisible() && await save.isEnabled()) { await save.click(); chose = true; }
    }
    if (!chose) {
      await card.getByRole('button', { name: 'Not known, ask someone' }).click();
      await card.getByLabel('Who would know?').fill('Rahul in AP');
      await card.getByRole('button', { name: 'Leave it with them' }).click();
    }
    await expect.poll(async () => !(await card.isVisible()) || (await question.textContent()) !== q, { timeout: 20_000 }).toBe(true);
  }
  expect(asked.length).toBeGreaterThanOrEqual(10);
  // Then how many can wait, the offer to go on, and where discovery stands beneath.
  const words = canWaitLine(gold, WAITING.length);
  await expect(canWait).toHaveText(new RegExp(words.line.replace(/[.?()]/g, '\\$&')));
  await expect(discovery.getByTestId('discovery-summary')).toBeVisible();
  await canWait.getByRole('button', { name: words.button }).click();
  await expect(canWait).toHaveCount(0);
  await expect(card.locator('p').first()).toHaveText(new RegExp(`^Question 1 of ${WAITING.length} · `));
  const later: string[] = [];
  for (let i = 0; i < WAITING.length; i++) {
    const q = (await question.textContent())!;
    later.push(q);
    await card.getByRole('button', { name: 'Skip' }).click();
    if (i < WAITING.length - 1) await expect(question).not.toHaveText(q);
  }
  expect([...later].sort()).toEqual([...WAITING].sort());
});

test('the invoice sample: skipped round the first part once, the six that can wait are offered beside the card', async ({ page }) => {
  test.setTimeout(180_000);
  const discovery = await discoveryOn(page, gold);
  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  const canWait = discovery.getByTestId('discovery-can-wait');
  await expect(question).toBeVisible({ timeout: 20_000 });
  const seen: string[] = [];
  for (let i = 0; i < 40; i++) {
    const q = (await question.textContent())!;
    if (seen.includes(q)) break;
    await expect(canWait).toHaveCount(0);
    seen.push(q);
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  expect(seen.some(q => WAITING.includes(q))).toBe(false);
  const words = canWaitLine(gold, WAITING.length);
  await expect(canWait).toBeVisible();
  await expect(card).toBeVisible();
  await canWait.getByRole('button', { name: words.button }).click();
  // The six come first now, then the skipped first part again.
  await expect(canWait).toHaveCount(0);
  expect(WAITING).toContain((await question.textContent())!);
});

test('400 open questions: Discovery counts the first part, not 450', async ({ page }) => {
  test.setTimeout(180_000);
  const discovery = await discoveryOn(page, withOpen(400));
  const heading = discovery.getByTestId('discovery-card').locator('p').first();
  await expect(heading).toHaveText(/^Question 1 of \d+ · /, { timeout: 20_000 });
  const of = Number((await heading.textContent())!.match(/^Question 1 of (\d+)/)![1]);
  // 50 by the rule, or 49 where the organization's set-up does not ask what is wanted from the process.
  expect(of).toBeGreaterThanOrEqual(49);
  expect(of).toBeLessThanOrEqual(50);
  await page.screenshot({ path: 'test-results/screens/discovery-at-size-400.jpg', type: 'jpeg', quality: 70 });
});
