// Two people at once (the review of the evening of 12 December 2026, "Next blocks", third chat, block 3): two pages
// signed in as two people, the analyst and Ravi Kumar (made up), on one process and one board. Each saves while the
// other's page still shows what it read before: from the server's side that is the same moment, since both read
// before either wrote and the database takes the writes one after the other. On the Process stage, the map's shape on
// Flows, the work items and the board (a move, an edit, completing a sprint), each case ends with both changes kept,
// or one person told plainly with nothing lost without a word. Since the review of the late evening of 12 December
// 2026, also a field both change on one board item (each item's stamp, checked by both stores' writes), and a board
// read again when its page comes back into view. Everything here is made up for Avala OS.
//
// Two people in one browser: the in-browser store keeps the whole state in this browser's local storage, which both
// pages share as they would share the server, and follows the other page's saves (its `storage` listener). Who is
// signed in is part of that state, so here it is kept per page instead: `PER_PAGE` keeps the signed-in person (and
// their name) in each page's own session storage, and puts them back when the store reads its state.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { THEIRS_WORDS } from '../../domain/docs/readStamp.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const RAVI = { me: { id: '00000000-0000-4000-8000-00000000a072', email: 'ravi@example.test' }, name: 'Ravi Kumar (made up)' };

/** Each page keeps its own signed-in person; everything else is shared through local storage, as on the server. */
const PER_PAGE = () => {
  const key = 'avala.journey.memory.v1', mine = 'avala.test.signed-in';
  const get = Storage.prototype.getItem, set = Storage.prototype.setItem;
  Storage.prototype.getItem = function (k: string) {
    const v = get.call(this, k);
    if (this !== window.localStorage || k !== key || v === null) return v;
    const s = JSON.parse(v);
    const who = JSON.parse(get.call(window.sessionStorage, mine) ?? 'null');
    s.me = who?.me ?? null;
    if (who?.myName) s.myName = who.myName; else delete s.myName;
    return JSON.stringify(s);
  };
  Storage.prototype.setItem = function (k: string, v: string) {
    if (this !== window.localStorage || k !== key) return set.call(this, k, v);
    const s = JSON.parse(v);
    set.call(window.sessionStorage, mine, JSON.stringify({ me: s.me ?? null, myName: s.myName ?? null }));
    delete s.me; delete s.myName;
    return set.call(this, k, JSON.stringify(s));
  };
};

/** The analyst signs in and sets up; Ravi is made a member of the workspace. Returns the process's address. */
async function setUp(page: Page, context: BrowserContext) {
  await context.addInitScript(PER_PAGE);
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ KEY, gold, RAVI }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    const ws = s.workspaces[0];
    const since = new Date().toISOString();
    const people = ((s.people ??= {})[ws.id] ??= { members: [], invites: [], audit: [] });
    if (!people.members.some((m: { userId: string }) => m.userId === s.me.id)) people.members.push({ userId: s.me.id, name: 'analyst', email: s.me.email, role: 'admin', job: null, canApprove: true, since });
    people.members.push({ userId: RAVI.me.id, name: RAVI.name, email: RAVI.me.email, role: 'editor', job: null, canApprove: false, since });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, gold, RAVI });
  return processUrl;
}

/** Ravi's page: signed in as Ravi before the product loads. */
async function asRavi(context: BrowserContext, url: string) {
  const ravi = await context.newPage();
  await ravi.goto('/robots.txt');
  await ravi.evaluate(r => sessionStorage.setItem('avala.test.signed-in', JSON.stringify({ me: r.me, myName: r.name })), RAVI);
  await ravi.goto(url);
  return ravi;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type State = any;
/** What the shared store holds now, read from a page. */
const shared = async <T,>(page: Page, read: (s: State) => T): Promise<T> => read(await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY));
const working = (s: State) => s.revisions.find((r: { state: string }) => r.state === 'working').model;

