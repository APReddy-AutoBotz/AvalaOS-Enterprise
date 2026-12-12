// A board of hundreds and of thousands (plan `claude/plan-12-to-13-dec.md`, third chat, block 3): the board reads its
// cards without their long texts and an item's panel reads its own when it opens. At 400 and at 2,000 made-up items:
// every card is on the board, each column counts what its items say, the search finds the last one, an opened item
// shows its description and criteria, a change of status is kept, and the export holds every item whole. Every item
// here is made up for Avala OS.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const STATUSES = ['todo', 'in_progress', 'in_review', 'testing', 'ready_for_release', 'done'] as const;
const LONG = 'Made up for Avala OS: what the team needs to know about this item, as long as a real description. '.repeat(6);

/** A board of `n` made-up items in 10 lanes (an epic each), spread over the columns, put in the in-browser store. */
async function board(page: Page, n: number) {
  await signInAndCreateProcess(page);
  const projectId = await page.evaluate(({ KEY, n, STATUSES, LONG }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const projectId = crypto.randomUUID();
    (s.projects ??= []).push({ id: projectId, name: `Made-up board of ${n}`, description: '', workspaceId: s.workspaces[0].id });
    const epics = Array.from({ length: 10 }, (_, e) => crypto.randomUUID());
    const at = new Date(Date.UTC(2026, 11, 1)).toISOString();
    const item = (id: string, i: number, type: string, parentId: string | null, status: string, title: string) => ({
      id, projectId, parentId, type, title, description: LONG, acceptance: [`Made up: the criterion of item ${i}.`],
      status, priority: null, ownerId: null, estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [],
      requirements: [], snapshot: {}, updatedAt: at, sortOrder: i, labels: [],
    });
    s.workItems = [
      ...(s.workItems ?? []),
      ...epics.map((id, e) => item(id, e, 'epic', null, 'todo', `Made-up epic ${e + 1}`)),
      ...Array.from({ length: n - 10 }, (_, i) => item(crypto.randomUUID(), 10 + i, 'story', epics[i % 10]!, STATUSES[i % STATUSES.length]!, `Made-up story ${i + 1}`)),
    ];
    localStorage.setItem(KEY, JSON.stringify(s));
    return projectId;
  }, { KEY, n, STATUSES, LONG });
  return projectId;
}

/** How many cards each column holds across the lanes, as the board shows them. */
const columnCounts = (page: Page) => page.evaluate(statuses => Object.fromEntries(statuses.map(st => [st, document.querySelectorAll(`[data-testid="column-${st}"] [data-testid="board-card"]`).length])), [...STATUSES]);

for (const n of [400, 2000]) {
  test(`a board of ${n}: every card, the counts, the search, an item opened whole, a status kept, the export whole`, async ({ page }) => {
    test.setTimeout(240_000);
    const projectId = await board(page, n);
    const start = Date.now();
    await page.goto(`/board/${projectId}`);
    const b = page.getByTestId('board');
    await expect(b.getByTestId('board-card')).toHaveCount(n - 10, { timeout: 60_000 });
    test.info().annotations.push({ type: 'time', description: `${n} items: the board in ${Date.now() - start} ms` });
    // Each column holds what its items say: the stories go round the six columns in turn.
    const stories = n - 10;
    const want = Object.fromEntries(STATUSES.map((st, k) => [st, Math.floor(stories / 6) + (k < stories % 6 ? 1 : 0)]));
    expect(await columnCounts(page)).toEqual(want);
    // The search finds the last story by its title.
    await b.getByLabel('Find an item').fill(`Made-up story ${stories}`);
    await expect(b.getByTestId('board-card')).toHaveCount(1);
    // Opened, the item shows its description and criteria, which the card did not hold.
    await b.getByTestId('board-card').getByRole('button').click();
    const panel = page.getByTestId('item-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel('Description')).toHaveValue(/what the team needs to know about this item/);
    await expect(panel).toContainText(`the criterion of item ${n - 1}.`);
    // A change of status is kept, and the board counts it.
    await panel.getByLabel('Status').selectOption({ label: 'Done' });
    await panel.getByRole('button', { name: 'Close' }).click();
    await b.getByLabel('Find an item').fill('');
    await expect(b.getByTestId('board-card')).toHaveCount(n - 10);
    const after = await columnCounts(page);
    const lastStatus = STATUSES[(stories - 1) % 6]!;
    if (lastStatus !== 'done') { expect(after[lastStatus]).toBe(want[lastStatus]! - 1); expect(after.done).toBe(want.done! + 1); }
    const kept = await page.evaluate(({ KEY, title }) => JSON.parse(localStorage.getItem(KEY)!).workItems.find((i: { title: string }) => i.title === title), { KEY, title: `Made-up story ${stories}` });
    expect(kept.status).toBe('done');
    expect(kept.description).toBe(LONG);
    // The export holds every item whole: the cards held no description, the file does.
    await b.getByRole('button', { name: 'Export' }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-panel').getByRole('button', { name: 'Download for Jira (CSV)' }).click()]);
    const text = fs.readFileSync((await file.path())!, 'utf8');
    expect(text).toContain('what the team needs to know about this item');
    expect(text).toContain(`Made-up story ${stories}`);
  });
}
