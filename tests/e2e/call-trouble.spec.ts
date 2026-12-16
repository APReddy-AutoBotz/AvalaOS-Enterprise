// A call with typed notes when things go wrong, as whole journeys (the overnight plan of 13 December 2026, third chat,
// block 1), each from the first note to Save: the tab closed and opened again mid-call; the AI refused, or the
// month's allowance used up, at "End and review"; the process approved by someone else while the call ran; two calls on
// one process at once, by two people. In each, nothing typed is lost, and it ends with a plain line and a next step.
// The AI is stood in for by recorded replies (journey/store/standIns.ts); everything here is made up for Avala OS.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { CALL_WORDS } from '../../domain/meeting/words.ts';
import { keyTroubleWords } from '../../domain/ai/refused.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const NOTE = 'The AP Clerk does the three-way match every morning.';
const FOUND = { questionId: 'q:5', value: 'AP Clerk', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'The AP Clerk does the three-way match' };
const NOTHING = { questions: [], wanted: [] };
const MATCH = 'Who does "Three-way match"?';
const RAVI = { me: { id: '00000000-0000-4000-8000-00000000a073', email: 'ravi@example.test' }, name: 'Ravi Kumar (made up)' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const memory = (page: Page): Promise<any> => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);
const working = (m: { revisions: { state: string; model: { roles: { id: string; name: string }[]; steps: { id: string; roleIds: string[] }[] } }[] }) => m.revisions.find(r => r.state === 'working')?.model;
const clerkDoesMatch = (model: ReturnType<typeof working>) => {
  const clerk = model!.roles.find(r => r.name === 'AP Clerk')!.id;
  return model!.steps.find(s => s.id === 's-match')!.roleIds.includes(clerk);
};

/** The sample's record on a new process, as its editor. */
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
  return processUrl;
}

/** "Prepare a call" in Closing the gaps: the call's own window. */
async function openCall(page: Page, processUrl: string) {
  if (!page.url().endsWith('/assessment')) {
    await page.goto(`${processUrl}/assessment`);
    await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  }
  const [call] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('gaps-assistant').getByTestId('prepare-call').getByRole('button', { name: 'Prepare a call' }).click()]);
  return call;
}

async function startPanel(call: Page) {
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('start-panel').click();
  const panel = call.getByTestId('call-panel');
  await expect(panel).toBeVisible();
  return panel;
}

async function addNote(call: Page, text: string) {
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill(text);
  await box.press('Enter');
  await expect(call.getByTestId('notes')).toContainText(text);
}

async function endAndReview(call: Page) {
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  return review;
}

const notesOf = (source: { segments: { text: string }[] }) => source.segments.map(s => s.text);

test('the call window and the main tab closed mid-call, opened again: notes, marks, an answer found and half a note all come back, and Save keeps them', async ({ page, context }) => {
  test.setTimeout(180_000);
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; },
    { answerFromNotes: [{ answers: [FOUND] }, ...Array(10).fill({ answers: [] })], discoveryQuestions: Array(8).fill(NOTHING) });
  const processUrl = await processWithRecord(page);
  const call = await openCall(page, processUrl);
  const panel = await startPanel(call);
  await addNote(call, NOTE);
  await expect(panel.getByTestId('found')).toContainText(`May answer: ${MATCH}`, { timeout: 20_000 });
  await panel.getByTestId('asked').click();
  await panel.getByRole('button', { name: 'Skip' }).click();
  await call.getByRole('textbox', { name: 'Your notes' }).fill('Made up: credit notes go to the team');

  // Both windows closed, as a laptop lid shut or a crash would; the browser's question answered "leave".
  call.on('dialog', d => void d.accept());
  await call.close({ runBeforeUnload: true });
  await call.waitForEvent('close');
  const fresh = await context.newPage();
  await page.close();

  // A new tab on the process: the call is not finished, and Continue brings everything back.
  await fresh.goto(`${processUrl}/assessment`);
  await fresh.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const again = await openCall(fresh, processUrl);
  await expect(again.getByTestId('call-unfinished')).toContainText('was not finished');
  await again.getByRole('button', { name: 'Continue' }).click();
  await expect(again.getByTestId('notes')).toContainText(NOTE);
  await expect(again.getByTestId('asked-list')).not.toBeEmpty();
  await expect(again.getByTestId('found')).toContainText(`May answer: ${MATCH}`);
  await expect(again.getByRole('textbox', { name: 'Your notes' })).toHaveValue('Made up: credit notes go to the team');
  await again.getByRole('textbox', { name: 'Your notes' }).fill('Made up: credit notes go to the team lead.');
  await again.getByRole('textbox', { name: 'Your notes' }).press('Enter');

  // End and Save: the answer found before the window closed is recorded, and both notes are kept, in order.
  const review = await endAndReview(again);
  await expect(review.getByTestId('review-answers')).toContainText(MATCH);
  await review.getByTestId('save-call').click();
  await expect(again.getByTestId('call-saved')).toContainText('Saved: 1 answer recorded');
  const after = await memory(fresh);
  expect(notesOf(after.sources.at(-1))).toEqual([NOTE, 'Made up: credit notes go to the team lead.']);
  expect(clerkDoesMatch(working(after))).toBe(true);
  expect(await again.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('avala:call:')))).toEqual([]);
});

