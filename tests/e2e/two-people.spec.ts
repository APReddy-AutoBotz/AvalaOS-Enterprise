// Two people on one question, and a session resumed after the draft changed (readiness plan
// `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, items 1.4 and 1.5; overnight plan of 9 December 2026,
// second chat, item 3). Two windows of one browser stand for two people: the in-browser store reads the drafts
// again before opening or saving one, as the server does. The second answer to a question the first has just
// answered is not written: the person is told, and shown the first answer (domain/questions/meanwhile.ts). Discovery,
// opened again after the draft was saved elsewhere, says the cards follow the draft as it is now
// (domain/discovery/resumed.ts).
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { RESUMED_LINE } from '../../domain/discovery/resumed.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const QUESTION = 'How are vendor credit notes processed?';
const stored = (page: Page) => page.evaluate(({ KEY, QUESTION }) => {
  const s = JSON.parse(localStorage.getItem(KEY)!);
  const q = s.revisions.find((r: { state: string }) => r.state === 'working').model.openQuestions.find((x: { question: string }) => x.question === QUESTION);
  return { status: q.status as string, answer: (q.answer ?? null) as string | null };
}, { KEY, QUESTION });

async function openQuestion(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const assistant = page.getByTestId('gaps-assistant');
  await assistant.getByTestId('gaps-view-wait').click();
  await assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /vendor credit notes/ }).click();
  return assistant.getByTestId('gap-question');
}

test('two windows answer the same question: the second is told and shown the first answer, which stands', async ({ page, context }) => {
  test.setTimeout(120_000);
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

  // Both windows open the question before either answers.
  const first = await openQuestion(page, processUrl);
  const other = await context.newPage();
  const second = await openQuestion(other, processUrl);
  await expect(first.getByRole('heading', { name: QUESTION })).toBeVisible();
  await expect(second.getByRole('heading', { name: QUESTION })).toBeVisible();

  await first.getByLabel('Answer').fill('Credit notes go to the AP lead.');
  await first.getByRole('button', { name: 'Save answer' }).click();
  await expect.poll(() => stored(page)).toEqual({ status: 'answered', answer: expect.stringContaining('Credit notes go to the AP lead.') });

  await second.getByLabel('Answer').fill('The clerk posts them.');
  await second.getByRole('button', { name: 'Save answer' }).click();
  await expect(other.getByRole('alert').filter({ hasText: 'a moment ago' })).toHaveText(
    `"${QUESTION}" was answered a moment ago, in another window or by someone else: "Credit notes go to the AP lead". Your answer was not saved, so the first one stands.`);
  expect((await stored(page)).answer).toContain('Credit notes go to the AP lead.');
  expect((await stored(page)).answer).not.toContain('The clerk posts them.');
});

test('Discovery opened again after the draft was saved elsewhere says the cards follow the draft as it is now', async ({ page }) => {
  test.setTimeout(150_000);
  const ends = new Set(gold.events.filter((e: { kind: string }) => e.kind === 'end').map((e: { id: string }) => e.id));
  const reading = { ...gold, events: gold.events.filter((e: { id: string }) => !ends.has(e.id)), flows: gold.flows.filter((f: { from: string; to: string }) => !ends.has(f.from) && !ends.has(f.to)) };
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { extraction: [r], answerFromNotes: [{ answers: [] }] }; }, reading);
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  let discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill('Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields.');
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await discovery.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
  await expect(discovery.getByTestId('discovery-card')).toBeVisible({ timeout: 20_000 });
  await discovery.getByTestId('discovery-card').getByRole('button', { name: 'Skip' }).click();

  const reopen = async () => {
    await page.goto(`${processUrl}/process`);
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    const panel = page.getByTestId('ask-panel');
    await panel.getByRole('tab', { name: /^Discovery/ }).click();
    return panel.getByTestId('discovery');
  };
  // Opened again with nothing saved elsewhere: no line.
  discovery = await reopen();
  await expect(discovery.getByTestId('discovery-card')).toBeVisible({ timeout: 20_000 });
  await expect(discovery.getByTestId('discovery-resumed')).toHaveCount(0);

  // The session's last write an hour back, the draft saved since (as by an edit on the Process stage).
  await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    for (const x of s.discovery) x.updatedAt = hourAgo;
    s.revisions.find((r: { state: string }) => r.state === 'working').updatedAt = new Date().toISOString();
    localStorage.setItem(KEY, JSON.stringify(s));
  }, KEY);
  discovery = await reopen();
  await expect(discovery.getByTestId('discovery-resumed')).toHaveText(RESUMED_LINE, { timeout: 20_000 });
});
