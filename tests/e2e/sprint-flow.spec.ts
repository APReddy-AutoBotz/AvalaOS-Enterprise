// The Board's burndown and cycle time for a sprint (domain/workitems/flow.ts, journey/pages/SprintFlow.tsx; first
// chat, round 2 of 11 December 2026, block 4). On the demo's board, with a made-up completed sprint and a dated
// history added to the demo's data in this test only, so the numbers never depend on the day the test runs:
//   A: in the sprint from the start, started on 1 December, done on 2 December;
//   B: in it from the start, started on 2 December, never done, moved out when the sprint was completed;
//   C: joined on 3 December and went straight from To do to Done (no start of work recorded);
//   D: in it from the start, into Testing on 2 December, done on 3 December.
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const SPRINT = 'sp-flow-test';
const seed = (page: Page) => page.route('**/demo-data/sample.json', async route => {
  const res = await route.fetch();
  const d = await res.json();
  const project = d.projects[0].id as string;
  const [a, b, c, dd] = (d.workItems as { id: string; projectId: string; status: string; sprintId?: string | null }[]).filter(i => i.projectId === project);
  let id = Math.max(0, ...d.itemEvents.map((e: { id: string }) => Number(e.id)));
  const ev = (item: string, field: string, oldValue: string | null, newValue: string | null, createdAt: string) =>
    d.itemEvents.push({ id: String(++id), workItemId: item, actorId: null, kind: 'changed', field, oldValue, newValue, createdAt });
  d.sprints = [{ id: SPRINT, projectId: project, name: 'Sprint 1', goal: '', startsOn: '2026-12-01', endsOn: '2026-12-04', state: 'closed', startedAt: '2026-12-01T09:00:00.000Z', closedAt: '2026-12-04T17:00:00.000Z' }];
  Object.assign(a, { status: 'done', sprintId: SPRINT });
  ev(a.id, 'sprint', null, SPRINT, '2026-11-30T11:00:00.000Z'); ev(a.id, 'status', 'todo', 'in_progress', '2026-12-01T10:00:00.000Z'); ev(a.id, 'status', 'in_progress', 'done', '2026-12-02T22:00:00.000Z');
  Object.assign(b, { status: 'in_progress', sprintId: null });
  ev(b.id, 'sprint', null, SPRINT, '2026-11-30T11:00:00.000Z'); ev(b.id, 'status', 'todo', 'in_progress', '2026-12-02T09:00:00.000Z'); ev(b.id, 'sprint', SPRINT, null, '2026-12-04T17:00:00.000Z');
  Object.assign(c, { status: 'done', sprintId: SPRINT });
  ev(c.id, 'sprint', null, SPRINT, '2026-12-03T08:00:00.000Z'); ev(c.id, 'status', 'todo', 'done', '2026-12-03T12:00:00.000Z');
  Object.assign(dd, { status: 'done', sprintId: SPRINT });
  ev(dd.id, 'sprint', null, SPRINT, '2026-11-30T11:00:00.000Z'); ev(dd.id, 'status', 'todo', 'testing', '2026-12-02T08:00:00.000Z'); ev(dd.id, 'status', 'testing', 'done', '2026-12-03T08:00:00.000Z');
  await route.fulfill({ response: res, json: d });
});

test('a completed sprint shows its burndown by day and the cycle time of its finished work, read from the history', async ({ page }) => {
  await seed(page);
  await page.goto('/demo/board');
  await expect(page.getByRole('heading', { name: 'Delivery board', level: 1 })).toBeVisible();
  await page.getByLabel('Sprint').selectOption({ label: 'Sprint 1 (completed)' });
  await expect(page.getByTestId('sprint-bar')).toContainText('Sprint 1');

  const flow = page.getByTestId('sprint-flow');
  await flow.getByRole('button', { name: 'Show the burndown and cycle time' }).click();
  await expect(flow.getByRole('heading', { name: 'Burndown and cycle time' })).toBeVisible();

  // The chart says what it shows; its numbers are in a table, the last point just before the sprint was completed.
  const chart = flow.getByTestId('burndown');
  await expect(chart.getByRole('img')).toHaveAttribute('aria-label', 'Work left in Sprint 1: 3 of 3 at the start, 1 of 4 when it was completed.');
  await chart.getByText('The numbers').click();
  const rows = chart.getByTestId('burndown-table').locator('tbody tr');
  await expect(rows).toHaveCount(5);
  const cells = await rows.evaluateAll(trs => trs.map(tr => [...tr.querySelectorAll('td')].slice(1).map(td => td.textContent)));
  expect(cells).toEqual([['3', '3'], ['3', '3'], ['3', '2'], ['4', '1'], ['4', '1']]);
  await expect(rows.first()).toContainText('Start');
  await expect(rows.last()).toContainText('Completed');
  await expect(chart).toContainText('Even pace to none left by the end date');
  await expect(chart).toContainText('Counted in items, not estimates.');

  // Cycle time: A (1.5 days) and D (1 day); C went straight to Done, so it is left out and counted.
  const cycle = flow.getByTestId('cycle-time');
  await expect(cycle).toContainText('Cycle time of 2 finished items: the middle is 1.3 days, from 1 day to 1.5 days, from the start of work to Done.');
  await expect(cycle).toContainText('1 finished item is left out: the board\'s history shows no start of work for it.');

  const result = await new AxeBuilder({ page }).include('[data-testid="sprint-flow"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);

  // At 380 pixels the section fits the screen: nothing wider than the page.
  await page.setViewportSize({ width: 380, height: 800 });
  await expect(flow).toBeVisible();
  const box = await flow.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 380).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
});

