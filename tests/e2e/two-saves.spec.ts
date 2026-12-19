// Two people saving at once (overnight plan of 10 December 2026, block 1): on Documents, Flows and Work items a save
// names what it read and is refused when someone else changed it first. Here the two people are two windows of one
// browser; the in-browser store refuses as the database does. The person who is refused keeps what they typed, reads
// the one rule's words (domain/site/trouble.ts), sees the other version, and chooses: save mine over it, or take theirs.
import fs from 'node:fs';
import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { THEIRS_WORDS } from '../../domain/docs/readStamp.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();

/** A process with the invoice sample's record, and a second window on it: the second person. */
async function twoWindows(page: Page, context: BrowserContext, at: string) {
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
  await page.goto(`${processUrl}/${at}`);
  // Work items brings the derived items into the store on its first opening: let it finish before the second person comes.
  if (at === 'work-items') await expect.poll(() => page.evaluate(KEY => Object.keys(JSON.parse(localStorage.getItem(KEY)!).proposals ?? {}).length, KEY)).toBeGreaterThan(0);
  if (at === 'flows') await expect(page.getByTestId('flow-map')).toBeVisible();
  const other = await context.newPage();
  await other.goto(`${processUrl}/${at}`);
  return other;
}

async function editSection(page: Page, words: string) {
  await page.getByRole('tab', { name: /^PDD/ }).click();
  const doc = page.getByTestId('document');
  const section = doc.getByTestId('doc-section').filter({ has: page.getByRole('button', { name: /^Edit section/ }) }).filter({ has: page.locator('p.leading-7') }).first();
  await section.getByRole('button', { name: /^Edit section/ }).click();
  await doc.getByRole('textbox').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(words);
  return doc;
}

test('Documents: a section saved by someone else first is not written over; mine is kept, theirs shown, and either can win', async ({ page, context }) => {
  test.setTimeout(150_000);
  const other = await twoWindows(page, context, 'documents');
  const mine = await editSection(page, 'My made-up words for this section.');
  const theirs = await editSection(other, 'Their made-up words for this section.');
  await theirs.getByRole('button', { name: 'Save section' }).click();
  await expect(theirs.getByTestId('edited-text').first()).toContainText('Their made-up words');

  await mine.getByRole('button', { name: 'Save section' }).click();
  const conflict = page.getByTestId('save-conflict');
  await expect(conflict).toContainText('Someone else changed this first');
  await expect(conflict).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(conflict.getByTestId('theirs')).toContainText('Their made-up words for this section.');
  await expect(mine.getByRole('textbox').first()).toContainText('My made-up words for this section.');
  await conflict.getByRole('button', { name: 'Save mine over it' }).click();
  await expect(conflict).toHaveCount(0);
  await expect(mine.getByTestId('edited-text').first()).toContainText('My made-up words for this section.');

  // The other window still holds what it read: taking the generated text back is refused too, and it can take mine.
  const back = other.getByTestId('doc-section').filter({ hasText: 'Their made-up words' }).first();
  await back.getByRole('button', { name: /^Edit section/ }).click();
  await other.getByRole('button', { name: 'Use the generated text instead' }).click();
  const second = other.getByTestId('save-conflict');
  await expect(second).toContainText('Someone else changed this first');
  await expect(second).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(second.getByTestId('theirs')).toContainText('My made-up words for this section.');
  await second.getByRole('button', { name: 'Take theirs' }).click();
  await expect(second).toHaveCount(0);
  await expect(other.getByTestId('edited-text').first()).toContainText('My made-up words for this section.');
});

test('Flows: the map\'s shape chosen by someone else first is shown; mine can be saved over it, or theirs taken', async ({ page, context }) => {
  test.setTimeout(150_000);
  const other = await twoWindows(page, context, 'flows');
  const map = page.getByTestId('flow-map');
  await expect(map).toHaveAttribute('data-shape', 'swimlanes');
  await expect(other.getByTestId('flow-map')).toHaveAttribute('data-shape', 'swimlanes');

  await other.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }).click();
  await expect(other.getByTestId('flow-map')).toHaveAttribute('data-shape', 'simple');
  await expect(other.getByTestId('save-conflict')).toHaveCount(0);

  await page.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }).click();
  const conflict = page.getByTestId('save-conflict');
  await expect(conflict).toContainText('Someone else changed this first');
  await expect(conflict).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(conflict).toContainText('What they changed:');
  await expect(conflict.getByTestId('theirs')).toContainText('Maps drawn as: Simple flow.');
  await expect(conflict.getByTestId('mine')).toContainText('Maps drawn as: Simple flow.');
  await conflict.getByRole('button', { name: 'Save mine over it' }).click();
  await expect(conflict).toHaveCount(0);
  await expect(map).toHaveAttribute('data-shape', 'simple');

  // The other window's reading is now behind: its next choice is refused, and it takes what is stored.
  await other.getByTestId('map-shape').getByRole('button', { name: 'Swimlanes' }).click();
  const second = other.getByTestId('save-conflict');
  await expect(second.getByTestId('theirs')).toContainText('Maps drawn as: Simple flow.');
  await expect(second.getByTestId('mine')).toContainText('Maps drawn as: the shape Avala OS suggests.');
  await second.getByRole('button', { name: 'Take theirs' }).click();
  await expect(second).toHaveCount(0);
  await expect(other.getByTestId('flow-map')).toHaveAttribute('data-shape', 'simple');
});

