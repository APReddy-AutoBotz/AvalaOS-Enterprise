// The guide chat's notes on Discovery (29 November 2026; plan `claude/guide-notes-discovery-plan-1-dec.md`, approved
// 1 December 2026), the screens: the count moves on Skip (1), a line on Skip when only one card is left (2), what
// "Leave it with them" recorded shown just above the next card (3), "Recorded: N answers" counts answers to cards only
// (7), and a wish beside the steps shown on the first reading (13). The reading and noticing are recorded replies.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const TODAY = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt in SAP.';
const WISH = 'In future the system should create the supplier record automatically.';
// The reading makes no step of the wish, so it holds nothing back: before this, the first reading showed no sign of it.
const noticed = { questions: [], wanted: [{ segmentId: 'n:2', excerpt: WISH }] };
const empty = { questions: [], wanted: [] };

test('the wish beside the steps on the first reading; the count moves on Skip; "Left with" above the next card; answers counted from the cards; after a reload the round counts from 1', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [gold], discoveryQuestions: [noticed, empty, empty] });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill(`${TODAY}\n\n${WISH}`);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await expect(discovery.getByTestId('discovery-steps')).toBeVisible({ timeout: 20_000 });

  // 13: the wish is shown before the process is started from the reading.
  const wishes = discovery.getByTestId('discovery-wishes');
  await expect(wishes).toContainText('You also said what you want to change (1). You keep or set it aside once you start the process from this.', { timeout: 20_000 });
  await expect(wishes).toContainText(WISH);
  await discovery.getByRole('button', { name: 'Start the process from this' }).click();

  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  const heading = card.locator('p').first();
  await expect(question).toBeVisible({ timeout: 20_000 });

  // 7: the choice on the opening form is not an answer to a card.
  await discovery.getByRole('button', { name: 'Where discovery stands' }).click();
  await expect(discovery.getByTestId('discovery-summary')).toContainText('Recorded: 0 answers.');
  await discovery.getByRole('button', { name: 'Back to the questions' }).click();

  // 1: the count says where you are, and moves on Skip.
  const n = Number((await heading.textContent())!.match(/^Question 1 of (\d+)/)![1]);
  const firstQuestion = (await question.textContent())!;
  await card.getByRole('button', { name: 'Skip' }).click();
  await expect(question).not.toHaveText(firstQuestion);
  await expect(heading).toHaveText(new RegExp(`^Question 2 of ${n} · `));

  // 3: what "Leave it with them" recorded is shown just above the next card, and the count drops by one.
  for (let i = 0; i < 40 && !(await heading.textContent())!.includes('Changes the recommendation'); i++) {
    const q = (await question.textContent())!;
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  await expect(heading).toContainText('Changes the recommendation');
  const left = (await question.textContent())!;
  await card.getByRole('button', { name: 'Not known, ask someone' }).click();
  await card.getByLabel('Who would know?').fill('Priya Nair');
  await card.getByRole('button', { name: 'Leave it with them' }).click();
  await expect(question).not.toHaveText(left);
  const notice = discovery.getByTestId('discovery-notice');
  await expect(notice).toContainText('Left with Priya Nair.');
  await expect(heading).toHaveText(new RegExp(` of ${n - 1} · `));
  const [noticeBox, cardBox] = [await notice.boundingBox(), await card.boundingBox()];
  expect(noticeBox!.y).toBeLessThan(cardBox!.y);
  expect(cardBox!.y - (noticeBox!.y + noticeBox!.height)).toBeLessThan(40);

  // After a reload, with cards skipped before: the round begins at the card on screen and counts 1, 2, 3 in the order
  // shown (review chat's walk, 1 December 2026: numbered by the full order, it read 1, 3, 6, …).
  await page.reload();
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  await page.getByTestId('ask-panel').getByRole('tab', { name: 'Discovery' }).click();
  await expect(question).toBeVisible({ timeout: 20_000 });
  for (const at of [1, 2, 3]) {
    await expect(heading).toHaveText(new RegExp(`^Question ${at} of ${n - 1} · `));
    const q = (await question.textContent())!;
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
});
