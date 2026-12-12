// An organization's whole journey, with nothing real (first chat, block 4 of claude/review-evening-12-dec.md): an
// organization with two workspaces, the wall between them, a person in both, the organization's owner, and removing a
// person from one workspace only. Each stage is checked against what the next shows.
//
// What this covers, and what it cannot. The wall itself is the database's: its row rules and the links that carry a
// workspace (`workspace_walls`, held by supabase/tests/workspace_walls.sql and baseline_rules.sql). The in-browser
// store keeps no per-person wall: it serves any workspace it holds. So this test checks the screens' half of the wall,
// for the hardest case, a person in both: every list, the board's search, Ask Avala's request and the content file
// read only the workspace in view. For a member of one only, it gives the screens what the server would answer that
// person (their own workspaces, `listWorkspaces`), as #476 stands in for an invited person signing up.
//
// Three things stand in for the server: an invited person signing up (the claim, `joins` below), who is signed in
// (`signInAs`: the account and the workspaces the server lists for it), and Ask Avala (window.__avalaStandIns).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { openSettings, shot, signOut } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const ORG = 'Made-up Holdings Ltd';
const A = { name: 'Made-up Finance', process: 'Made-up supplier invoices', board: 'Made-up invoices board', item: 'Match a made-up invoice' };
const B = { name: 'Made-up Payroll', process: 'Made-up payroll changes', board: 'Made-up payroll board', item: 'Check a made-up payslip' };
const OWNER = { email: 'asha.rao@example.test', name: 'Asha Rao (made-up)' };
// The same person in both workspaces: one account, one id.
const PRIYA = { id: '7b1f6a0e-2c1d-4e5f-8a9b-0c1d2e3f4a51', email: 'priya.nair@example.test', name: 'Priya Nair (made-up)' };
const KIRAN = { id: '7b1f6a0e-2c1d-4e5f-8a9b-0c1d2e3f4a52', email: 'kiran.das@example.test', name: 'Kiran Das (made-up)' }; // A only
const LEE = { id: '7b1f6a0e-2c1d-4e5f-8a9b-0c1d2e3f4a53', email: 'lee.wong@example.test', name: 'Lee Wong (made-up)' }; // B only
const ONLY_A = [A.name, A.process, A.board, A.item, KIRAN.name];
const ONLY_B = [B.name, B.process, B.board, B.item, LEE.name];

type Who = { id: string; email: string; name: string };

/** The database's claim when an invited address signs up, done on the in-browser store's state, with the person's id. */
async function joins(page: Page, workspace: string, who: Who) {
  await page.evaluate(({ KEY, workspace, who }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const w = s.workspaces.find((x: { name: string }) => x.name === workspace);
    const p = s.people[w.id];
    const inv = p.invites.find((i: { email: string }) => i.email === who.email);
    if (!inv) throw new Error(`no invitation for ${who.email} in ${workspace}`);
    p.invites = p.invites.filter((i: { email: string }) => i.email !== who.email);
    p.members.push({ userId: who.id, name: who.name, email: who.email, role: inv.role, job: inv.job, canApprove: inv.canApprove, since: new Date().toISOString() });
    p.audit.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), kind: 'joined', actor: '', subject: who.email, detail: '' });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, workspace, who });
}

/**
 * Who is signed in, and the workspaces the server lists for them: the owner's list, or a member's own. The sign-in
 * itself is the server's; here the person signs out on screen, and the account and its workspaces are given to the
 * in-browser store while nobody is signed in, so nothing the page writes can cross them.
 */
async function signInAs(page: Page, who: Who, workspaces: { name: string; role: string; job: string | null; canApprove: boolean; canAddWorkspace: boolean }[]) {
  await signOut(page);
  await expect(page).toHaveURL(/\/signin$/);
  await page.evaluate(({ KEY, who, workspaces }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const all = (s.allWorkspaces ??= s.workspaces);
    s.me = { id: who.id, email: who.email };
    s.myName = who.name;
    s.workspaces = workspaces.map(w => ({ ...all.find((x: { name: string }) => x.name === w.name), role: w.role, job: w.job, canApprove: w.canApprove, canAddWorkspace: w.canAddWorkspace }));
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, who, workspaces });
  await page.goto('/processes');
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
}

