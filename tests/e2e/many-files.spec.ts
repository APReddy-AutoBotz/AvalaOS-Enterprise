// Many files dropped on Sources at once (overnight plan 2 of 13 December 2026, second chat, task 4; kept open for the
// owner): the queue and its progress, the page usable meanwhile, the same file twice, a newer copy of a document
// already there, one that fails among many, and the order kept. Every file is made up and built in the page. The test
// build can slow each file down (window.__avalaReadDelayMs, test build only), so the page can be used while files are read.
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { BATCH_WORDS } from '../../domain/ingest/batch.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';

type Made = { name: string; text: string };
const made = (n: number, prefix = 'made-up'): Made[] => Array.from({ length: n }, (_, i) => {
  const k = String(i + 1).padStart(2, '0');
  return { name: `${prefix}-${k}.txt`, text: `Made-up procedure ${prefix} ${k}.\n\nThe made-up clerk checks item ${k} before it is posted.` };
});
/** One drop of the given files on the drop area, as a person's drop sends it. */
const drop = (page: Page, files: Made[]) => page.evaluate(fs => {
  const target = [...document.querySelectorAll('h3')].find(h => h.textContent === 'Add sources')!;
  const dt = new DataTransfer();
  for (const f of fs) dt.items.add(new File([f.text], f.name, { type: 'text/plain' }));
  target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, files);
const slow = (page: Page, ms: number) => page.evaluate(v => { (window as unknown as { __avalaReadDelayMs: number }).__avalaReadDelayMs = v; }, ms);
const title = (name: string) => name.replace(/\.txt$/, '').replace(/-/g, ' ');

test('thirty files: the queue and its progress, a note for each as it is read, every one added once', async ({ page }) => {
  await signInAndCreateProcess(page);
  await slow(page, 120);
  const files = made(30);
  await drop(page, files);
  const progress = page.getByTestId('upload-progress');
  await expect(progress).toContainText(/Reading \d+ of 30: made-up-\d\d\.txt\. \d+ waiting\./);
  // Notes come as files are read, not all at the end.
  await expect.poll(async () => page.getByTestId('upload-note').count()).toBeGreaterThan(0);
  await expect(progress).toBeVisible();
  await expect(progress).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('upload-note')).toHaveCount(30);
  await expect(page.getByTestId('upload-done')).toHaveText(BATCH_WORDS.done(30, 30));
  await expect(page.getByTestId('source-row')).toHaveCount(30);
});

test('the page stays usable while files are read: a source ticked off stays off, and files dropped meanwhile join the end', async ({ page }) => {
  await signInAndCreateProcess(page);
  await slow(page, 400);
  await drop(page, made(8));
  await expect(page.getByTestId('choose-files')).toHaveText('Add more files');
  // The first source is in the list while the rest are read: tick it off.
  const first = page.getByLabel(`Use ${title('made-up-01.txt')} for extraction`);
  await expect(first).toBeChecked({ timeout: 10_000 });
  await first.uncheck();
  await drop(page, made(2, 'late'));
  await expect(page.getByTestId('upload-progress')).toContainText(/ of 10: /);
  await expect(page.getByTestId('upload-progress')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('source-row')).toHaveCount(10);
  await expect(first).not.toBeChecked();
  await expect(page.getByTestId('choose-files')).toHaveText('Choose files');
});

test('the same file twice in one drop, or again later, is added once and said so', async ({ page }) => {
  await signInAndCreateProcess(page);
  const sop = { name: 'made-up-sop.txt', text: 'Made-up procedure.\n\nThe made-up clerk posts the invoice.' };
  await drop(page, [sop, { name: 'copy-of-made-up-sop.txt', text: sop.text }, made(1)[0]!]);
  await expect(page.getByTestId('upload-done')).toHaveText(BATCH_WORDS.done(2, 3), { timeout: 30_000 });
  await expect(page.getByTestId('upload-note').nth(1)).toContainText(BATCH_WORDS.same(title(sop.name)));
  await drop(page, [sop]);
  await expect(page.getByTestId('upload-note')).toContainText(BATCH_WORDS.same(title(sop.name)), { timeout: 30_000 });
  await expect(page.getByTestId('source-row')).toHaveCount(2);
});

test('a newer copy of a document already there is added, and the earlier copy can be archived from its note', async ({ page }) => {
  await signInAndCreateProcess(page);
  await drop(page, [{ name: 'made-up-sop.txt', text: 'Made-up procedure, first issue.\n\nThe made-up clerk posts the invoice.' }]);
  await expect(page.getByTestId('source-row')).toHaveCount(1, { timeout: 30_000 });
  await drop(page, [{ name: 'made-up-sop.txt', text: 'Made-up procedure, second issue.\n\nThe made-up clerk posts the invoice and files it.' }]);
  const note = page.getByTestId('upload-note');
  await expect(note).toContainText(BATCH_WORDS.newer('made up sop'), { timeout: 30_000 });
  await expect(page.getByTestId('source-row')).toHaveCount(2);
  await page.getByTestId('archive-earlier').click();
  await expect(note).toContainText(BATCH_WORDS.archived('made up sop'));
  await expect(page.getByTestId('source-row').filter({ hasText: 'archived' })).toHaveCount(1);
  await expect(page.getByTestId('archive-earlier')).toHaveCount(0);
});

test('one file that fails among many: the rest are added, its note says why in its place, and the order is kept', async ({ page }) => {
  await signInAndCreateProcess(page);
  const files = made(10);
  files[4] = { name: 'made-up-broken.docx', text: 'Made-up words, not a Word document.' };
  await drop(page, files);
  await expect(page.getByTestId('upload-done')).toHaveText(BATCH_WORDS.done(9, 10), { timeout: 30_000 });
  const notes = page.getByTestId('upload-note');
  // Each note in the order dropped.
  expect((await notes.allTextContents()).map(t => t.split(':')[0])).toEqual(files.map(f => f.name));
  await expect(notes.nth(4)).toContainText(READER_WORDS.notWhole('a Word document'));
  // The sources in the order dropped, the broken one not among them.
  expect(await page.getByTestId('source-row').evaluateAll(rows => rows.map(r => r.getAttribute('data-title')))).toEqual(files.filter((_, i) => i !== 4).map(f => title(f.name)));
});
