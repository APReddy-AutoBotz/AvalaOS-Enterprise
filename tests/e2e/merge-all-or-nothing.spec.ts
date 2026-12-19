// A merge met halfway saves nothing (round 2 of the night of 11 to 12 December 2026, third chat, block 3). A merge
// writes several work items at once: the merged item, its sources set aside, their work moved under it. When someone
// else changed one of the sources first, the save is refused whole: no merged item, no source set aside, their change
// kept, and the line says so. On the live database the store now makes this one call to save_work_item_proposals
// (journey/store/supabaseStore.ts); the in-browser store here refuses the same way. Made-up process: the invoice sample.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { THEIRS_WORDS } from '../../domain/docs/readStamp.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
type Stored = { key: string; type: string; parentKey: string | null; title: string; state: string };
const stored = (page: Page): Promise<Stored[]> => page.evaluate(KEY => Object.values(JSON.parse(localStorage.getItem(KEY)!).proposals as Record<string, Stored[]>)[0]!, KEY);

test('a merge whose source someone else changed first writes nothing: no merged item, no source set aside, their change kept', async ({ page, context }) => {
  test.setTimeout(150_000);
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
  await page.goto(`${processUrl}/work-items`);
  await expect.poll(async () => (await stored(page).catch(() => [])).length).toBeGreaterThan(0);

  // Two stories under one epic: the pair a person can merge.
  const list = await stored(page);
  const pair = list.filter(p => p.type === 'story' && p.state === 'proposed').find((p, _, all) => all.some(q => q.key !== p.key && q.parentKey === p.parentKey));
  const second = list.find(q => q.type === 'story' && q.state === 'proposed' && q.key !== pair!.key && q.parentKey === pair!.parentKey)!;
  const items = page.getByTestId('work-items');
  await items.getByLabel(`Select ${pair!.title}`, { exact: true }).check();
  await items.getByLabel(`Select ${second.title}`, { exact: true }).check();
  await expect(items.getByRole('button', { name: 'Merge 2 selected into one' })).toBeEnabled();

  // The other person, in a second window, changes the first story's title and saves it.
  const other = await context.newPage();
  await other.goto(`${processUrl}/work-items`);
  const theirs = other.getByTestId('work-items');
  await theirs.getByRole('button', { name: pair!.title, exact: true }).click();
  await other.getByLabel(`Title of ${pair!.title}`).fill('Their made-up title');
  await other.getByRole('button', { name: 'Save item' }).click();
  await expect.poll(async () => (await stored(page)).find(p => p.key === pair!.key)!.title).toBe('Their made-up title');
  const before = JSON.stringify(await stored(page));

  // Me: the merge, with the stamps I read. Refused whole.
  await items.getByRole('button', { name: 'Merge 2 selected into one' }).click();
  const conflict = page.getByTestId('save-conflict');
  // No choice here (several work items at once): the line above the list since #580 (walk of 18 December 2026).
  await expect(conflict).toContainText(THEIRS_WORDS.refused);
  await expect(conflict).not.toContainText('Reload the page');
  await expect(conflict).toContainText(THEIRS_WORDS.several);
  const after = await stored(page);
  expect(JSON.stringify(after)).toBe(before);
  expect(after.some(p => p.key.startsWith('user:') && p.key.endsWith(`:${pair!.key}`))).toBe(false);
  expect(after.filter(p => p.key === pair!.key || p.key === second.key).map(p => p.state)).toEqual(expect.not.arrayContaining(['rejected']));
  expect(after.find(p => p.key === pair!.key)!.title).toBe('Their made-up title');
});