test('the Process stage: two steps renamed at once are both kept; the same step renamed by both: the second is told, and the first stands', async ({ page, context }) => {
  test.setTimeout(150_000);
  const processUrl = await setUp(page, context);
  await page.goto(`${processUrl}/process`);
  const ravi = await asRavi(context, `${processUrl}/process`);
  for (const p of [page, ravi]) await expect(p.getByLabel('Name of step 3', { exact: true })).toBeVisible();
  const third = await page.getByLabel('Name of step 3', { exact: true }).inputValue();
  const rename = async (p: Page, n: number, name: string) => {
    await p.getByLabel(`Name of step ${n}`, { exact: true }).fill(name);
    await p.getByLabel(`Name of step ${n}`, { exact: true }).press('Enter');
  };

  // Different steps: the analyst renames step 1; Ravi, whose page still shows the old draft, renames step 2. Both stand.
  await rename(page, 1, 'Made-up step 1, by the analyst');
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
  await expect.poll(() => shared(ravi, s => working(s).steps.some((x: { name: string }) => x.name === 'Made-up step 1, by the analyst'))).toBe(true);
  await rename(ravi, 2, 'Made-up step 2, by Ravi');
  await expect(ravi.getByTestId('save-state')).toHaveText('All changes saved');
  await expect(ravi.getByRole('alert').filter({ hasText: 'Someone else' })).toHaveCount(0);
  expect(await shared(page, s => working(s).steps.map((x: { name: string }) => x.name))).toEqual(expect.arrayContaining(['Made-up step 1, by the analyst', 'Made-up step 2, by Ravi']));

  // The same step: the analyst renames step 3; Ravi renames it too from what his page read. His is not written over
  // the analyst's: he is told what it reads now, and the analyst's name stands.
  await rename(page, 3, 'Made-up step 3, by the analyst');
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
  await expect.poll(() => shared(ravi, s => working(s).steps.some((x: { name: string }) => x.name === 'Made-up step 3, by the analyst'))).toBe(true);
  await rename(ravi, 3, 'Made-up step 3, by Ravi');
  const told = ravi.getByRole('alert').filter({ hasText: 'Someone else changed' });
  await expect(told).toHaveText(`Someone else changed the name of step "${third}" a moment ago, in another window or by someone else: it now reads "Made-up step 3, by the analyst". Your change was not saved, so theirs stands and is shown here. Make your change again if it should still stand.`);
  const names = await shared(page, s => working(s).steps.map((x: { name: string }) => x.name));
  expect(names).toContain('Made-up step 3, by the analyst');
  expect(names).not.toContain('Made-up step 3, by Ravi');

  // Both pages, opened again, show all three.
  for (const p of [page, ravi]) {
    await p.reload();
    await expect(p.getByLabel('Name of step 1', { exact: true })).toHaveValue('Made-up step 1, by the analyst');
    await expect(p.getByLabel('Name of step 2', { exact: true })).toHaveValue('Made-up step 2, by Ravi');
    await expect(p.getByLabel('Name of step 3', { exact: true })).toHaveValue('Made-up step 3, by the analyst');
  }
});

