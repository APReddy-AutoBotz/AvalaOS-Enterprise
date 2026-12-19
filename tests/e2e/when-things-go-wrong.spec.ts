// The third chat's screens when something goes wrong that is not the AI (overnight plan, round 2, item 4): the server
// cannot be reached, the session has ended, someone else saved first, or the person has no access. The browser store
// fails the named calls as the live server would, in its own words (the first chat's `window.__avalaTrouble`, journey/store/troubleForTests.ts); each
// screen must say so in plain words (domain/site/trouble.ts, the one rule for every screen), keep what the person did, and work again once the
// server answers. Screens: the call's Save, Documents (a section edit), the evidence pack, Flows (the map's shape),
// Work items (confirming to the board) and History.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { TROUBLE_WORDS } from '../../domain/site/trouble.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
type Kind = 'unreachable' | 'session' | 'access';
const KINDS: readonly Kind[] = ['unreachable', 'session', 'access'];
const RAW = ['Failed to fetch', 'JWT expired', 'row-level security', 'EDIT_CONFLICT'];

async function withStandIns(context: BrowserContext, r: unknown) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, r);
}
/**
 * The calls of `methods` on this page fail as the server would (the one way, the first chat's `window.__avalaTrouble`,
 * journey/store/troubleForTests.ts); null: the server answers again.
 */
const fault = (page: Page, t: { kind: Kind; methods: string[] } | null) =>
  page.evaluate(t => { (window as unknown as { __avalaTrouble?: unknown }).__avalaTrouble = t ?? undefined; }, t);
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();

async function processWithRecord(page: Page) {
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
  await page.reload();
  return processUrl;
}

/** The alert says the failure in plain words, never the browser's or the database's own. */
async function says(where: ReturnType<Page['locator']> | Page, kind: Kind) {
  const alert = where.getByRole('alert').filter({ hasText: TROUBLE_WORDS[kind] });
  await expect(alert).toBeVisible();
  for (const raw of RAW) await expect(alert).not.toContainText(raw);
}

test('the call\'s Save: not reached, session ended, no access each say so and keep the notes; someone else first is saved over again', async ({ page, context }) => {
  test.setTimeout(180_000);
  const match = { questionId: '@Who does "Three-way match"', value: 'AP Clerk', interface: '', certainty: 'stated', segmentId: '@The AP Clerk does the three-way match', excerpt: 'The AP Clerk does the three-way match' };
  await withStandIns(context, { answerFromNotes: Array(10).fill({ answers: [match] }), discoveryQuestions: Array(10).fill({ questions: [], wanted: [] }) });
  const processUrl = await processWithRecord(page);
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const [call] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('gaps-assistant').getByTestId('prepare-call').getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('start-panel').click();
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill('The AP Clerk does the three-way match every morning.');
  await box.press('Enter');
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review.getByTestId('review-answers')).toContainText('Three-way match', { timeout: 20_000 });

  for (const kind of KINDS) {
    await fault(call, { kind, methods: ['addSource'] });
    await review.getByTestId('save-call').click();
    await says(review, kind);
    await fault(call, null);
    await expect(review).toContainText('your notes are still on this device');
    expect(await call.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('avala:call:')).length)).toBe(1);
  }
  // Someone else saved the draft first (written from the main window, as another person's Save would be): the edit is
  // read again on the newer draft and saved.
  await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const w = s.revisions.find((r: { state: string }) => r.state === 'working');
    w.model.meta.name = `${w.model.meta.name} (renamed meanwhile)`;
    w.seq += 1;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, KEY);
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: 1 answer recorded');
});

test('Documents, a section edit: not reached, session ended, no access each say so and keep the words typed; saved once the server answers', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, {});
  await processWithRecord(page);
  await stage(page, 'Documents');
  await page.getByRole('tab', { name: /^PDD/ }).click();
  const doc = page.getByTestId('document');
  const section = doc.getByTestId('doc-section').filter({ has: page.getByRole('button', { name: /^Edit section/ }) }).filter({ has: page.locator('p.leading-7') }).first();
  await section.getByRole('button', { name: /^Edit section/ }).click();
  const words = 'Words typed while the server could not be reached.';
  await doc.getByRole('textbox').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(words);
  for (const kind of KINDS) {
    await fault(page, { kind, methods: ['saveDocumentEdit'] });
    await doc.getByRole('button', { name: 'Save section' }).click();
    await says(page, kind);
    await fault(page, null);
    await expect(doc.getByRole('textbox').first()).toContainText(words);
  }
  await doc.getByRole('button', { name: 'Save section' }).click();
  await expect(doc.getByTestId('edited-text').first()).toContainText(words);
});

test('the evidence pack: not reached, session ended, no access each say so when it opens; it opens once the server answers', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, {});
  await processWithRecord(page);
  await stage(page, 'Documents');
  for (const kind of KINDS) {
    await page.getByRole('tab', { name: /^PDD/ }).click();
    await fault(page, { kind, methods: ['listProposals'] });
    await page.getByRole('tab', { name: /^Evidence pack/ }).click();
    await says(page, kind);
    await fault(page, null);
  }
  await page.getByRole('tab', { name: /^PDD/ }).click();
  await page.getByRole('tab', { name: /^Evidence pack/ }).click();
  await expect(page.locator('section#s-8').getByRole('heading', { name: /Calls/ })).toBeVisible();
});

test('Flows, the map\'s shape: not reached, session ended, no access each say so and keep the shape as it was; chosen once the server answers', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, {});
  await processWithRecord(page);
  await stage(page, 'Flows');
  const map = page.getByTestId('flow-map');
  await expect(map).toHaveAttribute('data-shape', 'swimlanes');
  for (const kind of KINDS) {
    await fault(page, { kind, methods: ['saveAssessment'] });
    await page.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }).click();
    await says(page, kind);
    await fault(page, null);
    await expect(map).toHaveAttribute('data-shape', 'swimlanes');
  }
  await page.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }).click();
  await expect(map).toHaveAttribute('data-shape', 'simple');
});

test('Work items, confirming to the board: not reached, session ended, no access each say so and add nothing; confirmed once the server answers', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, {});
  await processWithRecord(page);
  await stage(page, 'Work items');
  const items = page.getByTestId('work-items');
  await expect(items.getByTestId('proposal').first()).toBeVisible();
  await items.getByRole('button', { name: 'Select all' }).click();
  const panel = page.getByTestId('confirm-panel');
  await panel.getByLabel('New project name').fill('AP automation');
  const confirm = panel.getByRole('button', { name: /^Confirm \d+ to the board$/ });
  for (const kind of KINDS) {
    await fault(page, { kind, methods: ['confirmProposals'] });
    await confirm.click();
    await says(page, kind);
    await fault(page, null);
    await expect(items.getByText('On the board')).toHaveCount(0);
  }
  await confirm.click();
  await expect(panel.getByRole('status')).toContainText('added to the board');
});

test('History: not reached, session ended, no access each say so in the drawer; it lists the edits once the server answers', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, {});
  await processWithRecord(page);
  for (const kind of KINDS) {
    await fault(page, { kind, methods: ['history'] });
    await page.getByRole('button', { name: 'History', exact: true }).click();
    const drawer = page.getByRole('dialog');
    await says(drawer, kind);
    await fault(page, null);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText('Revision 1');
});
