// The words in the call's notes box not yet added as a note (the overnight plan of 13 December 2026, third chat, block
// 1; a fault live today): a call window closed, or reloaded, mid-sentence lost them, since only added notes were kept on
// this device; and End pressed with words in the box dropped them. Now they are kept as they are typed, are back in the
// box when the call is continued, and are the last note at End. The readings are recorded replies
// (journey/store/standIns.ts); everything here is made up for Avala OS.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const memory = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);

async function processWithRecord(page: Page, context: BrowserContext) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; },
    { answerFromNotes: Array(10).fill({ answers: [] }), discoveryQuestions: Array(6).fill({ questions: [], wanted: [] }) });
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
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
}

/** "Prepare a call" in Closing the gaps: the call's own window. */
async function openCall(page: Page) {
  const [call] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('gaps-assistant').getByTestId('prepare-call').getByRole('button', { name: 'Prepare a call' }).click()]);
  return call;
}

test('words typed and not yet added: kept when the call window closes or reloads, back in the box, and the last note at End', async ({ page, context }) => {
  test.setTimeout(150_000);
  await processWithRecord(page, context);
  const call = await openCall(page);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('start-panel').click();
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill('Made up: invoices arrive by email.');
  await box.press('Enter');
  await expect(call.getByTestId('notes')).toContainText('Made up: invoices arrive by email.');
  // Mid-sentence, the window is closed; the browser's own question is answered "leave".
  await box.fill('Made up: exceptions go to the team');
  call.on('dialog', d => void d.accept());
  await call.close({ runBeforeUnload: true });
  await call.waitForEvent('close');

  // Opened again: the call is not finished; Continue has the words back in the box, not as a note.
  const again = await openCall(page);
  await expect(again.getByTestId('call-unfinished')).toContainText('was not finished');
  await again.getByRole('button', { name: 'Continue' }).click();
  const box2 = again.getByRole('textbox', { name: 'Your notes' });
  await expect(box2).toHaveValue('Made up: exceptions go to the team');
  await expect(again.getByTestId('notes')).not.toContainText('exceptions go to the team');

  // A reload, the same.
  await box2.fill('Made up: exceptions go to the team lead');
  again.once('dialog', d => void d.accept());
  await again.reload();
  await again.getByRole('button', { name: 'Continue' }).click();
  await expect(again.getByRole('textbox', { name: 'Your notes' })).toHaveValue('Made up: exceptions go to the team lead');

  // End with the words still in the box: they are the last note, read and kept at Save.
  await again.getByTestId('end-call').click();
  await again.getByTestId('end-and-review').click();
  const review = again.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await review.getByTestId('save-call').click();
  await expect(again.getByTestId('call-saved')).toContainText('Saved');
  const source = (await memory(page)).sources.at(-1);
  expect(source.segments.map((s: { text: string }) => s.text)).toEqual(['Made up: invoices arrive by email.', 'Made up: exceptions go to the team lead']);
});
