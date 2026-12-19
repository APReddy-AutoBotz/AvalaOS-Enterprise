// "Answer several from notes" reads at most 30 questions a request (readiness plan
// `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, item 5.2): a longer list is read in parts, one request
// each, and the answers found are shown as one list; a part that fails keeps what the parts before found and says how
// many questions were not read. The sample gets 35 made-up questions that can wait until sign-off, so the list there
// holds 45 (two parts: 30 and 15). The rules are domain/questions/several.ts; the AI is the browser tests' stand-in,
// which gives a reply's answer to a question only when that question was sent in the same request (`byWords`).
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const model = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
for (let i = 1; i <= 35; i++) {
  model.openQuestions.push({ id: `q-batch-${i}`, target: { kind: 'meta', field: 'flow' }, question: `Made-up batch question ${String(i).padStart(2, '0')}: who handles case ${i}?`, whyItMatters: 'Made up for the batches test.', owner: null, status: 'open' });
}

const NOTES = 'The returns desk handles case 5.\n\nThe night shift handles case 30.';
const ALLOWANCE = 'This workspace has used its AI allowance for the month. Answering the questions one by one, by choice or typing, still works, and what you typed stays in the box.';
// Question 05 is in the first part of the list, question 30 in the second: each part's reply names both, and only the
// one sent in that request is taken.
const finding = (n: string, value: string, segmentId: string) => ({ questionId: `@Made-up batch question ${n}:`, value, interface: '', certainty: 'stated', segmentId, excerpt: value.replace(/\.$/, '') });
const REPLY = { answers: [finding('05', 'The returns desk handles case 5.', 'n:1'), finding('30', 'The night shift handles case 30.', 'n:2')] };

type Call = { task: string; answered: boolean };
const calls = (page: Page) => page.evaluate(() => ((window as unknown as { __avalaStandInLog?: Call[] }).__avalaStandInLog ?? []).filter(c => c.task === 'answerFromNotes'));

async function openSeveralOnAll(page: Page) {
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
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const assistant = page.getByTestId('gaps-assistant');
  await assistant.getByTestId('gaps-view-wait').click();
  await assistant.getByRole('tab', { name: 'Several at once (45)' }).click();
  await assistant.getByLabel('Your answers').fill(NOTES);
  return assistant;
}

test('"Answer several" reads 45 questions in two requests of at most 30 and shows one list of answers', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: [r, r] }; }, REPLY);
  const assistant = await openSeveralOnAll(page);
  await assistant.getByRole('button', { name: 'Find the answers' }).click();

  const proposals = assistant.getByTestId('proposals');
  await expect(proposals.getByRole('listitem')).toHaveCount(2);
  await expect(proposals.getByRole('listitem').nth(0)).toContainText('Made-up batch question 05');
  await expect(proposals.getByRole('listitem').nth(0)).toContainText('The returns desk handles case 5.');
  await expect(proposals.getByRole('listitem').nth(1)).toContainText('Made-up batch question 30');
  await expect(proposals.getByRole('listitem').nth(1)).toContainText('The night shift handles case 30.');
  await expect(assistant.getByTestId('several-error')).toHaveCount(0);
  expect(await calls(page)).toEqual([{ task: 'answerFromNotes', answered: true }, { task: 'answerFromNotes', answered: true }]);

  // Saved as one set of answers: both questions closed, from both parts.
  await proposals.getByRole('button', { name: 'Save 2 answers' }).click();
  await expect(assistant.getByTestId('meeting-result').getByTestId('meeting-result-count')).toHaveText(/^2 of \d+ open questions closed$/);
  const open = await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    return s.revisions.find((r: { state: string }) => r.state === 'working').model.openQuestions
      .filter((q: { id: string; status: string }) => q.id.startsWith('q-batch-') && q.status === 'open').map((q: { id: string }) => q.id);
  }, KEY);
  expect(open).toHaveLength(33);
  expect(open).not.toContain('q-batch-5');
  expect(open).not.toContain('q-batch-30');
});

test('"Answer several": when the second part is refused, the first part\'s answers are shown and the line says 15 were not read', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(r => {
    (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: [r, { standInError: { status: 402, code: 'BUDGET_EXCEEDED', message: 'Monthly AI allowance reached.' } }] };
  }, REPLY);
  const assistant = await openSeveralOnAll(page);
  await assistant.getByRole('button', { name: 'Find the answers' }).click();

  await expect(assistant.getByTestId('several-error')).toHaveText(`Read 30 of 45 questions; the other 15 were not read. ${ALLOWANCE}`);
  const proposals = assistant.getByTestId('proposals');
  await expect(proposals.getByRole('listitem')).toHaveCount(1);
  await expect(proposals).toContainText('Made-up batch question 05');
  await expect(proposals).not.toContainText('Made-up batch question 30');
  expect((await calls(page)).length).toBe(2);

  // Back to what was said: the words are still in the box.
  await assistant.getByRole('button', { name: 'Back to what I said' }).click();
  await expect(assistant.getByLabel('Your answers')).toHaveValue(NOTES);
});
