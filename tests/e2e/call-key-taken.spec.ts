// A call's notes are kept as a source under the next free key ("ans-N"). The keys were read when the call opened, so
// when another call on the same process saved first, or an archived source already held the key, every Save was
// refused ("A source with this key exists") and the analyst could not keep the call at all (the overnight plan of 13
// December 2026, third chat, block 1; a fault live today). The keys are now read at each Save. The readings are
// recorded replies (journey/store/standIns.ts); everything here is made up for Avala OS.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const memory = (page: Page): Promise<any> => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);

/** A source under `key` on the process, as another call's Save (or an archived one) leaves it. */
const addSource = (page: Page, key: string, archived: boolean) => page.evaluate(({ KEY, key, archived }) => {
  const s = JSON.parse(localStorage.getItem(KEY)!);
  const processId = s.processes[0].id;
  s.sources.push({ id: crypto.randomUUID(), processId, key, title: `Made-up notes kept as ${key}`, fileName: '', format: 'txt', kind: 'Call notes', inferred: false, segmentCount: 1, warnings: [], createdAt: new Date().toISOString(), archived, segments: [{ id: `${key}:1`, sourceId: key, kind: 'paragraph', text: 'Made up: someone else\'s note.', locator: {} }] });
  localStorage.setItem(KEY, JSON.stringify(s));
}, { KEY, key, archived });

async function callOn(page: Page, context: BrowserContext, before?: (page: Page) => Promise<void>) {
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
  if (before) await before(page);
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const [call] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('gaps-assistant').getByTestId('prepare-call').getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('start-panel').click();
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill('Made up: invoices arrive by email.');
  await box.press('Enter');
  await expect(call.getByTestId('notes')).toContainText('Made up: invoices arrive by email.');
  return call;
}

async function endAndSave(call: Page) {
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: your notes are kept as a source.');
}

test('another call saved on the process while this one ran: this call\'s notes take the next key, and both are kept', async ({ page, context }) => {
  test.setTimeout(150_000);
  const call = await callOn(page, context);
  // Meanwhile, another call's notes are kept under the key this call would have taken.
  await addSource(page, 'ans-1', false);
  await endAndSave(call);
  const keys = (await memory(page)).sources.map((s: { key: string }) => s.key);
  expect(keys).toEqual(expect.arrayContaining(['ans-1', 'ans-2']));
  const mine = (await memory(page)).sources.find((s: { key: string }) => s.key === 'ans-2');
  expect(mine.segments.map((x: { text: string }) => x.text)).toEqual(['Made up: invoices arrive by email.']);
});

test('an archived source holding the next key: the call\'s notes take the one after it', async ({ page, context }) => {
  test.setTimeout(150_000);
  const call = await callOn(page, context, p => addSource(p, 'ans-1', true));
  await endAndSave(call);
  expect((await memory(page)).sources.find((s: { key: string }) => s.key === 'ans-2')?.segments.length).toBe(1);
});
