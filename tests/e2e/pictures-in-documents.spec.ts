// Pictures inside Word and PowerPoint files, read on this device (overnight plan 3 of 13 December 2026, task 1; kept
// open for the owner). The files are made up and built when the test runs. In the first three tests the recognising is
// stood in for (window.__avalaScanStandIn.pictures, test build only): the browser still decodes and draws each picture.
// The last runs the real engine on a made-up screenshot, from the site's own files under the site's policy, and logs
// what it read and how long the file took, for the report. No AI call.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { signInAndCreateProcess } from './helpers.ts';
import { png, pptxWithPictures, wordWithPictures } from '../../domain/ingest/fixtures/pictures/build.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const standIn = (pictures: Record<number, { paragraphs: string[]; confidence?: number }>) => async ({ page }: { page: import('@playwright/test').Page }) =>
  page.addInitScript(p => { (window as unknown as { __avalaScanStandIn: unknown }).__avalaScanStandIn = { pages: {}, pictures: p }; }, pictures);
const kept = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('avala.journey.memory.v1') ?? '{}') as { sources?: { segments: { text: string; locator: { cell?: string; heading?: string; section?: string } }[]; warnings: string[] }[] };
  return s.sources?.at(-1)?.segments.map(x => [x.locator.cell ?? '', x.text]) ?? [];
});

test('a screenshot in a Word document is read in its place, labelled with its picture and its sureness', async ({ page }) => {
  await standIn({ 1: { paragraphs: ['Post invoice: MIRO', 'Amount: 1,234.00'] } })({ page });
  await signInAndCreateProcess(page);
  const file = wordWithPictures(['The clerk posts the made-up invoice, as the screen below shows.', { pic: 'image1.png', widthCm: 15, heightCm: 8 }, 'Then the clerk files it.'], { 'image1.png': png(800, 400) });
  await page.getByLabel('Upload source files').setInputFiles([{ name: 'made-up-posting.docx', mimeType: DOCX, buffer: Buffer.from(file) }]);
  await expect(page.getByTestId('upload-note')).toContainText('Added: 4 passages.', { timeout: 30_000 });
  await expect(page.getByTestId('source-row')).toContainText(READER_WORDS.picturesRead(1, 100));
  expect(await kept(page)).toEqual([
    ['', 'The clerk posts the made-up invoice, as the screen below shows.'],
    [READER_WORDS.pictureLabel(1, 100), 'Post invoice: MIRO'],
    [READER_WORDS.pictureLabel(1, 100), 'Amount: 1,234.00'],
    ['', 'Then the clerk files it.'],
  ]);
});

test('a Word file that is only pictures is added, read from its pictures', async ({ page }) => {
  await standIn({ 1: { paragraphs: ['Made-up procedure, page one.'] }, 2: { paragraphs: ['Made-up procedure, page two.'] } })({ page });
  await signInAndCreateProcess(page);
  const file = wordWithPictures([{ pic: 'p1.png', widthCm: 21, heightCm: 29 }, { pic: 'p2.png', widthCm: 21, heightCm: 29 }], { 'p1.png': png(1200, 1700), 'p2.png': png(1201, 1700) });
  await page.getByLabel('Upload source files').setInputFiles([{ name: 'made-up-scan.docx', mimeType: DOCX, buffer: Buffer.from(file) }]);
  await expect(page.getByTestId('upload-note')).toContainText('Added: 2 passages.', { timeout: 30_000 });
  await expect(page.getByTestId('source-row')).toContainText(READER_WORDS.picturesRead(2, 100));
});

test('a picture on a slide is read; the logo on every slide is left out and said so', async ({ page }) => {
  await standIn({ 1: { paragraphs: ['Made-up screen: Approve'] } })({ page });
  await signInAndCreateProcess(page);
  const logo = png(600, 300);
  const file = pptxWithPictures([
    { title: 'Made-up approval', pictures: [{ pic: 'logo.png', widthCm: 5, heightCm: 2.5 }, { pic: 'screen.png', widthCm: 20, heightCm: 11 }] },
    { title: 'Made-up filing', pictures: [{ pic: 'logo.png', widthCm: 5, heightCm: 2.5 }] },
    { title: 'Made-up close', pictures: [{ pic: 'logo.png', widthCm: 5, heightCm: 2.5 }] },
  ], { 'logo.png': logo, 'screen.png': png(800, 400) });
  await page.getByLabel('Upload source files').setInputFiles([{ name: 'made-up-deck.pptx', mimeType: PPTX, buffer: Buffer.from(file) }]);
  await expect(page.getByTestId('upload-note')).toContainText('Added: 4 passages.', { timeout: 30_000 });
  const row = page.getByTestId('source-row');
  await expect(row).toContainText(READER_WORDS.picturesRead(1, 100));
  await expect(row).toContainText(READER_WORDS.picturesLeftOut(3));
  // The browser drew the one picture read, and only that one.
  expect(await page.evaluate(() => (window as unknown as { __avalaScanStandInLog?: number[] }).__avalaScanStandInLog)).toEqual([1]);
});

test('the real engine on a made-up screenshot in a Word document: read in its place, with how long it took', async ({ page }) => {
  test.setTimeout(240_000);
  await signInAndCreateProcess(page);
  const shot = new Uint8Array(readFileSync('domain/ingest/fixtures/screenshot.png'));
  const file = wordWithPictures(['The clerk enters the made-up invoice on this screen.', { pic: 'image1.png', widthCm: 16, heightCm: 8.3 }, 'Then the clerk presses Post.'], { 'image1.png': shot });
  const started = Date.now();
  await page.getByLabel('Upload source files').setInputFiles([{ name: 'made-up-screen.docx', mimeType: DOCX, buffer: Buffer.from(file) }]);
  const note = page.getByTestId('upload-note');
  await expect(note).toHaveCount(1, { timeout: 180_000 });
  const took = Date.now() - started;
  const read = await kept(page);
  const warnings = await page.getByTestId('source-row').textContent();
  // For the report: what the engine made of the screenshot, and how long the file took to be read, engine start included.
  console.log(`Real engine on a made-up screenshot in Word: ${await note.textContent()} in ${took} ms\n${JSON.stringify(read, null, 1)}\n${warnings}`);
  await expect(note).toContainText('Added:');
  expect(read.some(([cell, text]) => cell.startsWith('picture 1, read from a picture') && /Supplier/i.test(text))).toBe(true);
});
