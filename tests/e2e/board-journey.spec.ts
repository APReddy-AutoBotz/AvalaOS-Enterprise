// The Board's whole journey (third chat, block 2 of the review of the twenty-second release's walk, 12 December
// 2026): work items confirmed on a process go to a new project; a sprint is planned and started with four of them;
// two people move them; the burndown and cycle time read what was done; the sprint is completed; and the Jira file
// carries the board as it stands. Each stage is checked against what the next one shows. Nothing real: the invoice
// sample's process, a made-up project and a made-up second person ("Ravi Kumar (made up)"), who stands in the
// in-browser store as a second member of the workspace, signed in on the same browser.
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const RAVI = { id: '00000000-0000-4000-8000-00000000a071', email: 'ravi@example.test', name: 'Ravi Kumar (made up)' };
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const stored = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);

/** Who is signed in on the in-browser store, as the server would know them: the person and their membership. */
async function signedInAs(page: Page, me: { id: string; email: string }, member?: { name: string }) {
  await page.evaluate(({ KEY, me, member }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.me = me;
    if (member) for (const p of Object.values(s.people ?? {}) as { members: { userId: string }[] }[]) {
      if (!p.members.some(m => m.userId === me.id)) p.members.push({ userId: me.id, name: member.name, email: me.email, role: 'editor', job: null, canApprove: false, since: new Date().toISOString() } as never);
    }
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, me, member });
}

