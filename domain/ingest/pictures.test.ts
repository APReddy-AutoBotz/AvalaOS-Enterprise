// Pictures inside Word and PowerPoint files, read on the person's device (overnight plan 3 of 13 December 2026, task 1;
// kept open for the owner). The recognising is stood in for: each test says what a picture "says" and how sure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { READER_WORDS } from './parsers/words.ts';
import { locatorLabel, type ParseResult } from './segment.ts';
import { PICTURES, pixelSize } from './pictures.ts';
import { SCAN, type RecognizedPage, type ScanReader } from './scan.ts';
import { png, pptxWithPictures, wordWithPictures } from './fixtures/pictures/build.ts';

const SHOT = png(800, 400);
/** A stand-in reader: what each picture says, by its id (its place among the pictures read), and how sure. */
function standIn(says: Record<number, { text: string[]; sure?: number }>, opts: { fail?: boolean } = {}): ScanReader & { asked: number[][] } {
  const asked: number[][] = [];
  return {
    asked,
    async readPages() { return []; },
    async readPictures(pics) {
      asked.push(pics.map(p => p.id));
      if (opts.fail) throw new Error('made-up: the engine could not start');
      return pics.map((p): RecognizedPage => {
        const s = says[p.id] ?? { text: [] };
        return { page: p.id, paragraphs: s.text, words: s.text.join(' ').split(/\s+/).filter(Boolean).map(text => ({ text, confidence: s.sure ?? 93 })) };
      });
    },
  };
}
const read = (name: string, bytes: Uint8Array, scan?: ScanReader) => parseFile({ name, bytes, sourceId: 'doc-1' }, scan ? { scan } : {});
const ok = (r: ParseResult) => { assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.message); return r as Extract<ParseResult, { status: 'ok' }>; };
const shown = (r: ParseResult) => ok(r).segments.map(s => [locatorLabel(s.locator), s.text]);

test('a screenshot in a Word document is read in its place, each passage saying which picture and how sure', async () => {
  const file = wordWithPictures(['# 4 Posting', 'The clerk posts the made-up invoice, as the screen below shows.', { pic: 'image1.png', widthCm: 15, heightCm: 8 }, 'Then the clerk files it.'], { 'image1.png': SHOT });
  // Without a reader, as before: the picture is named, not read.
  assert.deepEqual(ok(await read('made-up.docx', file)).warnings, [READER_WORDS.pictures(1)]);
  const scan = standIn({ 1: { text: ['Post invoice: MIRO', 'Amount: 1,234.00'] } });
  const r = ok(await read('made-up.docx', file, scan));
  assert.deepEqual(shown(r), [
    ['section 4, line 1', '4 Posting'],
    ['section 4, line 2', 'The clerk posts the made-up invoice, as the screen below shows.'],
    ['section 4, picture 1, read from a picture (100% sure), line 3', 'Post invoice: MIRO'],
    ['section 4, picture 1, read from a picture (100% sure), line 3', 'Amount: 1,234.00'],
    ['section 4, line 4', 'Then the clerk files it.'],
  ]);
  assert.deepEqual(r.segments.map(s => s.id), ['doc-1:1', 'doc-1:2', 'doc-1:3', 'doc-1:4', 'doc-1:5']);
  assert.deepEqual(r.warnings, [READER_WORDS.picturesRead(1, 100)]);
});

test('a Word file of pictures only is read this way; read with too little sureness, it is refused as before', async () => {
  const file = wordWithPictures([{ pic: 'page1.png', widthCm: 21, heightCm: 29 }, { pic: 'page2.png', widthCm: 21, heightCm: 29 }], { 'page1.png': png(1200, 1700), 'page2.png': png(1200, 1700) });
  const before = await read('scan.docx', file);
  assert.deepEqual([before.status, before.status !== 'ok' && before.message], ['needs_ocr', READER_WORDS.onlyPictures]);
  const r = ok(await read('scan.docx', file, standIn({ 1: { text: ['Made-up page one.'] }, 2: { text: ['Made-up page two.'] } })));
  assert.equal(r.format, 'docx');
  assert.deepEqual(r.segments.map(s => s.text), ['Made-up page one.', 'Made-up page two.']);
  assert.deepEqual(r.segments.map(s => s.locator.cell), [READER_WORDS.pictureLabel(1, 100), READER_WORDS.pictureLabel(2, 100)]);
  const poor = await read('scan.docx', file, standIn({ 1: { text: ['Mde-up'], sure: SCAN.sureWord - 1 }, 2: { text: [] } }));
  assert.deepEqual([poor.status, poor.status !== 'ok' && poor.message], ['needs_ocr', READER_WORDS.onlyPictures]);
});

