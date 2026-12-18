// Signing out with an "Ask only" call still open (17 December 2026, domain/meeting/signOut.ts): the question names
// what goes and offers no notes, since such a call has none; with a call that has notes it offers them, the words still
// in the box included. The AI is stood in for; every word is made up.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { shot, signInAndCreateProcess } from './helpers.ts';
import { CALL_WORDS as W } from '../../domain/meeting/words.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const VTT = ['WEBVTT', '', '00:00:05.000 --> 00:00:09.000', '<v Priya Shah>Made up for Avala OS: good morning.', '', '00:04:10.000 --> 00:04:20.000', '<v Ravi Kumar>Made up for Avala OS: thank you, that is all.', ''].join('\n');
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('avala:call:')).length);

async function briefing(page: Page) {
  await page.context().addInitScript(() => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { answerFromNotes: Array(6).fill({ answers: [] }), discoveryQuestions: Array(6).fill({ questions: [], wanted: [] }) }; });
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
  const [call] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('gaps-assistant').getByTestId('prepare-call').getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  return call;
}
/** "Sign out" in the main window, and the question it asks. */
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  return page.getByTestId('sign-out-call');
}

test('an "Ask only" call: the question names what goes, offers no notes, and names the transcript once there is one', async ({ page }) => {
  test.setTimeout(120_000);
  const call = await briefing(page);
  await call.getByTestId('call-mode').getByRole('button', { name: W.modeAskOnly }).click();
  await call.getByTestId('start-panel').click();
  await call.getByTestId('call-panel').getByTestId('asked').click();

  let ask = await signOut(page);
  await expect(ask).toContainText('You have a call that is not finished. Signing out removes the record of what you asked from this device. To keep it, cancel and continue the call.');
  await expect(ask).not.toContainText('notes');
  await expect(ask.getByRole('button')).toHaveText([W.signOutAnyway, W.cancel]);
  await ask.getByRole('button', { name: W.cancel }).click();
  expect(await kept(page)).toBe(1);
  // Opened again, the call offers no notes either.
  await call.reload();
  const unfinished = call.getByTestId('call-unfinished');
  await expect(unfinished.getByRole('button')).toHaveText([W.continue, W.discard]);
  await unfinished.getByRole('button', { name: W.continue }).click();

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await review.getByTestId('transcript-file').setInputFiles({ name: 'Made-up meeting transcript.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT) });
  await expect(review.getByTestId('transcript-status')).toContainText('answered in it', { timeout: 20_000 });
  ask = await signOut(page);
  await expect(ask).toContainText('Signing out removes the record of what you asked and the meeting\'s transcript you added from this device.');
  await expect(ask.getByRole('button', { name: W.download })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).include('[data-testid="sign-out-call"]').analyze()).violations.map(v => v.id)).toEqual([]);
  await shot(page, '89-sign-out-ask-only');
  await ask.getByRole('button', { name: W.signOutAnyway }).click();
  await expect(page).toHaveURL(/\/signin/);
  expect(await kept(page)).toBe(0);
});

test('a call with notes: they are named and offered, with the words still in the box', async ({ page }) => {
  const call = await briefing(page);
  await call.getByTestId('start-panel').click();
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill('Made up: an added note.');
  await box.press('Enter');
  await box.fill('Made up: half a sentence');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('avala:call:'))!)!).draft)).toBe('Made up: half a sentence');

  const ask = await signOut(page);
  await expect(ask).toContainText('You have a call that is not finished. Signing out removes its notes from this device.');
  const [file] = await Promise.all([page.waitForEvent('download'), ask.getByRole('button', { name: W.download }).click()]);
  const text = fs.readFileSync(await file.path(), 'utf8');
  expect(text).toContain('Made up: an added note.');
  expect(text).toContain('Made up: half a sentence');
});