/** RFC 4180, as the export writes it: quoted cells may hold commas, quotes and line breaks. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && s[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

test('the board\'s whole journey: confirmed work, a sprint run by two people, its burndown and cycle time, completed, and the Jira file', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1680, height: 1000 });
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
  const analyst = (await stored(page)).me as { id: string; email: string };

  // 1. Work items: every proposal confirmed to a new project.
  await page.reload();
  await stage(page, 'Work items');
  const items = page.getByTestId('work-items');
  await expect(items.getByTestId('proposal').first()).toBeVisible();
  const total = await items.getByTestId('proposal').count();
  const titles = await items.getByTestId('proposal').evaluateAll(ps => ps.map(p => p.querySelector('button[aria-expanded]')!.textContent!.trim()));
  await items.getByRole('button', { name: 'Select all' }).click();
  const confirm = page.getByTestId('confirm-panel');
  await expect(confirm).toContainText(`${total} selected`);
  await confirm.getByLabel('New project name').fill('Made-up AP automation');
  await confirm.getByRole('button', { name: `Confirm ${total} to the board` }).click();
  await expect(confirm.getByRole('status')).toContainText(`${total} items added to the board`);

  // 2. The board: what was confirmed, once each; epics head the lanes, the rest are cards in To do.
  await confirm.getByRole('button', { name: 'Open the board' }).click();
  const board = page.getByTestId('board');
  await expect(page.getByRole('heading', { name: 'Delivery board', level: 1 })).toBeVisible();
  const boardUrl = page.url();
  const work = ((await stored(page)).workItems as { id: string; title: string; type: string; sortOrder?: number; parentId: string | null }[]);
  expect(work.map(w => w.title).sort()).toEqual([...titles].sort());
  const epics = work.filter(w => w.type === 'epic');
  const cards = work.filter(w => w.type !== 'epic').sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  await expect(page.getByTestId('epic-lane')).toHaveCount(epics.length);
  await expect(page.getByTestId('column-todo').getByTestId('board-card')).toHaveCount(cards.length);
  expect(cards.length).toBeGreaterThanOrEqual(4);
  const [A, B, C, D] = cards.slice(0, 4).map(c => c.title) as [string, string, string, string];

  // 3. A sprint planned with four of them, then started.
  await board.getByRole('button', { name: 'Sprints', exact: true }).click();
  const sprints = page.getByTestId('sprints');
  await sprints.getByRole('button', { name: 'New sprint' }).click();
  await expect(sprints.getByLabel('Sprint name')).toHaveValue('Sprint 1');
  await sprints.getByLabel('Sprint goal').fill('Made-up goal: the first invoices end to end');
  await sprints.getByRole('button', { name: 'Add sprint' }).click();
  await sprints.getByRole('button', { name: 'Close' }).click();
  const panel = page.getByTestId('item-panel');
  const card = (title: string) => board.getByTestId('board-card').filter({ has: page.getByText(title, { exact: true }) });
  const open = async (title: string) => { await card(title).getByRole('button').first().click(); await expect(panel.getByLabel('Title')).toHaveValue(title); };
  const close = () => panel.getByRole('button', { name: 'Close' }).click();
  for (const t of [A, B, C, D]) { await open(t); await panel.getByLabel('Sprint').selectOption({ label: 'Sprint 1' }); await close(); }
  // A carries an owner and a label, to see them again in the Jira file.
  await open(A);
  await panel.getByLabel('Owner').selectOption({ label: 'analyst' });
  await panel.getByLabel('Add a label').fill('made-up-payments');
  await panel.getByLabel('Add a label').press('Enter');
  await expect(panel.getByTestId('label')).toHaveText(['made-up-payments']);
  await close();
  await board.getByRole('button', { name: 'Sprints', exact: true }).click();
  await sprints.getByTestId('sprint-row').first().getByRole('button', { name: 'Start' }).click();
  await expect(sprints.getByTestId('sprint-row').first()).toContainText('Active');
  await sprints.getByRole('button', { name: 'Close' }).click();
  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'Sprint 1 (active)' });
  await expect(board.getByTestId('sprint-bar')).toContainText('Made-up goal: the first invoices end to end');
  await expect(board.getByTestId('board-card')).toHaveCount(4);

  // 4. The analyst moves three: A to In progress and then Done, B to In progress, C to Testing.
  const move = async (t: string, ...to: string[]) => { await open(t); for (const s of to) await panel.getByLabel('Status').selectOption({ label: s }); await close(); };
  await move(A, 'In progress', 'Done');
  await move(B, 'In progress');
  await move(C, 'Testing');

  // 5. A second person moves two: C to Done, and D straight from To do to Done.
  await signedInAs(page, { id: RAVI.id, email: RAVI.email }, { name: RAVI.name });
  await page.goto(boardUrl);
  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'Sprint 1 (active)' });
  await move(C, 'Done');
  await move(D, 'Done');
  // Each item's history names who moved it.
  await open(C);
  await panel.getByTestId('item-activity').getByRole('tab', { name: 'History' }).click();
  const hist = panel.getByTestId('item-history');
  await expect(hist).toContainText(`${RAVI.name} changed the status from Testing to Done`);
  await expect(hist).toContainText('analyst changed the status from To do to Testing');
  await close();
  await signedInAs(page, analyst);
  await page.goto(boardUrl);
  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'Sprint 1 (active)' });

  // 6. The board as it stands, against the burndown and cycle time.
  await expect(page.getByTestId('column-done').getByTestId('board-card')).toHaveCount(3);
  await expect(page.getByTestId('column-in_progress').getByTestId('board-card')).toHaveCount(1);
  const flow = page.getByTestId('sprint-flow');
  await flow.getByRole('button', { name: 'Show the burndown and cycle time' }).click();
  const chart = flow.getByTestId('burndown');
  await expect(chart.getByRole('img')).toHaveAttribute('aria-label', 'Work left in Sprint 1: 4 of 4 at the start, 1 of 4 now.');
  const cycle = flow.getByTestId('cycle-time');
  // A and C were started before they were done; D went straight to Done, so it is left out and counted.
  await expect(cycle).toContainText('Cycle time of 2 finished items: the middle is ');
  await expect(cycle).toContainText('1 finished item is left out: the board\'s history shows no start of work for it.');
  // Minutes of work read as such, never "0 days".
  await expect(cycle).not.toContainText(' 0 days');

  // 7. The sprint completed: B, the one not done, goes back to the backlog; the three done stay with it.
  await board.getByTestId('sprint-bar').getByRole('button', { name: 'Complete sprint' }).click();
  const complete = page.getByTestId('complete-sprint');
  await expect(complete).toContainText('1 unfinished item will go back to the backlog. 3 done items stay with Sprint 1.');
  await complete.getByRole('button', { name: 'Complete sprint' }).click();
  await expect(complete).toHaveCount(0);
  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'Sprint 1 (completed)' });
  await expect(board.getByTestId('board-card')).toHaveCount(3);
  await expect(card(B)).toHaveCount(0);
  await flow.getByRole('button', { name: 'Show the burndown and cycle time' }).click();
  await expect(chart.getByRole('img')).toHaveAttribute('aria-label', 'Work left in Sprint 1: 4 of 4 at the start, 1 of 4 when it was completed.');
  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'Backlog (no sprint)' });
  await expect(card(B)).toHaveCount(1);

  // 8. The Jira file: every item once, its type and parent, its status as the board shows it, A's owner and label,
  // and the sprint each item was done in, in words (Jira cannot take a sprint it does not know by its own number).
  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'All work' });
  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-panel').getByRole('button', { name: 'Download for Jira (CSV)' }).click()]);
  expect(download.suggestedFilename()).toBe('Made-up-AP-automation-jira.csv');
  const [head, ...rows] = parseCsv(fs.readFileSync((await download.path())!, 'utf8'));
  const col = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(total);
  const row = (title: string) => rows.find(r => r[col('Summary')] === title)!;
  expect(rows.map(r => r[col('Summary')]).sort()).toEqual([...titles].sort());
  for (const e of epics) expect(row(e.title)[col('Issue Type')]).toBe('Epic');
  for (const c of cards) {
    const r = row(c.title);
    const parent = work.find(w => w.id === c.parentId);
    expect(r[col('Parent')], c.title).toBe(parent ? row(parent.title)[col('Issue ID')] : '');
  }
  const status = (t: string) => row(t)[col('Status')];
  expect([status(A), status(B), status(C), status(D)]).toEqual(['Done', 'In progress', 'Done', 'Done']);
  for (const c of cards.slice(4)) expect(status(c.title)).toBe('To do');
  expect(row(A)[col('Assignee')]).toBe('analyst');
  const labels = (t: string) => head!.flatMap((h, i) => (h === 'Labels' && row(t)[i] ? [row(t)[i]] : []));
  expect(labels(A)).toContain('made-up-payments');
  const description = (t: string) => row(t)[col('Description')]!;
  for (const t of [A, C, D]) expect(description(t)).toContain('Sprint: Sprint 1');
  expect(description(B)).not.toContain('Sprint:');
  // The text of each item, its criteria and requirement codes, as the board holds them.
  const whole = (await stored(page)).workItems as { title: string; acceptance: string[]; requirements: string[] }[];
  for (const w of whole) {
    for (const a of w.acceptance) expect(description(w.title), w.title).toContain(a);
    if (w.requirements.length) expect(description(w.title)).toContain(`Requirements: ${w.requirements.join(', ')}`);
  }
});