test('Flows and Work items: the map\'s shape chosen by both, and work items changed by both, each kept or told', async ({ page, context }) => {
  test.setTimeout(180_000);
  const processUrl = await setUp(page, context);

  // The map's shape: the analyst chooses a simple flow; Ravi, from what his page read, chooses it too. He is told the
  // analyst chose first and what, and takes it; nothing is written over without a word.
  await page.goto(`${processUrl}/flows`);
  await expect(page.getByTestId('flow-map')).toBeVisible();
  const ravi = await asRavi(context, `${processUrl}/flows`);
  await expect(ravi.getByTestId('flow-map')).toHaveAttribute('data-shape', 'swimlanes');
  await page.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }).click();
  await expect(page.getByTestId('flow-map')).toHaveAttribute('data-shape', 'simple');
  await ravi.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }).click();
  const shape = ravi.getByTestId('save-conflict');
  await expect(shape).toContainText('Someone else changed this first');
  await expect(shape).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(shape.getByTestId('theirs')).toContainText('Maps drawn as: Simple flow.');
  await shape.getByRole('button', { name: 'Take theirs' }).click();
  await expect(ravi.getByTestId('flow-map')).toHaveAttribute('data-shape', 'simple');

  // Work items: each renames a different item at once, and both stand; then Ravi selects the item the analyst renamed,
  // from what his page read: refused and told, and the analyst's title stands.
  await page.goto(`${processUrl}/work-items`);
  await expect.poll(() => shared(page, s => Object.keys(s.proposals ?? {}).length)).toBeGreaterThan(0);
  await ravi.goto(`${processUrl}/work-items`);
  const titleOf = async (p: Page, n: number) => (await p.getByTestId('work-items').getByTestId('proposal').nth(n).getByRole('button', { expanded: false }).first().innerText()).trim();
  const first = await titleOf(page, 1), second = await titleOf(ravi, 2);
  const retitle = async (p: Page, title: string, next: string) => {
    await p.getByTestId('work-items').getByTestId('proposal').filter({ hasText: title }).getByRole('button', { name: title, exact: true }).first().click();
    await p.getByLabel(`Title of ${title}`).fill(next);
    await p.getByRole('button', { name: 'Save item' }).click();
  };
  await retitle(page, first, 'Made-up item, by the analyst');
  await expect(page.getByTestId('work-items').getByTestId('proposal').filter({ hasText: 'Made-up item, by the analyst' })).toHaveCount(1);
  await retitle(ravi, second, 'Made-up item, by Ravi');
  await expect(ravi.getByTestId('save-conflict')).toHaveCount(0);
  await expect(ravi.getByTestId('work-items').getByTestId('proposal').filter({ hasText: 'Made-up item, by Ravi' })).toHaveCount(1);
  const titles = () => shared(page, s => (Object.values(s.proposals) as { title: string }[][])[0]!.map(x => x.title));
  expect(await titles()).toEqual(expect.arrayContaining(['Made-up item, by the analyst', 'Made-up item, by Ravi']));
  // A click, not check(): the selection is refused, so the box does not stay ticked.
  await ravi.getByTestId('work-items').getByLabel(`Select ${first}`, { exact: true }).click();
  const item = ravi.getByTestId('save-conflict');
  await expect(item).toContainText('Someone else changed this first');
  await expect(item).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(item.getByTestId('theirs')).toContainText('Made-up item, by the analyst');
  await item.getByRole('button', { name: 'Take theirs' }).click();
  await expect(ravi.getByTestId('work-items').getByTestId('proposal').filter({ hasText: 'Made-up item, by the analyst' })).toHaveCount(1);
  expect(await titles()).toEqual(expect.arrayContaining(['Made-up item, by the analyst', 'Made-up item, by Ravi']));
});