for (const [name, trouble] of [
  ['the AI refused', { status: 502, code: 'KEY_REFUSED', message: keyTroubleWords('refused', 'workspace', true) }],
  ['the month\'s allowance used up', { status: 402, code: 'BUDGET_EXCEEDED', message: 'This workspace has used its AI allowance for the month.' }],
] as const) {
  test(`${name} at "End and review": the answer found during the call stays ticked, the review says what to do, and Save keeps every note`, async ({ page, context }) => {
    test.setTimeout(150_000);
    const err = { standInError: trouble };
    // The first reading finds who does the match; every call after it meets the trouble.
    await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; },
      { answerFromNotes: [{ answers: [FOUND] }, ...Array(10).fill(err)], discoveryQuestions: [NOTHING, ...Array(8).fill(err)] });
    const processUrl = await processWithRecord(page);
    const call = await openCall(page, processUrl);
    const panel = await startPanel(call);
    await addNote(call, NOTE);
    await expect(panel.getByTestId('found')).toContainText(`May answer: ${MATCH}`, { timeout: 20_000 });
    await addNote(call, 'Made up: exceptions go to the team lead.');
    await call.getByRole('textbox', { name: 'Your notes' }).fill('Made up: and to the controller above a limit');

    const review = await endAndReview(call);
    await expect(review.getByTestId('review-answers')).toContainText(MATCH);
    await expect(review.getByTestId('review-answers').getByRole('checkbox').first()).toBeChecked();
    await expect(review.getByTestId('review-line')).toHaveText(CALL_WORDS.reviewLine);
    await expect(review.getByTestId('review-partly-read')).toHaveText(CALL_WORDS.reviewPartlyRead);
    await expect(review).not.toContainText('did not answer or raise anything');

    await review.getByTestId('save-call').click();
    await expect(call.getByTestId('call-saved')).toContainText('Saved: 1 answer recorded');
    const after = await memory(page);
    expect(notesOf(after.sources.at(-1))).toEqual([NOTE, 'Made up: exceptions go to the team lead.', 'Made up: and to the controller above a limit']);
    expect(clerkDoesMatch(working(after))).toBe(true);
  });
}

test('the process approved by someone else while the call ran: Save keeps the notes and the answer in the working draft, and says so', async ({ page, context }) => {
  test.setTimeout(180_000);
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; },
    { answerFromNotes: [{ answers: [FOUND] }, ...Array(10).fill({ answers: [] })], discoveryQuestions: Array(8).fill(NOTHING) });
  const processUrl = await processWithRecord(page);
  const call = await openCall(page, processUrl);
  const panel = await startPanel(call);
  await addNote(call, NOTE);
  await expect(panel.getByTestId('found')).toContainText(`May answer: ${MATCH}`, { timeout: 20_000 });

  // Meanwhile, in the main window, the process is approved as it stands.
  await page.goto(`${processUrl}/process`);
  await page.getByTestId('approve').click();
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1', { timeout: 30_000 });
  const approved = (await memory(page)).revisions.find((r: { state: string }) => r.state === 'approved');
  expect(clerkDoesMatch(approved.model)).toBe(false);

  const review = await endAndReview(call);
  await expect(review.getByTestId('review-answers')).toContainText(MATCH);
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: 1 answer recorded');
  await expect(call.getByTestId('approved-meanwhile')).toHaveText(CALL_WORDS.approvedMeanwhile);

  // Version 1 is as it was approved; the answer and the notes are in the working draft, the next version's start.
  const after = await memory(page);
  const v1 = after.revisions.find((r: { id: string }) => r.id === approved.id);
  expect(v1.state).toBe('approved');
  expect(JSON.stringify(v1.model)).toBe(JSON.stringify(approved.model));
  expect(clerkDoesMatch(working(after))).toBe(true);
  expect(notesOf(after.sources.at(-1))).toEqual([NOTE]);
  await page.reload();
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1 · unapproved changes');
});

