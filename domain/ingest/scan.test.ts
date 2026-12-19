// Scanned pages read on the person's device (plan-scanned-pages-13-dec.md, choice B; kept open for the owner). The
// recogniser is stood in for: each test says what it "recognises" on each page, and checks what is kept, named and said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { READER_WORDS } from './parsers/words.ts';
import { locatorLabel, type ParseResult } from './segment.ts';
import { FROM_A_SCAN, SCAN, type RecognizedPage, type ScanReader } from './scan.ts';
import { pdf } from './fixtures/awkward/build.ts';

const pdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<any>;
const words = (text: string, confidence: number) => text.split(/\s+/).filter(Boolean).map(w => ({ text: w, confidence }));
const page = (n: number, paragraphs: string[], confidence = 92): RecognizedPage => ({ page: n, paragraphs, words: words(paragraphs.join(' '), confidence) });

/** A stand-in that "recognises" what it is given, page by page, and records which pages it was asked for. */
function standIn(pages: Record<number, RecognizedPage>, opts: { fail?: boolean; never?: boolean } = {}): ScanReader & { asked: number[][] } {
  const asked: number[][] = [];
  return {
    asked,
    async readPages(_bytes, wanted) {
      asked.push(wanted);
      if (opts.fail) throw new Error('made-up: the engine could not start');
      if (opts.never) return new Promise(() => {});
      return wanted.filter(n => pages[n]).map(n => pages[n]!);
    },
  };
}
const read = (bytes: Uint8Array, scan?: ScanReader) => parseFile({ name: 'made-up.pdf', bytes, sourceId: 'doc-1' }, { pdfjs, ...(scan ? { scan } : {}) });
const ok = (r: ParseResult) => { assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.message); return r as Extract<ParseResult, { status: 'ok' }>; };

const MIXED = pdf({ pages: [
  { lines: [{ x: 72, y: 780, text: 'Page one of a made-up procedure, with text that can be selected.' }] },
  { scan: true },
  { lines: [{ x: 72, y: 780, text: 'Page three of a made-up procedure, with text that can be selected.' }] },
] });

test('a scanned page among pages of text is read from its scan, in its place, marked, and said with how sure', async () => {
  const scan = standIn({ 2: page(2, ['4.2 Made-up check of the goods receipt', 'The clerk compares the made-up receipt with the order.']) });
  const r = ok(await read(MIXED, scan));
  assert.deepEqual(scan.asked, [[2]], 'only the page with no text is recognised');
  assert.deepEqual(r.segments.map(s => [s.id, locatorLabel(s.locator), s.text]), [
    ['doc-1:1', 'p. 1, line 1', 'Page one of a made-up procedure, with text that can be selected.'],
    ['doc-1:2', 'p. 2, read from a scan', '4.2 Made-up check of the goods receipt'],
    ['doc-1:3', 'p. 2, read from a scan', 'The clerk compares the made-up receipt with the order.'],
    ['doc-1:4', 'p. 3, line 1', 'Page three of a made-up procedure, with text that can be selected.'],
  ]);
  assert.ok(r.segments.slice(1, 3).every(s => s.locator.heading === FROM_A_SCAN));
  assert.deepEqual(r.warnings, [READER_WORDS.readFromScan([2], 100)]);
  assert.match(r.warnings[0]!, /^Page 2 was read from a scan of the page on this device, nothing sent anywhere to read it \(100% of the words recognised surely\)\. Check what it says against the paper/);
});

test('a scanned PDF as a whole is read from its scans, every page in order; without a reader it is refused as before', async () => {
  const file = pdf({ pages: [{ scan: true }, { scan: true }, { scan: true }] });
  assert.equal((await read(file)).status, 'needs_ocr');
  const scan = standIn({ 1: page(1, ['Made-up first page.']), 2: page(2, ['Made-up second page.']), 3: page(3, ['Made-up third page.']) });
  const r = ok(await read(file, scan));
  assert.equal(r.format, 'pdf');
  assert.deepEqual(scan.asked, [[1, 2, 3]]);
  assert.deepEqual(r.segments.map(s => [s.locator.page, s.text]), [[1, 'Made-up first page.'], [2, 'Made-up second page.'], [3, 'Made-up third page.']]);
  assert.deepEqual(r.warnings, [READER_WORDS.readFromScan([1, 2, 3], 100)]);
});

test('a page recognised with too little sureness is named, not guessed; a file of only such pages is refused', async () => {
  const half = SCAN.sureWord - 1;
  const scan = standIn({ 2: page(2, ['Mde-up smudged wrds'], half) });
  const r = ok(await read(MIXED, scan));
  assert.deepEqual(r.segments.map(s => s.locator.page), [1, 3]);
  assert.deepEqual(r.warnings, [READER_WORDS.scanPoor([2])]);
  // Exactly half the words sure is enough; fewer is not.
  const mixedWords: RecognizedPage = { page: 2, paragraphs: ['Made-up half sure'], words: [{ text: 'Made-up', confidence: 95 }, { text: 'half', confidence: 10 }] };
  assert.deepEqual(ok(await read(MIXED, standIn({ 2: mixedWords }))).segments.map(s => s.locator.page), [1, 2, 3]);
  const all = await read(pdf({ pages: [{ scan: true }] }), standIn({ 1: page(1, ['Mde-up'], half) }));
  assert.deepEqual([all.status, all.status !== 'ok' && all.message], ['needs_ocr', READER_WORDS.scanTooPoor]);
});

test('a reader that fails or never ends: the text pages are kept and the page is said not read; a whole scan is refused in plain words', async () => {
  const failed = ok(await read(MIXED, standIn({}, { fail: true })));
  assert.deepEqual(failed.segments.map(s => s.locator.page), [1, 3]);
  assert.deepEqual(failed.warnings, [READER_WORDS.pageWithoutText([2]), READER_WORDS.scanFailed]);
  const whole = await read(pdf({ pages: [{ scan: true }] }), standIn({}, { fail: true }));
  assert.deepEqual([whole.status, whole.status !== 'ok' && whole.message], ['needs_ocr', READER_WORDS.scanFailedWhole]);
  // Never ending: stopped after SCAN.secondsPerPage a page (the clock is shortened for the test).
  const t = Date.now();
  const original = SCAN.secondsPerPage;
  (SCAN as { secondsPerPage: number }).secondsPerPage = 0.2;
  try {
    const never = ok(await read(MIXED, standIn({}, { never: true })));
    assert.deepEqual(never.warnings, [READER_WORDS.pageWithoutText([2]), READER_WORDS.scanFailed]);
  } finally { (SCAN as { secondsPerPage: number }).secondsPerPage = original; }
  assert.ok(Date.now() - t < 5000);
});

test('past SCAN.maxPages scanned pages, the first are read and the rest named', async () => {
  const n = SCAN.maxPages + 3;
  const file = pdf({ pages: Array.from({ length: n }, () => ({ scan: true })) });
  const scan = standIn(Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, page(i + 1, [`Made-up page ${i + 1}.`])])));
  const r = ok(await read(file, scan));
  assert.equal(scan.asked[0]!.length, SCAN.maxPages);
  assert.equal(r.segments.length, SCAN.maxPages);
  assert.ok(r.warnings.includes(READER_WORDS.scanCut(SCAN.maxPages, n)));
});