async function switchTo(page: Page, name: string) {
  await page.getByRole('banner').getByRole('button', { name: /^Workspace: / }).click();
  await page.getByTestId('workspace-menu').getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole('banner').getByRole('button', { name: new RegExp(`^Workspace: .* · ${name}$`) })).toBeVisible();
}

/** Downloads the workspace in view's content and reads the file back. */
async function download(page: Page) {
  await openSettings(page, 'Content');
  const panel = page.getByTestId('workspace-content');
  const [file] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: /^Download (the content|it again)$/ }).click()]);
  const text = fs.readFileSync((await file.path())!, 'utf8');
  await expect(page.getByTestId('content-done')).toContainText('The file is downloaded.');
  return { text, json: JSON.parse(text) };
}

const invite = async (page: Page, who: Who, role: string) => {
  await openSettings(page, 'People');
  const people = page.getByTestId('people');
  await people.getByLabel('Work email').fill(who.email);
  await people.getByLabel('Role for the new person').selectOption({ label: role });
  await people.getByRole('button', { name: 'Add person' }).click();
  await expect(people.getByRole('status')).toContainText(`Invitation saved for ${who.email}.`);
};

/** A process and a board with one item, owned by `owner`, in the workspace in view. */
async function processAndBoard(page: Page, w: typeof A, owner: Who) {
  await page.goto('/processes');
  await page.getByLabel('Process name').fill(w.process);
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
  const url = page.url().replace(/\/sources$/, '');
  await page.getByTestId('process-people').getByLabel('Analyst').selectOption({ label: owner.name });
  await expect(page.getByTestId('process-people').getByLabel('Analyst').locator('option:checked')).toHaveText(owner.name);
  await page.goto('/board');
  const board = page.getByTestId('board');
  await board.getByRole('button', { name: 'New project' }).click();
  await board.getByLabel('New project name').fill(w.board);
  await board.getByRole('button', { name: 'Create project' }).click();
  await board.getByRole('button', { name: 'New item' }).click();
  const d = page.getByTestId('new-item');
  await d.getByLabel('Title').fill(w.item);
  await d.getByLabel('Owner').selectOption({ label: owner.name });
  await d.getByRole('button', { name: 'Add item' }).click();
  await expect(board.getByRole('button', { name: w.item })).toBeVisible();
  return url;
}

const noneOf = (text: string, names: string[]) => names.filter(n => text.includes(n));

