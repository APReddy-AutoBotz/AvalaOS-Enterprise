// "Answer several from notes" in Closing the gaps, on the process's owner and objective (plan
// `claude/whole-process-check-plan-1-dec.md`, owner, 1 December 2026): an answer to the owner from a note about one task
// is not ticked, with "Check this one"; one whose quote speaks of the process is ticked; Save counts the ticked ones.
// The rule is domain/questions/wholeProcess.ts; the AI's reading is the browser tests' stand-in.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const unknown = { value: null, status: 'unknown', sources: [] };
const model = { ...gold, meta: { ...gold.meta, owner: unknown, objective: unknown } };
const OWNER_Q = 'Who owns this process as a whole?';
const OBJECTIVE_Q = 'What is the objective of this process as a whole?';
const TASK = 'The HR coordinator owns scheduling the orientation meetings';
const WHOLE = 'The process exists to pay suppliers on time';
const NOTES = `${TASK} and books them within three working days.\n\n${WHOLE}, every month.`;
// Named by their words: their numbers depend on the list's order (journey/store/standIns.ts, `byWords`).
const REPLY = { answers: [
  { questionId: `@${OWNER_Q}`, value: 'The HR coordinator', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: TASK },
  { questionId: `@${OBJECTIVE_Q}`, value: 'Pay suppliers on time', interface: '', certainty: 'stated', segmentId: 'n:2', excerpt: WHOLE },
] };

const draft = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model, KEY);

test('"Answer several from notes": a task\'s owner is not ticked, with "Check this one"; the objective quoting the process is ticked; Save saves only it', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(reply => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: [reply] }; }, REPLY);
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

  // Closing the gaps, all the questions, in the view that holds the owner's.
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const assistant = page.getByTestId('gaps-assistant');
  await assistant.getByTestId('gaps-focused').getByRole('button', { name: 'Show all' }).click();
  const questions = assistant.getByRole('list', { name: 'Questions' });
  if (!(await questions.textContent())?.includes(OWNER_Q)) await assistant.getByTestId('gaps-view-wait').click();
  await expect(questions).toContainText(OWNER_Q);
  await expect(questions).toContainText(OBJECTIVE_Q);

  await assistant.getByRole('tab', { name: /^Several at once/ }).click();
  // The hold-back rule, part 3: as the person types, what the server will hold back, counts only.
  await assistant.getByLabel('Your answers').fill('Refunds go to IBAN DE89 3704 0044 0532 0130 00; call Meera on +91 98765 43210.');
  await expect(assistant.getByTestId('held-line')).toHaveText('Held back before sending: 1 bank account number, 1 phone number.');
  await assistant.getByLabel('Your answers').fill(NOTES);
  await expect(assistant.getByTestId('held-line')).toHaveText('');
  await expect(assistant.getByLabel('Your answers')).toHaveAccessibleDescription("What you type is read by the workspace's AI provider. Names and email addresses are sent as typed; card, bank account, identity and phone numbers, keys and passwords are held back where recognised. Leave out personal data the process does not need.");
  await assistant.getByRole('button', { name: 'Find the answers' }).click();
  const proposals = assistant.getByTestId('proposals');
  await expect(proposals.getByRole('listitem')).toHaveCount(2);
  const owner = proposals.getByRole('listitem').filter({ hasText: OWNER_Q });
  const objective = proposals.getByRole('listitem').filter({ hasText: OBJECTIVE_Q });
  await expect(owner.getByRole('checkbox')).not.toBeChecked();
  await expect(owner.getByTestId('check-whole')).toHaveText('Check this one: the note may be about one task, not the whole process.');
  await expect(objective.getByRole('checkbox')).toBeChecked();
  await expect(objective.getByTestId('check-whole')).toHaveCount(0);

  await proposals.getByRole('button', { name: 'Save 1 answer' }).click();
  await expect(assistant.getByRole('status').filter({ hasText: '1 answer saved' })).toBeVisible();
  const after = await draft(page);
  expect(after.meta.objective.value).toBe('Pay suppliers on time');
  expect(after.meta.owner.status).toBe('unknown');
});
