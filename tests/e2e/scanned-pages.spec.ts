// Scanned pages read on this device (plan-scanned-pages-13-dec.md, choice B; kept open for the owner). The PDFs are made
// up and built when the test runs. In the first two tests the recognising is stood in for (window.__avalaScanStandIn,
// test build only): pdf.js still draws each page, and the stand-in gives what the test says the page holds. The rules
// are tested one by one in domain/ingest/scan.test.ts; here, what a person sees. The third runs the real engine, from
// the site's own files under the site's policy, on the scanned fixture: it checks the engine starts and reads, not
// what it reads.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { pdf } from '../../domain/ingest/fixtures/awkward/build.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';

const MIXED = Buffer.from(pdf({ pages: [
  { lines: [{ x: 72, y: 780, text: 'Page one of a made-up procedure, with text that can be selected.' }] },
  { scan: true },
  { lines: [{ x: 72, y: 780, text: 'Page three of a made-up procedure, with text that can be selected.' }] },
] }));
const SCANNED = Buffer.from(pdf({ pages: [{ scan: true }] }));

test('a scanned page among pages of text is read on this device, in its place, and said so', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __avalaScanStandIn: unknown }).__avalaScanStandIn = { pages: { 2: { paragraphs: ['The made-up clerk checks the goods receipt against the order.'] } } };
  });
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([{ name: 'made-up-procedure.pdf', mimeType: 'application/pdf', buffer: MIXED }]);
  const note = page.getByTestId('upload-note');
  await expect(note).toContainText('Added: 3 passages.', { timeout: 30_000 });
  const row = page.getByTestId('source-row').filter({ hasText: 'made up procedure' });
  await expect(row).toContainText(READER_WORDS.readFromScan([2], 100));
  await expect(row).not.toContainText('no text that can be selected');
  // pdf.js drew page 2, and only page 2, for the recogniser.
  expect(await page.evaluate(() => (window as unknown as { __avalaScanStandInLog?: number[] }).__avalaScanStandInLog)).toEqual([2]);
});

test('a scanned PDF recognised with too little sureness is not added, and says why', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __avalaScanStandIn: unknown }).__avalaScanStandIn = { pages: { 1: { paragraphs: ['Mde-up smdged wrds'], confidence: 30 } } };
  });
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([{ name: 'made-up-smudged.pdf', mimeType: 'application/pdf', buffer: SCANNED }]);
  await expect(page.getByTestId('upload-note')).toContainText(READER_WORDS.scanTooPoor, { timeout: 30_000 });
  await expect(page.getByTestId('source-row')).toHaveCount(0);
});

test('the real engine starts from the site\'s own files, under the policy, and reads the scanned fixture', async ({ page }) => {
  test.setTimeout(240_000);
  await signInAndCreateProcess(page);
  const fetched: string[] = [];
  page.on('request', r => { if (r.url().includes('/ocr/')) fetched.push(new URL(r.url()).pathname); });
  await page.getByLabel('Upload source files').setInputFiles(['domain/ingest/fixtures/scanned.pdf']);
  const note = page.getByTestId('upload-note');
  await expect(note).toHaveCount(1, { timeout: 180_000 });
  // The engine ran: whatever it made of the picture, it did not fail to start.
  await expect(note).not.toContainText(READER_WORDS.scanFailedWhole);
  // What it made of the fixture (a picture of a flowchart), for the report: CI's log carries it.
  console.log(`Real engine on scanned.pdf: ${await note.textContent()}; files fetched: ${fetched.join(', ')}`);
  expect(fetched.some(p => p.startsWith('/ocr/core/')), fetched.join(', ')).toBe(true);
  expect(fetched).toContain('/ocr/lang/eng.traineddata.gz');
  // Nothing left the site to be read: every request the page made for it was to the site itself.
  // (A breach of the policy, such as WebAssembly not allowed, fails the run in cspTeardown.ts.)
});

test('the real engine on a made-up scanned SOP page: the page is added, marked as read from a scan, and its words logged', async ({ page }) => {
  test.setTimeout(240_000);
  await signInAndCreateProcess(page);
  // Print drawn as a picture at about 150 dots an inch, turned half a degree and speckled (make_fixtures.py).
  await page.getByLabel('Upload source files').setInputFiles(['domain/ingest/fixtures/scanned-sop.pdf']);
  const note = page.getByTestId('upload-note');
  await expect(note).toHaveCount(1, { timeout: 180_000 });
  const said = await note.textContent();
  const read = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('avala.journey.memory.v1') ?? '{}') as { sources?: { segments: { text: string; locator: { heading?: string } }[]; warnings: string[] }[] };
    const src = s.sources?.at(-1);
    return src ? { passages: src.segments.map(x => `[${x.locator.heading ?? ''}] ${x.text}`), warnings: src.warnings } : null;
  });
  // For the report: what the engine made of the page, word for word, and how sure it was.
  console.log(`Real engine on scanned-sop.pdf: ${said}\n${JSON.stringify(read, null, 1)}`);
  await expect(note).toContainText('Added:');
  await expect(page.getByTestId('source-row')).toContainText(/Page 1 was read from a scan of the page on this device, nothing sent anywhere to read it \(\d+% of the words recognised surely\)/);
  expect(read?.passages.join(' ')).toMatch(/purchase order/i);
});