// Two people in one browser: who is signed in, and the call each keeps on their own device, are kept per page (each
// page's session storage); the rest of the in-browser store is shared through local storage, as the server is.
const PER_PAGE = () => {
  const key = 'avala.journey.memory.v1', mine = 'avala.test.signed-in';
  const get = Storage.prototype.getItem, set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
  const own = (s: Storage, k: string) => s === window.localStorage && k.startsWith('avala:call:');
  Storage.prototype.getItem = function (k: string) {
    if (own(this, k)) return get.call(window.sessionStorage, k);
    const v = get.call(this, k);
    if (this !== window.localStorage || k !== key || v === null) return v;
    const s = JSON.parse(v);
    const who = JSON.parse(get.call(window.sessionStorage, mine) ?? 'null');
    s.me = who?.me ?? null;
    if (who?.myName) s.myName = who.myName; else delete s.myName;
    return JSON.stringify(s);
  };
  Storage.prototype.setItem = function (k: string, v: string) {
    if (own(this, k)) return set.call(window.sessionStorage, k, v);
    if (this !== window.localStorage || k !== key) return set.call(this, k, v);
    const s = JSON.parse(v);
    set.call(window.sessionStorage, mine, JSON.stringify({ me: s.me ?? null, myName: s.myName ?? null }));
    delete s.me; delete s.myName;
    return set.call(this, k, JSON.stringify(s));
  };
  Storage.prototype.removeItem = function (k: string) {
    if (own(this, k)) return remove.call(window.sessionStorage, k);
    return remove.call(this, k);
  };
};

test('two calls on one process at once, by two people: each keeps its own notes, both Saves stand, and neither writes over the other', async ({ page, context }) => {
  test.setTimeout(180_000);
  await context.addInitScript(PER_PAGE);
  const processUrl = await processWithRecord(page);
  await page.evaluate(({ KEY, RAVI }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const ws = s.workspaces[0];
    const since = new Date().toISOString();
    const people = ((s.people ??= {})[ws.id] ??= { members: [], invites: [], audit: [] });
    if (!people.members.some((m: { userId: string }) => m.userId === s.me.id)) people.members.push({ userId: s.me.id, name: 'analyst', email: s.me.email, role: 'admin', job: null, canApprove: true, since });
    people.members.push({ userId: RAVI.me.id, name: RAVI.name, email: RAVI.me.email, role: 'editor', job: null, canApprove: false, since });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, RAVI });
  const before = await memory(page);

  // The analyst's call: a note answers who does the match. Ravi's call, on his own device, at the same time: he
  // leaves "Is the work done today?" with Meera.
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; },
    { answerFromNotes: [{ answers: [FOUND] }, ...Array(10).fill({ answers: [] })], discoveryQuestions: Array(8).fill(NOTHING) });
  await page.goto(`${processUrl}/call`);
  const ravi = await context.newPage();
  await ravi.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; },
    { answerFromNotes: Array(10).fill({ answers: [] }), discoveryQuestions: Array(8).fill(NOTHING) });
  await ravi.goto('/robots.txt');
  await ravi.evaluate(r => sessionStorage.setItem('avala.test.signed-in', JSON.stringify({ me: r.me, myName: r.name })), RAVI);
  await ravi.goto(`${processUrl}/call`);

  const mine = await startPanel(page);
  const his = await startPanel(ravi);
  await addNote(page, NOTE);
  await addNote(ravi, 'Made up: Ravi asked Meera about today\'s work.');
  await expect(mine.getByTestId('found')).toContainText(`May answer: ${MATCH}`, { timeout: 20_000 });
  await his.getByRole('button', { name: 'Skip' }).click();
  await his.getByRole('button', { name: 'Skip' }).click();
  await expect(his.getByTestId('ask-next-question')).toHaveText('Is the work done today?');
  await his.getByRole('button', { name: 'Someone else knows' }).click();
  await his.getByLabel('Who knows?').fill('Meera');
  await his.getByRole('button', { name: 'Leave it with them' }).click();
  // Each call is its own: neither page shows the other's note.
  await expect(page.getByTestId('notes')).not.toContainText('Ravi asked Meera');
  await expect(ravi.getByTestId('notes')).not.toContainText('three-way match');

  // The analyst saves first; Ravi saves from what his page read before that.
  const reviewMine = await endAndReview(page);
  const reviewHis = await endAndReview(ravi);
  await reviewMine.getByTestId('save-call').click();
  await expect(page.getByTestId('call-saved')).toContainText('Saved: 1 answer recorded');
  await expect(reviewHis.getByTestId('review-left')).toContainText('Meera');
  await reviewHis.getByTestId('save-call').click();
  await expect(ravi.getByTestId('call-saved')).toContainText('1 left with someone');

  // Two sources, one for each call, each with its own notes; both changes are in the working draft.
  const after = await memory(page);
  const added = after.sources.slice(before.sources.length);
  expect(added.map(notesOf)).toEqual([[NOTE], ['Made up: Ravi asked Meera about today\'s work.']]);
  expect(new Set(added.map((s: { key: string }) => s.key)).size).toBe(2);
  const model = working(after);
  expect(clerkDoesMatch(model)).toBe(true);
  expect(JSON.stringify(model)).toContain('Meera');
});
