// Every saved call with notes has a line in History (#526's finding, 16 December 2026): a call whose Save had nothing
// new to record wrote no edit, so its line is read from its notes. The call runs with the AI stood in for; made up.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { callFacts } from '../../domain/meeting/words.ts';
import { CALL_LINE_WORDS } from '../../domain/meeting/historyCalls.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

test('a call that recorded nothing new: its notes are kept, no edit is made, and History has its line', async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.addInitScript(() => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: Array(8).fill({ answers: [] }), discoveryQuestions: Array(8).fill({ questions: [], wanted: [] }) }; });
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
  const edits = () => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).edits.length as number, KEY);
  const before = await edits();

  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const [call] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('gaps-assistant').getByTestId('prepare-call').getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('start-panel').click();
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill('Made up: we went through the list again, with nothing new.');
  await box.press('Enter');
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  await call.getByTestId('call-review').getByTestId('save-call').click({ timeout: 20_000 });
  await expect(call.getByTestId('call-saved')).toBeVisible();
  expect(await edits()).toBe(before);

  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  const line = history.getByTestId('history-call');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(CALL_LINE_WORDS.nothing);
  await expect(line).toContainText(callFacts(30, ['business']));
  await expect(line).toContainText('Notes kept as "Call notes');
  await expect(line).toContainText(CALL_LINE_WORDS.under);
  // It is no edit: there is nothing to put back.
  await expect(line.getByRole('button')).toHaveCount(0);
  await expect(history).not.toContainText('@');
});
