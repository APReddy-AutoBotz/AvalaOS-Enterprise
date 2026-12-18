// Two people adding files to one process at the same time (found with #519, fixed 16 December 2026; rule 24: a fault live
// today). Each page gives a file the next free key on the list as that page last read it, so both gave "doc-1"; the
// store kept the first and refused the second, and the second person's file was not added. The key is now chosen again
// and the file kept. Two windows of the in-browser store stand for the two people; every file is made up.
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const kept = (page: Page): Promise<any[]> => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).sources, KEY);

test('a file added while someone else adds one to the same process is kept too, under its own key', async ({ page, context }) => {
  test.setTimeout(90_000);
  await signInAndCreateProcess(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole('heading', { name: 'Add sources' })).toBeVisible();
  await expect(other.getByText('No sources yet')).toBeVisible();

  // The first person's file is kept; the other page still shows no source, as it read the list before.
  await page.getByLabel('Upload source files').setInputFiles([file('made-up-one.txt', 'Made-up: the first person adds this procedure.')]);
  await expect(page.getByTestId('upload-note')).toHaveText(/made-up-one\.txt: Added: 1 passages\./, { timeout: 20_000 });
  await expect(other.getByTestId('source-row')).toHaveCount(0);

  await other.getByLabel('Upload source files').setInputFiles([file('made-up-two.txt', 'Made-up: the second person adds this one.'), file('made-up-three.txt', 'Made-up: and this one after it.')]);
  await expect(other.getByTestId('upload-note')).toHaveCount(2, { timeout: 20_000 });
  await expect(other.getByTestId('upload-note').filter({ hasText: 'Added' })).toHaveCount(2);
  await expect(other.getByTestId('source-row')).toHaveCount(3);

  // Each under its own key, its passages with it.
  const rows = await kept(other);
  expect(rows.map(r => [r.fileName, r.key])).toEqual([['made-up-one.txt', 'doc-1'], ['made-up-two.txt', 'doc-2'], ['made-up-three.txt', 'doc-3']]);
  for (const r of rows) for (const s of r.segments) expect([s.sourceId, s.id.split(':')[0]]).toEqual([r.key, r.key]);
});