test('logos, icons and small decorations are left out by the stated rule, and never sent to be read', async () => {
  const logo = png(400, 200);
  const file = wordWithPictures([
    'Made-up procedure.',
    { pic: 'shot.png', widthCm: 12, heightCm: 6 },
    { pic: 'tiny-shown.png', widthCm: PICTURES.minWidthCm - 1, heightCm: 3 },
    { pic: 'few-dots.png', widthCm: 12, heightCm: 6 },
    { pic: 'logo.png', widthCm: 5, heightCm: 2.5 }, { pic: 'logo.png', widthCm: 5, heightCm: 2.5 }, { pic: 'logo.png', widthCm: 5, heightCm: 2.5 },
    { pic: 'drawn.emf', widthCm: 12, heightCm: 6 },
  ], { 'shot.png': SHOT, 'tiny-shown.png': SHOT, 'few-dots.png': png(PICTURES.minPixelWidth - 1, 400), 'logo.png': logo, 'drawn.emf': new Uint8Array([1, 0, 0, 0, 108, 0, 0, 0]) });
  const scan = standIn({ 1: { text: ['Made-up screen.'] } });
  const r = ok(await read('made-up.docx', file, scan));
  assert.deepEqual(scan.asked, [[1]], 'only the screenshot is sent to be read');
  assert.deepEqual(r.segments.map(s => s.text), ['Made-up procedure.', 'Made-up screen.']);
  assert.deepEqual(r.warnings, [READER_WORDS.picturesRead(1, 100), READER_WORDS.picturesLeftOut(5), READER_WORDS.picturesShapes(1)]);
});

test('a picture on a slide is read after the slide\'s words and before its notes; a logo on every slide is left out', async () => {
  const logo = png(600, 300);
  const file = pptxWithPictures([
    { title: 'Made-up posting', body: ['The clerk posts the invoice.'], notes: ['Made-up note.'], pictures: [{ pic: 'logo.png', widthCm: 5, heightCm: 2.5 }, { pic: 'screen.png', widthCm: 20, heightCm: 11 }] },
    { title: 'Made-up filing', pictures: [{ pic: 'logo.png', widthCm: 5, heightCm: 2.5 }] },
    { title: 'Made-up close', pictures: [{ pic: 'logo.png', widthCm: 5, heightCm: 2.5 }] },
  ], { 'logo.png': logo, 'screen.png': SHOT });
  const scan = standIn({ 1: { text: ['Post invoice: MIRO'], sure: 90 } });
  const r = ok(await read('made-up.pptx', file, scan));
  assert.equal(r.format, 'pptx');
  assert.deepEqual(shown(r), [
    ['Slide 1: Made-up posting', 'Made-up posting'],
    ['Slide 1: Made-up posting', 'The clerk posts the invoice.'],
    ['Slide 1: Made-up posting, picture 1, read from a picture (100% sure)', 'Post invoice: MIRO'],
    ['Slide 1: Made-up posting, speaker notes', 'Made-up note.'],
    ['Slide 2: Made-up filing', 'Made-up filing'],
    ['Slide 3: Made-up close', 'Made-up close'],
  ]);
  assert.deepEqual(r.warnings, [READER_WORDS.picturesRead(1, 100), READER_WORDS.picturesLeftOut(3)]);
});

test('pictures with no words, read poorly, or when the reader fails; past SCAN.maxPages', async () => {
  const file = wordWithPictures(['Made-up text.', { pic: 'a.png', widthCm: 12, heightCm: 6 }, { pic: 'b.png', widthCm: 12, heightCm: 6 }, { pic: 'c.png', widthCm: 12, heightCm: 6 }], { 'a.png': SHOT, 'b.png': png(801, 400), 'c.png': png(802, 400) });
  const r = ok(await read('made-up.docx', file, standIn({ 1: { text: ['Made-up words.'] }, 2: { text: ['Mde-up'], sure: 20 }, 3: { text: [] } })));
  assert.deepEqual(r.segments.map(s => s.text), ['Made-up text.', 'Made-up words.']);
  assert.deepEqual(r.warnings, [READER_WORDS.picturesRead(1, 100), READER_WORDS.picturesPoor(1), READER_WORDS.picturesWordless(1)]);
  const failed = ok(await read('made-up.docx', file, standIn({}, { fail: true })));
  assert.deepEqual(failed.segments.map(s => s.text), ['Made-up text.']);
  assert.deepEqual(failed.warnings, [READER_WORDS.pictures(3), READER_WORDS.picturesFailed]);
  const many = SCAN.maxPages + 2;
  const media = Object.fromEntries(Array.from({ length: many }, (_, i) => [`p${i}.png`, png(800 + i, 400)]));
  const big = wordWithPictures(Object.keys(media).map(pic => ({ pic, widthCm: 12, heightCm: 6 })), media);
  const scan = standIn(Object.fromEntries(Array.from({ length: many }, (_, i) => [i + 1, { text: [`Made-up ${i + 1}.`] }])));
  const cut = ok(await read('many.docx', big, scan));
  assert.equal(scan.asked[0]!.length, SCAN.maxPages);
  assert.ok(cut.warnings.includes(READER_WORDS.picturesCut(SCAN.maxPages, many)));
});

test('a picture\'s own size in dots, from PNG, GIF, BMP and JPEG headers', () => {
  assert.deepEqual(pixelSize(png(321, 123)), { width: 321, height: 123 });
  const gif = Uint8Array.of(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x2c, 0x01, 0x64, 0x00);
  assert.deepEqual(pixelSize(gif), { width: 300, height: 100 });
  const bmp = new Uint8Array(26); bmp.set([0x42, 0x4d]); bmp.set([0x90, 0x01, 0, 0], 18); bmp.set([0xc8, 0, 0, 0], 22);
  assert.deepEqual(pixelSize(bmp), { width: 400, height: 200 });
  // SOI, an APP0 of 16 bytes, then SOF0 with height 480 and width 640.
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0), 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03);
  assert.deepEqual(pixelSize(jpeg), { width: 640, height: 480 });
  assert.equal(pixelSize(Uint8Array.of(1, 2, 3)), null);
});
