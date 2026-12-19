// The team's own status columns on a Delivery board (third chat, 19 December 2026; plan
// `claude/plan-board-columns-13-dec.md`; rule domain/workitems/columns.ts; screens journey/pages/BoardColumns.tsx).
// A team names its columns, gives each a kind, orders them, adds one and retires others; the board, the item panel,
// sprints, the burndown, My work and the history then count and name work by those columns. Made-up names only.
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';

async function boardWithItems(page: Page, titles: string[]) {
  await signInAndCreateProcess(page);
  await page.goto('/board');
  const board = page.getByTestId('board');
  await board.getByRole('button', { name: 'New project' }).click();
  await board.getByLabel('New project name').fill('Made-up invoices');
  await board.getByRole('button', { name: 'Create project' }).click();
  for (const title of titles) {
    await board.getByRole('button', { name: 'New item' }).click();
    const d = page.getByTestId('new-item');
    await d.getByLabel('Title').fill(title);
    await d.getByRole('button', { name: 'Add item' }).click();
    await expect(d).toHaveCount(0);
  }
  return board;
}

test('a team sets its own columns, and the board, the panel, sprints and My work count by their kinds', async ({ page }) => {
  const board = await boardWithItems(page, ['Made-up match invoice', 'Made-up approve payment', 'Made-up pay vendor']);
  const panel = page.getByTestId('item-panel');
  // One item is assigned to the person, for My work.
  await board.getByRole('button', { name: 'Made-up pay vendor' }).click();
  await panel.getByLabel('Owner').selectOption({ label: 'analyst' });
  await panel.getByRole('button', { name: 'Close' }).click();

  await board.getByRole('button', { name: 'Columns', exact: true }).click();
  const dialog = page.getByTestId('columns-dialog');
  await expect(dialog.getByTestId('column-row')).toHaveCount(8);
  await expect(dialog.getByLabel('Name of column 1')).toHaveValue('To do');
  // "To do" holds the three new items: it cannot be retired yet.
  await expect(dialog.getByTestId('column-row').first()).toContainText('3 items are in this column now.');
  await expect(dialog.getByTestId('column-row').first().getByRole('button', { name: 'Retire' })).toBeDisabled();

  // The team's names; "Done" becomes the business's acceptance; three of the eight retired; a UAT column added before it.
  await dialog.getByLabel('Name of column 1').fill('Ready to build');
  await dialog.getByLabel('Name of column 2').fill('Building');
  for (const name of ['In review', 'Testing', 'Ready for release']) {
    const row = dialog.getByTestId('column-row').filter({ has: page.locator(`input[value="${name}"]`) });
    await row.getByRole('button', { name: 'Retire' }).click();
  }
  await expect(dialog.getByTestId('column-row')).toHaveCount(5);
  await expect(dialog.getByTestId('retired-columns')).toContainText('In review');
  await dialog.getByLabel('Name of column 3').fill('Accepted by the business');
  await dialog.getByRole('button', { name: 'Add a column' }).click();
  await dialog.getByLabel('Name of column 6').fill('UAT');
  await expect(dialog.getByLabel('Kind of column 6')).toHaveValue('working');
  for (let n = 0; n < 3; n++) await dialog.getByRole('button', { name: 'Move UAT left' }).click();
  await expect(dialog.getByLabel('Name of column 3')).toHaveValue('UAT');
  // On hold becomes the vendor's wait: still held apart.
  await dialog.getByLabel('Name of column 6').fill('Waiting for the vendor');
  const result = await new AxeBuilder({ page }).include('[data-testid="columns-dialog"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
  await dialog.getByRole('button', { name: 'Save columns' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(board.getByRole('status')).toContainText('The columns of Made-up invoices are saved.');

  // The board draws the team's columns in their order; held work stays apart.
  await expect(board.getByTestId('column-heads')).toContainText('Ready to build');
  await expect(board.getByTestId('column-heads').locator('> div')).toHaveText([/Ready to build/, /Building/, /UAT/, /Accepted by the business/]);
  const lane = board.getByRole('region', { name: 'Work without an epic' });
  await expect(lane.getByTestId('column-todo').getByTestId('board-card')).toHaveCount(3);

  // The panel offers the columns shown, by their names; Accepted counts as done for the progress.
  await lane.getByRole('button', { name: 'Made-up match invoice' }).click();
  await expect(panel.getByLabel('Status').locator('option')).toHaveText(['Ready to build', 'Building', 'UAT', 'Accepted by the business', 'Blocked', 'Waiting for the vendor']);
  await panel.getByLabel('Status').selectOption({ label: 'Accepted by the business' });
  await expect(panel.getByLabel('Status')).toHaveValue('done');
  // The history names the team's columns.
  await panel.getByRole('tab', { name: 'History' }).click();
  await expect(panel.getByTestId('item-history')).toContainText('changed the status from Ready to build to Accepted by the business');
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(lane.getByTestId('column-done').getByTestId('board-card')).toHaveCount(1);
  await expect(lane).toContainText('1 of 3 done');
  await lane.getByRole('button', { name: 'Made-up approve payment' }).click();
  await panel.getByLabel('Status').selectOption({ label: 'Waiting for the vendor' });
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(lane.getByTestId('blocked')).toContainText('Made-up approve payment (Waiting for the vendor)');

  // New work goes to the first column, by its name.
  await board.getByRole('button', { name: 'New item' }).click();
  await page.getByTestId('new-item').getByLabel('Title').fill('Made-up file receipt');
  await page.getByTestId('new-item').getByRole('button', { name: 'Add item' }).click();
  await expect(lane.getByTestId('column-todo').getByTestId('board-card')).toHaveCount(2);

  // Kept: read again after a reload.
  await page.reload();
  await expect(page.getByTestId('board').getByTestId('column-heads')).toContainText('Accepted by the business');

  // A sprint: completing it moves what is not of a done kind; the burndown says it reads today's kinds.
  const b2 = page.getByTestId('board');
  await b2.getByRole('button', { name: 'Sprints', exact: true }).click();
  const sprints = page.getByTestId('sprints');
  await sprints.getByRole('button', { name: 'New sprint' }).click();
  await sprints.getByRole('button', { name: 'Add sprint' }).click();
  await sprints.getByTestId('sprint-row').first().getByRole('button', { name: 'Start' }).click();
  await sprints.getByRole('button', { name: 'Close' }).click();
  for (const title of ['Made-up match invoice', 'Made-up pay vendor']) {
    await b2.getByRole('button', { name: title }).click();
    await panel.getByLabel('Sprint').selectOption({ label: 'Sprint 1 (active)' });
    await panel.getByRole('button', { name: 'Close' }).click();
  }
  await b2.getByLabel('Sprint').selectOption({ label: 'Sprint 1 (active)' });
  await b2.getByTestId('sprint-flow').getByRole('button', { name: 'Show the burndown and cycle time' }).click();
  await expect(b2.getByTestId('kinds-today')).toContainText('read every status by its column\'s kind today');
  await b2.getByTestId('sprint-bar').getByRole('button', { name: 'Complete sprint' }).click();
  await expect(page.getByTestId('complete-sprint')).toContainText('1 unfinished item will go back to the backlog. 1 done item stays with Sprint 1.');
  await page.getByTestId('complete-sprint').getByRole('button', { name: 'Complete sprint' }).click();
  await expect(page.getByTestId('complete-sprint')).toHaveCount(0);

  // My work: the assigned item is open, named by its board's column.
  await page.goto('/work');
  await expect(page.getByTestId('my-items')).toContainText('Made-up pay vendor');
  await expect(page.getByTestId('my-items')).toContainText('Ready to build');
});

test('the Columns setting refuses what a board cannot take, in plain words, and saves nothing', async ({ page }) => {
  const board = await boardWithItems(page, ['Made-up one']);
  await board.getByRole('button', { name: 'Columns', exact: true }).click();
  const dialog = page.getByTestId('columns-dialog');
  await expect(dialog.getByRole('button', { name: 'Save columns' })).toBeDisabled();
  await dialog.getByLabel('Kind of column 1').selectOption('done');
  await dialog.getByRole('button', { name: 'Save columns' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('The first column must be a "Not started" one: new work goes there.');
  await dialog.getByLabel('Kind of column 1').selectOption('todo');
  await dialog.getByLabel('Name of column 2').fill('To do');
  await dialog.getByRole('button', { name: 'Save columns' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Two columns are called "To do". Give each its own name.');
  await dialog.getByLabel('Name of column 2').fill('In progress');
  await dialog.getByLabel('Kind of column 6').selectOption('working');
  await dialog.getByRole('button', { name: 'Save columns' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('One column at least must count as done.');
  // A column added and taken away before saving leaves nothing behind.
  await dialog.getByLabel('Kind of column 6').selectOption('done');
  await dialog.getByRole('button', { name: 'Add a column' }).click();
  await expect(dialog.getByTestId('column-row')).toHaveCount(9);
  await dialog.getByTestId('column-row').nth(8).getByRole('button', { name: 'Remove' }).click();
  await expect(dialog.getByTestId('column-row')).toHaveCount(8);
  await expect(dialog.getByRole('button', { name: 'Save columns' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(board.getByTestId('column-heads')).toContainText('In progress');
});

test('a viewer sees the team\'s columns but is not offered the setting', async ({ page }) => {
  const board = await boardWithItems(page, ['Made-up one']);
  await board.getByRole('button', { name: 'Columns', exact: true }).click();
  await page.getByTestId('columns-dialog').getByLabel('Name of column 6').fill('Accepted');
  await page.getByTestId('columns-dialog').getByRole('button', { name: 'Save columns' }).click();
  await expect(page.getByTestId('columns-dialog')).toHaveCount(0);
  await page.evaluate(KEY => { const s = JSON.parse(localStorage.getItem(KEY)!); s.workspaces[0].role = 'viewer'; localStorage.setItem(KEY, JSON.stringify(s)); }, KEY);
  await page.reload();
  const b = page.getByTestId('board');
  await expect(b.getByTestId('column-heads')).toContainText('Accepted');
  await expect(b.getByRole('button', { name: 'Columns', exact: true })).toHaveCount(0);
});
