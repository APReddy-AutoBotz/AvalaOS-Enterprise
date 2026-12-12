// "Download this session's measure" (night of 11 to 12 December 2026, second chat, block 2): numbers only. A made-up
// session is read, two cards are skipped and one is left with someone; the file is downloaded from "Where discovery
// stands" and again after Finish. Fails if the counts are not what was done, or if any word said, question shown,
// name or email address is in the file.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { MEASURE_WORDS } from '../../domain/discovery/measure.ts';

const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. Asha Rao (made up), asha.rao@made-up.example, checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt.';
const ASKED = 'Ravi in AP (made up)';

async function download(page: Page, button: ReturnType<Page['getByRole']>): Promise<{ name: string; text: string }> {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), text: fs.readFileSync((await file.path())!, 'utf8') };
}

test('the session\'s measure: numbers only, from where discovery stands and after Finish', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, {
    extraction: [gold], discoveryQuestions: [{ questions: [], wanted: [] }, { questions: [], wanted: [] }, { questions: [], wanted: [] }],
  });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await expect(discovery.getByTestId('discovery-steps')).toBeVisible({ timeout: 20_000 });
  await discovery.getByRole('button', { name: 'Start the process from this' }).click();

  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  const seen: string[] = [];
  for (let i = 0; i < 2; i++) {
    await expect(question).toBeVisible({ timeout: 20_000 });
    seen.push((await question.textContent())!);
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(seen.at(-1)!);
  }
  seen.push((await question.textContent())!);
  await card.getByRole('button', { name: 'Not known, ask someone' }).click();
  await card.getByLabel('Who would know?').fill(ASKED);
  await card.getByRole('button', { name: 'Leave it with them' }).click();
  await expect(discovery.getByTestId('discovery-notice')).toContainText('Left with');
  seen.push((await question.textContent())!);

  await discovery.getByRole('button', { name: 'Where discovery stands' }).click();
  const summary = discovery.getByTestId('discovery-summary');
  await expect(summary.getByTestId('discovery-measure')).toContainText(MEASURE_WORDS.help);
  const open = await download(page, summary.getByRole('button', { name: MEASURE_WORDS.button }));
  expect(open.name).toMatch(/^discovery-measure-\d{4}-\d{2}-\d{2}\.json$/);
  const m = JSON.parse(open.text);
  expect(m.about).toBe(MEASURE_WORDS.about);
  expect(m.session.finished).toBe(false);
  expect(m.cards.skips).toBe(2);
  expect(m.cards.ended.leftWithSomeone).toBe(1);
  expect(m.cards.list.length).toBeGreaterThanOrEqual(4);
  expect(m.cards.list.slice(0, 3).map((c: { ended: string }) => c.ended)).toEqual(['skipped', 'skipped', 'leftWithSomeone']);
  expect(m.ai.readings).toBeGreaterThanOrEqual(1);
  // Nothing of the session's words: what was said, the questions shown, the name left with, an address.
  for (const t of [WORDS, 'Asha Rao', 'asha.rao', ASKED, 'Ravi', ...seen]) expect(open.text.includes(t), t).toBe(false);
  expect(open.text).not.toContain('@');

  await discovery.getByRole('button', { name: 'Back to the questions' }).click();
  await discovery.getByTestId('discovery-session').getByRole('button', { name: 'Finish' }).click();
  const after = discovery.getByTestId('discovery-finished-measure');
  await expect(after).toBeVisible({ timeout: 20_000 });
  const done = JSON.parse((await download(page, after.getByRole('button', { name: MEASURE_WORDS.button }))).text);
  expect(done.session.finished).toBe(true);
  expect(done.cards.skips).toBe(2);
});
