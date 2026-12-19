// "The meeting is over: I am finishing my notes" on the call panel (round 2 of the night of 11 to 12 December 2026,
// third chat, block 2). The press keeps a time on the call, on this device, and changes nothing else; the panel says
// the meeting has ended; the call's measure then counts the notes and the Asked marks before and after it. The
// readings are recorded replies (journey/store/standIns.ts); made-up notes.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { CALL_WORDS } from '../../domain/meeting/words.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const replies = { answerFromNotes: [{ answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] };
const BEFORE = 'Made up for Avala OS: the clerk checks the invoice against the order.';
const AFTER = 'Made up for Avala OS: finished after the call, the approver signs off over the limit.';

async function processWithRecord(page: Page, context: BrowserContext) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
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
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('start-panel').click();
  await expect(call.getByTestId('call-panel')).toBeVisible();
  return call;
}

async function addNote(call: Page, text: string) {
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill(text);
  await box.press('Enter');
  await expect(call.getByTestId('notes')).toContainText(text);
}

/** The call as this device keeps it. */
const keptCall = (call: Page) => call.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('avala:call:'))!; return JSON.parse(localStorage.getItem(k)!); });

test('"The meeting is over": a time kept and nothing else changed; the measure counts the notes and Asked marks before and after it', async ({ page, context }) => {
  test.setTimeout(90_000);
  const call = await processWithRecord(page, context);
  await addNote(call, BEFORE);
  await call.getByTestId('asked').click();
  await expect(call.getByTestId('asked-list')).not.toBeEmpty();

  const before = await keptCall(call);
  expect(before.meetingOver).toBeUndefined();
  await call.getByTestId('meeting-over').click();
  await expect(call.getByTestId('meeting-over-line')).toHaveText(/^The meeting ended at \d{2}:\d{2}\. Finish your notes, then end the call\.$/);
  await expect(call.getByTestId('meeting-over')).toHaveCount(0);
  const after = await keptCall(call);
  expect(after.meetingOver.asked).toEqual(before.asked);
  // Nothing else changed by the press (a reading that came back meanwhile may have moved its own fields).
  for (const k of ['notes', 'asked', 'skipped', 'leftWith', 'attendees', 'minutes', 'startedAt']) expect(after[k], k).toEqual(before[k]);

  // The notes are finished after the meeting, then the call ends as before.
  await addNote(call, AFTER);
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });

  const [file] = await Promise.all([call.waitForEvent('download'), call.getByTestId('download-measure').click()]);
  const text = fs.readFileSync((await file.path())!, 'utf8');
  for (const never of [BEFORE, AFTER, 'Made up', 'item:', 'said:']) expect(text).not.toContain(never);
  const m = JSON.parse(text);
  expect(m.meetingOver).toMatchObject({ notesBefore: 1, notesAfter: 1, charactersBefore: BEFORE.length, charactersAfter: AFTER.length, notesChangedAfter: 0, askedBefore: 1, askedAfter: 0 });
  expect(m.meetingOver.atSeconds).toBeGreaterThanOrEqual(0);
});

test('without the press the panel is as before and the measure says null', async ({ page, context }) => {
  test.setTimeout(90_000);
  const call = await processWithRecord(page, context);
  await expect(call.getByTestId('meeting-over')).toHaveText(CALL_WORDS.meetingOverButton);
  await expect(call.getByTestId('meeting-over-line')).toHaveCount(0);
  await addNote(call, BEFORE);
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  await expect(call.getByTestId('call-review')).toBeVisible({ timeout: 20_000 });
  const [file] = await Promise.all([call.waitForEvent('download'), call.getByTestId('download-measure').click()]);
  expect(JSON.parse(fs.readFileSync((await file.path())!, 'utf8')).meetingOver).toBeNull();
});
