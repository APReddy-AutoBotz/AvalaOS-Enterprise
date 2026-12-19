// A board past 1,000 items downloads every item, each with its sprint's name (the review of the evening of 12
// December, "Next blocks", third chat, block 1: #473 on #450). #450 reads every item whole before the download, since
// the cards hold no long texts; #473 writes the sprint's name into each item's description. Through the page's own
// buttons, both files: every item once, a sprint's items with that sprint's name, the backlog with none, and the long
// texts whole. The Supabase store's reading past the server's 1,000 rows a request is held by
// domain/workitems/cards.test.ts and domain/workitems/downloadBig.test.ts. Every item here is made up for Avala OS.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const N = 1210; // 10 epics and 1,200 stories
const SPRINTS = ['Made-up sprint 1', 'Made-up sprint 2'] as const;
const LONG = 'Made up for Avala OS: what the team needs to know about this item, as long as a real description. '.repeat(4);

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

/** Story k's sprint: the first sprint (completed), the second (running), or none, in turn. */
const sprintOf = (k: number): string | null => (k % 3 === 2 ? null : SPRINTS[k % 3]!);

async function board(page: Page) {
  await signInAndCreateProcess(page);
  return page.evaluate(({ KEY, N, SPRINTS, LONG }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const projectId = crypto.randomUUID();
    (s.projects ??= []).push({ id: projectId, name: 'Made-up board past a thousand', description: '', workspaceId: s.workspaces[0].id });
    const day = (d: number) => new Date(Date.UTC(2026, 10, d)).toISOString();
    const sprints = SPRINTS.map((name, k) => ({
      id: crypto.randomUUID(), projectId, name, goal: `Made up: the goal of ${name}.`, startsOn: k ? '2026-11-15' : '2026-11-01', endsOn: k ? '2026-11-28' : '2026-11-14',
      state: k ? 'active' : 'closed', startedAt: day(k ? 15 : 1), closedAt: k ? null : day(14),
    }));
    (s.sprints ??= []).push(...sprints);
    const epics = Array.from({ length: 10 }, () => crypto.randomUUID());
    const item = (id: string, i: number, type: string, parentId: string | null, sprintId: string | null, title: string, status: string) => ({
      id, projectId, parentId, type, title, description: LONG, acceptance: [`Made up: the criterion of ${title}.`],
      status, priority: null, ownerId: null, estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [],
      requirements: [], snapshot: {}, updatedAt: day(20), sortOrder: i, labels: [], sprintId,
    });
    s.workItems = [
      ...(s.workItems ?? []),
      ...epics.map((id, e) => item(id, e, 'epic', null, null, `Made-up epic ${e + 1}`, 'todo')),
      ...Array.from({ length: N - 10 }, (_, k) => {
        const sprint = k % 3 === 2 ? null : sprints[k % 3]!;
        // The completed sprint's work is done; the running sprint's is under way; the backlog's not started.
        return item(crypto.randomUUID(), 10 + k, 'story', epics[k % 10]!, sprint?.id ?? null, `Made-up story ${k + 1}`, !sprint ? 'todo' : sprint.state === 'closed' ? 'done' : 'in_progress');
      }),
    ];
    localStorage.setItem(KEY, JSON.stringify(s));
    return projectId;
  }, { KEY, N, SPRINTS: [...SPRINTS], LONG });
}

async function download(page: Page, button: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-panel').getByRole('button', { name: button }).click()]);
  return parseCsv(fs.readFileSync((await file.path())!, 'utf8'));
}

test('a board of 1,210 downloads every item for Jira and for Azure, each with its sprint\'s name, the backlog with none', async ({ page }) => {
  test.setTimeout(240_000);
  const projectId = await board(page);
  await page.goto(`/board/${projectId}`);
  const b = page.getByTestId('board');
  // The board shows the running sprint by itself; the backlog and every sprint are on the Sprint list.
  await expect(b.getByLabel('Sprint', { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Export' }).click();

  // Jira: every item once, by its title; each story's description names its sprint, or none.
  const [head, ...rows] = await download(page, 'Download for Jira (CSV)');
  const col = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(N);
  const byTitle = new Map(rows.map(r => [r[col('Summary')]!, r]));
  expect(byTitle.size).toBe(N);
  const wrong: string[] = [];
  for (let k = 0; k < N - 10; k++) {
    const r = byTitle.get(`Made-up story ${k + 1}`);
    const d = r?.[col('Description')] ?? '';
    const want = sprintOf(k);
    if (!r) wrong.push(`story ${k + 1}: missing`);
    else if (want ? !d.includes(`Sprint: ${want}`) || d.includes(`Sprint: ${SPRINTS.find(x => x !== want)}`) : d.includes('Sprint: ')) wrong.push(`story ${k + 1}: ${want ?? 'backlog'}`);
    else if (!d.includes('what the team needs to know about this item') || !d.includes(`the criterion of Made-up story ${k + 1}.`)) wrong.push(`story ${k + 1}: the long texts`);
  }
  expect(wrong, 'every story with its sprint, or none, and its texts whole').toEqual([]);
  for (let e = 1; e <= 10; e++) expect(byTitle.get(`Made-up epic ${e}`)?.[col('Description')]).not.toContain('Sprint: ');
  // The last story, past the 1,000th row, with the completed sprint's state as the board keeps it.
  expect(byTitle.get(`Made-up story ${N - 10}`)?.[col('Status')]).toBe(sprintOf(N - 11) === SPRINTS[0] ? 'Done' : sprintOf(N - 11) ? 'In progress' : 'To do');
  const counts = Object.fromEntries([...SPRINTS, 'none'].map(s => [s, rows.filter(r => s === 'none' ? !r[col('Description')]!.includes('Sprint: ') : r[col('Description')]!.includes(`Sprint: ${s}`)).length]));
  expect(counts).toEqual({ [SPRINTS[0]]: 400, [SPRINTS[1]]: 400, none: 410 });

  // Azure: every item once (epics as Features, stories under them), each story's description naming its sprint.
  const [aHead, ...aRows] = await download(page, 'Download for Azure DevOps (CSV)');
  expect(aRows).toHaveLength(N);
  const title = (r: string[]) => r[aHead!.indexOf('Title 1')] || r[aHead!.indexOf('Title 2')] || r[aHead!.indexOf('Title 3')]!;
  const aBy = new Map(aRows.map(r => [title(r), r[aHead!.indexOf('Description')]!]));
  expect(aBy.size).toBe(N);
  const aWrong: string[] = [];
  for (let k = 0; k < N - 10; k++) {
    const d = aBy.get(`Made-up story ${k + 1}`) ?? '';
    const want = sprintOf(k);
    if (want ? !d.includes(`Sprint: ${want}`) : d.includes('Sprint: ')) aWrong.push(`story ${k + 1}: ${want ?? 'backlog'}`);
  }
  expect(aWrong, 'Azure: every story with its sprint, or none').toEqual([]);
});