test('Work items: an item changed by someone else first is not written over; mine can win; a stale "Select all" saves nothing', async ({ page, context }) => {
  test.setTimeout(150_000);
  const other = await twoWindows(page, context, 'work-items');
  const items = page.getByTestId('work-items');
  const first = items.getByTestId('proposal').nth(1);
  await expect(first).toBeVisible();
  const title = (await first.getByRole('button', { expanded: false }).first().innerText()).trim();

  // Me: open the item and type a new title, not saved yet.
  await first.getByRole('button', { name: title, exact: true }).click();
  await page.getByLabel(`Title of ${title}`).fill('My made-up title');
  // The other person selects the same item.
  await other.getByTestId('work-items').getByLabel(`Select ${title}`, { exact: true }).check();
  await expect(other.getByTestId('work-items').getByLabel(`Select ${title}`, { exact: true })).toBeChecked();

  await page.getByRole('button', { name: 'Save item' }).click();
  const conflict = page.getByTestId('save-conflict');
  await expect(conflict).toContainText('Someone else changed this first');
  await expect(conflict).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(conflict.getByTestId('theirs')).toContainText(title);
  await expect(conflict.getByTestId('theirs')).toContainText('Selected');
  await expect(conflict.getByTestId('mine')).toContainText('My made-up title');
  await conflict.getByRole('button', { name: 'Save mine over it' }).click();
  await expect(conflict).toHaveCount(0);
  await expect(items.getByTestId('proposal').filter({ hasText: 'My made-up title' })).toHaveCount(1);

  // The other window's "Select all" names stamps that have moved on: refused before anything is written (the stamps
  // are checked first), and the line claims no more than "not saved in full", which holds on the live database too.
  await other.getByTestId('work-items').getByRole('button', { name: 'Select all' }).click();
  const second = other.getByTestId('save-conflict');
  await expect(second).toContainText('Someone else changed this first');
  await expect(second).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(second).toContainText('This change was not saved in full');
  await second.getByRole('button', { name: 'Take theirs' }).click();
  await expect(other.getByTestId('work-items').getByTestId('proposal').filter({ hasText: 'My made-up title' })).toHaveCount(1);
  const stored = await page.evaluate(KEY => Object.values(JSON.parse(localStorage.getItem(KEY)!).proposals as Record<string, { state: string }[]>)[0]!.filter(p => p.state === 'selected').length, KEY);
  expect(stored).toBe(0);
});

// Round 2 of 10 to 11 December 2026, block 1: the Assessment stage saves the same row as Flows (the costs, people's
// choices of approach and the maps' shape), so it names what it read too, and neither screen writes over the other.
test('Flows and the Assessment stage: neither writes over the other; each sees what the other changed, and only its own change is put over theirs', async ({ page, context }) => {
  test.setTimeout(150_000);
  const other = await twoWindows(page, context, 'flows');
  await expect(page.getByTestId('flow-map')).toHaveAttribute('data-shape', 'swimlanes');
  const stored = () => page.evaluate(KEY => {
    const rows = JSON.parse(localStorage.getItem(KEY)!).assessments as { decisions: { rate: { amount: number } | null; costs: { running: number | null } | null; map: { shape: string } | null } }[];
    const d = rows[rows.length - 1]!.decisions;
    return { rate: d.rate?.amount ?? null, running: d.costs?.running ?? null, shape: d.map?.shape ?? null };
  }, KEY);
  // The second person moves to the Assessment stage and enters the cost of an hour.
  await stage(other, 'Assessment');
  await other.getByLabel('Currency').fill('eur');
  await other.getByLabel('Cost per hour').fill('40');
  await other.getByRole('button', { name: 'Save figures' }).click();
  await expect.poll(stored).toEqual({ rate: 40, running: null, shape: null });
  await expect(other.getByTestId('save-conflict')).toHaveCount(0);

  // Flows read the row before that: its shape is refused, and it says what the other person changed.
  await page.getByTestId('map-shape').getByRole('button', { name: 'Simple flow' }).click();
  const conflict = page.getByTestId('save-conflict');
  await expect(conflict).toContainText('Someone else changed this first');
  await expect(conflict).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(conflict.getByTestId('theirs')).toContainText('Cost of an hour: EUR 40.');
  await expect(conflict.getByTestId('mine')).toContainText('Maps drawn as: Simple flow.');
  await conflict.getByRole('button', { name: 'Save mine over it' }).click();
  await expect(conflict).toHaveCount(0);
  await expect(page.getByTestId('flow-map')).toHaveAttribute('data-shape', 'simple');
  // Mine went on top of theirs: the cost of an hour they entered is still stored.
  await expect.poll(stored).toEqual({ rate: 40, running: null, shape: 'simple' });

  // Now the Assessment stage is behind: its next figures are refused, it shows the shape chosen on Flows, and saving
  // its own over it keeps that shape.
  await other.getByLabel('Running cost a year').fill('12000');
  await other.getByRole('button', { name: 'Save figures' }).click();
  const second = other.getByTestId('save-conflict');
  await expect(second).toContainText('Someone else changed this first');
  await expect(second).not.toContainText('Reload the page'); // the page already shows theirs (walk of 18 December 2026)
  await expect(second.getByTestId('theirs')).toContainText('Maps drawn as: Simple flow.');
  await expect(second.getByTestId('mine')).toContainText('running cost a year: 12,000.');
  await second.getByRole('button', { name: 'Save mine over it' }).click();
  await expect(second).toHaveCount(0);
  await expect.poll(stored).toEqual({ rate: 40, running: 12000, shape: 'simple' });
});