test('the board: edits and moves by each at once are kept or the second is told, the board follows when shown again, and a sprint completed meanwhile is said', async ({ page, context }) => {
  test.setTimeout(150_000);
  await setUp(page, context);
  const projectId = await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const projectId = crypto.randomUUID(), sprintId = crypto.randomUUID(), epic = crypto.randomUUID();
    const at = new Date(Date.now() - 86_400_000).toISOString();
    (s.projects ??= []).push({ id: projectId, name: 'Made-up board for two', description: '', workspaceId: s.workspaces[0].id });
    (s.sprints ??= []).push({ id: sprintId, projectId, name: 'Sprint 1', goal: 'Made up: the goal.', startsOn: null, endsOn: null, state: 'active', startedAt: at, closedAt: null });
    const item = (id: string, i: number, type: string, title: string, parentId: string | null, sprint: string | null) => ({
      id, projectId, parentId, type, title, description: `Made up: what ${title} is for.`, acceptance: [], status: 'todo', priority: null, ownerId: null,
      estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [], requirements: [], snapshot: {}, updatedAt: at, sortOrder: i, labels: [], sprintId: sprint,
    });
    s.workItems = [...(s.workItems ?? []), item(epic, 0, 'epic', 'Made-up epic', null, null),
      ...[1, 2, 3, 4].map(n => item(crypto.randomUUID(), n, 'story', `Made-up story ${n}`, epic, sprintId)), item(crypto.randomUUID(), 5, 'story', 'Made-up story 5', epic, null)];
    localStorage.setItem(KEY, JSON.stringify(s));
    return projectId;
  }, KEY);
  const url = `/board/${projectId}`;
  await page.goto(url);
  const ravi = await asRavi(context, url);
  const board = (p: Page) => p.getByTestId('board');
  for (const p of [page, ravi]) {
    await board(p).getByLabel('Sprint', { exact: true }).selectOption({ label: 'Sprint 1 (active)' });
    await expect(board(p).getByTestId('board-card')).toHaveCount(4);
  }
  const panel = (p: Page) => p.getByTestId('item-panel');
  const card = (p: Page, title: string) => board(p).getByTestId('board-card').filter({ has: p.getByText(title, { exact: true }) });
  const open = async (p: Page, title: string) => { await card(p, title).getByRole('button').first().click(); await expect(panel(p).getByLabel('Title')).toHaveValue(title); };
  const close = (p: Page) => panel(p).getByRole('button', { name: 'Close' }).click();
  const move = async (p: Page, title: string, to: string) => { await open(p, title); await panel(p).getByLabel('Status').selectOption({ label: to }); };
  type Stored = { title: string; status: string; description: string; sprintId: string | null };
  const stored = (title: string) => shared(page, s => (s.workItems as Stored[]).find(x => x.title === title)!);
  // Ravi's page has the analyst's save (it shares the store's storage, as two people share the server).
  const heard = (title: string, check: (x: Stored) => boolean) => expect.poll(() => shared(ravi, s => { const x = (s.workItems as Stored[]).find(i => i.title === title); return Boolean(x && check(x)); })).toBe(true);

  // 1. One item, two fields, at once: the analyst renames story 1 while Ravi's panel on it is open; Ravi changes its
  //    description. Both stand. Ravi is told the title changed meanwhile, and his panel shows it.
  await open(page, 'Made-up story 1');
  await open(ravi, 'Made-up story 1');
  await panel(page).getByLabel('Title').fill('Made-up story 1, renamed by the analyst');
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel(page).getByLabel('Title')).toHaveValue('Made-up story 1, renamed by the analyst');
  await heard('Made-up story 1, renamed by the analyst', x => Boolean(x));
  await panel(ravi).getByLabel('Description').fill('Made up: the description, by Ravi.');
  await panel(ravi).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel(ravi).getByTestId('item-meanwhile')).toHaveText('Your change is saved. Someone else changed this item meanwhile: the title. It is shown as it is now.');
  await expect(panel(ravi).getByLabel('Title')).toHaveValue('Made-up story 1, renamed by the analyst');
  const one = await stored('Made-up story 1, renamed by the analyst');
  expect(one.description).toContain('Made up: the description, by Ravi.');
  await close(page); await close(ravi);

  // 2. Two items moved at once, one each: both stand, and nobody is told anything, since nothing of theirs moved.
  await move(page, 'Made-up story 2', 'Done'); await close(page);
  await heard('Made-up story 2', x => x.status === 'done');
  await move(ravi, 'Made-up story 3', 'Testing');
  await expect(panel(ravi).getByTestId('item-meanwhile')).toHaveCount(0);
  await close(ravi);
  expect((await stored('Made-up story 2')).status).toBe('done');
  expect((await stored('Made-up story 3')).status).toBe('testing');

  // 3. One field of one item, changed by both. Ravi has story 4 open (an item is read whole when its panel opens, so
  //    it is open before the analyst's move); the analyst moves it to Done; Ravi, from what his panel read, moves it to
  //    In review. His is not written: he sees what it reads now and what was his, and saves his over it.
  await open(ravi, 'Made-up story 4');
  await move(page, 'Made-up story 4', 'Done'); await close(page);
  await heard('Made-up story 4', x => x.status === 'done');
  await panel(ravi).getByLabel('Status').selectOption({ label: 'In review' });
  const both = panel(ravi).getByTestId('save-conflict');
  await expect(both).toContainText(THEIRS_WORDS.choose);
  await expect(both).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(both.getByTestId('theirs')).toHaveText('Status: Done');
  await expect(both.getByTestId('mine')).toHaveText('Status: In review');
  await expect(panel(ravi).getByLabel('Status')).toHaveValue('done');
  expect((await stored('Made-up story 4')).status).toBe('done');
  await both.getByRole('button', { name: 'Save mine over it' }).click();
  await expect(both).toHaveCount(0);
  await expect(panel(ravi).getByLabel('Status')).toHaveValue('in_review');
  expect((await stored('Made-up story 4')).status).toBe('in_review');
  await close(ravi);

  // 3b. The same title typed by both: Ravi is shown the analyst's, takes it, and his panel shows it.
  await open(page, 'Made-up story 3'); await open(ravi, 'Made-up story 3');
  await panel(page).getByLabel('Title').fill('Made-up story 3, by the analyst');
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
  await heard('Made-up story 3, by the analyst', () => true);
  await panel(ravi).getByLabel('Title').fill('Made-up story 3, by Ravi');
  await panel(ravi).getByRole('button', { name: 'Save', exact: true }).click();
  const title = panel(ravi).getByTestId('save-conflict');
  await expect(title.getByTestId('theirs')).toHaveText('Title: Made-up story 3, by the analyst');
  await expect(title.getByTestId('mine')).toHaveText('Title: Made-up story 3, by Ravi');
  await title.getByRole('button', { name: 'Take theirs' }).click();
  await expect(panel(ravi).getByTestId('save-conflict')).toHaveCount(0);
  await expect(panel(ravi).getByLabel('Title')).toHaveValue('Made-up story 3, by the analyst');
  expect(await shared(page, s => (s.workItems as Stored[]).some(x => x.title === 'Made-up story 3, by Ravi'))).toBe(false);
  await close(page); await close(ravi);

  // 3c. A board shown again reads its items again. The analyst's page still shows story 4 in Done; brought back into
  //     view, it shows Ravi's In review. Ravi, with story 3's panel open and words typed in it, brings his page back
  //     into view after the analyst moved story 2: the board shows the move, and his panel and words stay as they were.
  const shown = async (p: Page) => { await p.bringToFront(); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };
  await expect(page.getByTestId('column-done').getByTestId('board-card').filter({ hasText: 'Made-up story 4' })).toHaveCount(1);
  await shown(page);
  await expect(page.getByTestId('column-in_review').getByTestId('board-card').filter({ hasText: 'Made-up story 4' })).toHaveCount(1);
  await open(ravi, 'Made-up story 3, by the analyst');
  await panel(ravi).getByLabel('Description').fill('Made up: typed by Ravi, not saved yet.');
  await move(page, 'Made-up story 2', 'Testing'); await close(page);
  await heard('Made-up story 2', x => x.status === 'testing');
  await shown(ravi);
  await expect(ravi.getByTestId('column-testing').getByTestId('board-card').filter({ hasText: 'Made-up story 2' })).toHaveCount(1);
  await expect(panel(ravi).getByLabel('Description')).toHaveValue('Made up: typed by Ravi, not saved yet.');
  await expect(panel(ravi).getByLabel('Title')).toHaveValue('Made-up story 3, by the analyst');
  await panel(ravi).getByRole('button', { name: 'Discard' }).click();
  await close(ravi);

  // 4. The analyst completes the sprint (the unfinished stories go back to the backlog). Ravi's page still shows it
  //    running: he moves story 1, and is told it is no longer in Sprint 1; then he completes the sprint too, and is told
  //    it was completed a moment ago, and shown it.
  await board(page).getByTestId('sprint-bar').getByRole('button', { name: 'Complete sprint' }).click();
  await page.getByTestId('complete-sprint').getByRole('button', { name: 'Complete sprint' }).click();
  await expect(page.getByTestId('complete-sprint')).toHaveCount(0);
  await expect.poll(() => shared(ravi, s => s.sprints[0].state)).toBe('closed');
  await move(ravi, 'Made-up story 1, renamed by the analyst', 'In progress');
  await expect(panel(ravi).getByTestId('item-meanwhile')).toHaveText('Your change is saved. Someone else changed this item meanwhile: the sprint (it is no longer in Sprint 1). It is shown as it is now.');
  await close(ravi);
  const moved = await stored('Made-up story 1, renamed by the analyst');
  expect([moved.status, moved.sprintId]).toEqual(['in_progress', null]);
  await board(ravi).getByTestId('sprint-bar').getByRole('button', { name: 'Complete sprint' }).click();
  await ravi.getByTestId('complete-sprint').getByRole('button', { name: 'Complete sprint' }).click();
  await expect(ravi.getByTestId('complete-sprint')).toHaveCount(0);
  await expect(ravi.getByTestId('board-meanwhile')).toHaveText('Sprint 1 was completed a moment ago, by someone else or in another window. The board shows it as it is now.');
  await expect(board(ravi).getByLabel('Sprint', { exact: true })).toHaveValue(await shared(ravi, s => s.sprints[0].id));
  await expect(board(ravi).getByTestId('sprint-bar').getByRole('button', { name: 'Complete sprint' })).toHaveCount(0);
  // Each item's history names who changed it.
  await board(page).getByLabel('Sprint', { exact: true }).selectOption({ label: 'All work' });
  await open(page, 'Made-up story 1, renamed by the analyst');
  await panel(page).getByTestId('item-activity').getByRole('tab', { name: 'History' }).click();
  await expect(panel(page).getByTestId('item-history')).toContainText(`${RAVI.name} changed the status from To do to In progress`);
});