test('an organization of two workspaces: the wall between them, a person in both, the owner, and a removal from one', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => { (window as any).__avalaStandIns = { askWorkspace: [{ sentences: [], missing: 'Not in the record (made up).' }] }; });

  // 1. The owner's first sign-in: the organization and its first workspace, then a second from the workspace menu.
  await page.goto('/processes');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Organization').fill(ORG);
  await page.getByLabel('First workspace').fill(A.name);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  const ownerId = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).me.id, KEY);
  const owner: Who = { id: ownerId, ...OWNER };
  await openSettings(page, 'Your name');
  await page.getByTestId('your-name').getByLabel('Name').fill(OWNER.name);
  await page.getByTestId('your-name').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('your-name').getByRole('status')).toHaveText('Saved.');

  await page.getByRole('banner').getByRole('button', { name: /^Workspace: / }).click();
  await page.getByTestId('workspace-menu').getByRole('button', { name: 'New workspace' }).click();
  await page.getByTestId('new-workspace').getByLabel('New workspace').fill(B.name);
  await page.getByTestId('new-workspace').getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('banner').getByRole('button', { name: `Workspace: ${ORG} · ${B.name}` })).toBeVisible();

  // 2. People: Priya in both, Kiran in Finance only, Lee in Payroll only; each signs up (the claim stood in for).
  await invite(page, PRIYA, 'Business analyst');
  await invite(page, LEE, 'Business analyst');
  await switchTo(page, A.name);
  await invite(page, PRIYA, 'Business analyst');
  await invite(page, KIRAN, 'Viewer');
  for (const [w, who] of [[A.name, PRIYA], [A.name, KIRAN], [B.name, PRIYA], [B.name, LEE]] as const) await joins(page, w, who);
  await page.reload();

  // 3. Each workspace's own process, with Priya named as its analyst, and its own board, with an item she owns.
  const urlA = await processAndBoard(page, A, PRIYA);
  await switchTo(page, B.name);
  const urlB = await processAndBoard(page, B, PRIYA);

  // 4. The wall, seen by the owner, who is in both. In Finance: nothing of Payroll in any list, search or read.
  await switchTo(page, A.name);
  await page.goto('/processes');
  const main = page.getByRole('main');
  await expect(main.getByText(A.process)).toBeVisible();
  expect(noneOf(await main.innerText(), ONLY_B)).toEqual([]);
  await page.goto('/board');
  const board = page.getByTestId('board');
  await expect(board.getByLabel('Project').locator('option')).toHaveText([A.board]);
  await board.getByLabel('Find an item').fill('payslip');
  await expect(board.getByRole('button', { name: B.item })).toHaveCount(0);
  await board.getByLabel('Find an item').fill('invoice');
  await expect(board.getByRole('button', { name: A.item })).toBeVisible();
  await openSettings(page, 'People');
  const peopleList = page.getByTestId('people-list');
  for (const n of [OWNER.name, PRIYA.name, KIRAN.name]) await expect(peopleList).toContainText(n);
  await expect(peopleList).not.toContainText(LEE.name);

  // Ask Avala about the workspace: its request carries Finance's processes, people and board, and nothing of Payroll.
  await page.goto('/processes');
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await expect(panel.getByLabel('Asking about')).toHaveValue('w');
  const box = panel.getByLabel('Your question');
  await box.fill('Which processes and boards are there, and who works here?');
  await box.press('Enter');
  await expect(panel.getByTestId('ask-turn')).toContainText('Not in the record (made up).', { timeout: 20_000 });
  const asked = await page.evaluate(() => ((window as any).__avalaStandInSent as { task: string; text?: string }[]).filter(c => c.task === 'askWorkspace').map(c => c.text ?? '').join('\n'));
  // The facts sent are chosen by the question: this one names the workspace, its processes, its people and its boards
  // (an item's title only when a question asks about items).
  for (const n of [A.name, A.process, A.board, PRIYA.name, KIRAN.name]) expect(asked, n).toContain(n);
  expect(noneOf(asked, ONLY_B)).toEqual([]);
  // What it offers to ask about is this workspace's too.
  expect(noneOf((await panel.getByLabel('Asking about').locator('option').allInnerTexts()).join('\n'), ONLY_B)).toEqual([]);
  await page.goto('/processes');

  // Each workspace's content file holds its own and nothing of the other.
  const fileA = await download(page);
  expect(fileA.json.processes.map((p: { name: string }) => p.name)).toEqual([A.process]);
  expect(fileA.json.boards.map((b: { name: string }) => b.name)).toEqual([A.board]);
  expect(fileA.json.processes[0].people.analyst).toBe(PRIYA.name);
  expect(fileA.json.boards[0].items[0].owner).toBe(PRIYA.name);
  expect(noneOf(fileA.text, ONLY_B)).toEqual([]);
  expect(fileA.text).not.toContain('@');
  await switchTo(page, B.name);
  const fileB = await download(page);
  expect(fileB.json.processes.map((p: { name: string }) => p.name)).toEqual([B.process]);
  expect(noneOf(fileB.text, ONLY_A)).toEqual([]);

  // A process of the other workspace opened by its address moves the top bar there, and names only that workspace's people.
  await switchTo(page, A.name);
  await page.goto(`${urlB}/process`);
  await expect(page.getByRole('banner').getByRole('button', { name: `Workspace: ${ORG} · ${B.name}` })).toBeVisible();
  await expect(page.getByTestId('process-people').getByLabel('Analyst').locator('option')).toHaveText(['Nobody named', OWNER.name, PRIYA.name, LEE.name]);
  await shot(page, 'organization-journey-1-other-process');

  // 5. The organization's owner may add a workspace; Priya, in both but not the owner, may not. She sees both, and
  // in each only its own: her work and its processes.
  const ownerList = [A, B].map(w => ({ name: w.name, role: 'admin', job: null, canApprove: true, canAddWorkspace: true }));
  const priyaBoth = [A, B].map(w => ({ name: w.name, role: 'editor', job: 'business_analyst', canApprove: false, canAddWorkspace: false }));
  await page.getByRole('banner').getByRole('button', { name: /^Workspace: / }).click();
  await expect(page.getByTestId('workspace-menu').getByRole('button', { name: 'New workspace' })).toBeVisible();
  await page.keyboard.press('Escape');
  await signInAs(page, PRIYA, priyaBoth);
  await page.getByRole('banner').getByRole('button', { name: /^Workspace: / }).click();
  const menu = page.getByTestId('workspace-menu');
  await expect(menu.getByRole('listitem')).toHaveCount(2);
  await expect(menu.getByRole('button', { name: 'New workspace' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await switchTo(page, A.name);
  await page.goto('/work');
  await expect(main.getByText(A.item)).toBeVisible();
  expect(noneOf(await main.innerText(), ONLY_B)).toEqual([]);
  await switchTo(page, B.name);
  await page.goto('/work');
  await expect(main.getByText(B.item)).toBeVisible();
  expect(noneOf(await main.innerText(), ONLY_A)).toEqual([]);

  // 6. The owner removes Priya from Finance only.
  await signInAs(page, owner, ownerList);
  await switchTo(page, A.name);
  await openSettings(page, 'People');
  page.once('dialog', d => void d.accept());
  await page.getByTestId('people').getByRole('button', { name: `Remove ${PRIYA.name}` }).click();
  await expect(page.getByTestId('people-list')).not.toContainText(PRIYA.name);
  await page.getByTestId('people').getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.getByTestId('audit')).toContainText(`${OWNER.name} removed ${PRIYA.name}`);

  // Finance lets go of her: no longer named on its process, its item unassigned, not in its file.
  await page.goto(`${urlA}/process`);
  await expect(page.getByTestId('process-people').getByLabel('Analyst')).toHaveValue('');
  await expect(page.getByTestId('process-people').getByLabel('Analyst').locator('option')).toHaveText(['Nobody named', OWNER.name, KIRAN.name]);
  const afterA = await download(page);
  expect(afterA.json.processes[0].people.analyst).toBeNull();
  expect(afterA.json.boards[0].items[0].owner).toBeNull();
  expect(afterA.text).not.toContain(PRIYA.name);

  // Payroll keeps her: in its people, named on its process, owning its item, in its file; its trail has no removal.
  await switchTo(page, B.name);
  await openSettings(page, 'People');
  await expect(page.getByTestId('people-list')).toContainText(PRIYA.name);
  await page.getByTestId('people').getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.getByTestId('audit')).not.toContainText('removed');
  await page.goto(`${urlB}/process`);
  await expect(page.getByTestId('process-people').getByLabel('Analyst').locator('option:checked')).toHaveText(PRIYA.name);
  const afterB = await download(page);
  expect(afterB.json.processes[0].people.analyst).toBe(PRIYA.name);
  expect(afterB.json.boards[0].items[0].owner).toBe(PRIYA.name);
  expect(afterB.json.people.map((p: { name: string }) => p.name)).toContain(PRIYA.name);

  // 7. Priya afterwards, a member of Payroll only (what the server now lists for her): only Payroll is named, with
  // nothing to switch to, and her work there is still hers.
  await signInAs(page, PRIYA, [priyaBoth[1]!]);
  await expect(page.getByTestId('workspace-name')).toContainText(B.name);
  await expect(page.getByRole('banner').getByRole('button', { name: /^Workspace: / })).toHaveCount(0);
  await expect(main.getByText(B.process)).toBeVisible();
  expect(noneOf(await main.innerText(), ONLY_A)).toEqual([]);
  await page.goto('/work');
  await expect(main.getByText(B.item)).toBeVisible();
  await shot(page, 'organization-journey-2-after-removal');
});
