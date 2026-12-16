// Scanned pages read on the person's own device (plan `claude/plan-scanned-pages-13-dec.md`, choice B, built as the plan
// advises and kept open for the owner, overnight plan 2 of 13 December 2026). A PDF page with no text to select is
// drawn as a picture and its words recognised in the browser (Tesseract, in journey/process/scanReader.ts); nothing of
// it leaves the device to be recognised. This file holds the rules: which pages are read, which are kept, how sure the
// recognition must be, and what the person is told. The recognising itself is passed in, so tests stand in for it.
import { SegmentBuilder, type IngestSegment, type ParseResult } from './segment.ts';
import { READER_WORDS } from './parsers/words.ts';

/** One word as recognised, with how sure the recogniser is of it (0 to 100, as Tesseract gives it). */
export interface RecognizedWord { text: string; confidence: number }
/** One scanned page as recognised: its paragraphs in reading order, and its words with their confidence. */
export interface RecognizedPage { page: number; paragraphs: string[]; words: RecognizedWord[] }

/** What reads scanned pages: the browser's (pdf.js draws the page, Tesseract recognises it), or a test's stand-in. */
export interface ScanReader {
  readPages(bytes: Uint8Array, pages: number[]): Promise<RecognizedPage[]>;
  /** Pictures inside Word and PowerPoint files (domain/ingest/pictures.ts); `page` in each answer is the picture's id. */
  readPictures?(pictures: { id: number; bytes: Uint8Array; type: string }[]): Promise<RecognizedPage[]>;
}

export const SCAN = {
  /** A word recognised with at least this confidence counts as sure. */
  sureWord: 60,
  /** A page is kept only when at least this share of its words is sure: else it is named, not guessed. */
  sureShare: 0.5,
  /** The most scanned pages read from one file; the rest are named. A page takes a few seconds on the device. */
  maxPages: 50,
  /** The longest the recognising may take, per page read. */
  secondsPerPage: 30,
} as const;

/** The words a passage read from a scan carries in its label (`locator.heading`): "p. 3, read from a scan". */
export const FROM_A_SCAN = 'read from a scan';

/** What a reading left for the scan: the pages to recognise, and whether they replace everything the text layer gave. */
export interface PendingScan { pages: number[]; replaceAll: boolean }

/** A reading of a PDF waiting for its scanned pages (set by the PDF reader, read by `parseFile`). */
export const PENDING_SCAN = new WeakMap<ParseResult, PendingScan>();

const sureShare = (p: RecognizedPage) => (p.words.length ? p.words.filter(w => w.confidence >= SCAN.sureWord).length / p.words.length : 0);

/** The reading with its scanned pages read, kept or named, in page order; or the reading as it was with a line. */
export async function readScanned(r: ParseResult, pending: PendingScan, bytes: Uint8Array, sourceId: string, reader: ScanReader): Promise<ParseResult> {
  const pages = pending.pages.slice(0, SCAN.maxPages);
  const failed = (): ParseResult => (r.status === 'ok'
    ? { ...r, warnings: [...r.warnings, READER_WORDS.scanFailed] }
    : { status: 'needs_ocr', format: 'pdf', message: READER_WORDS.scanFailedWhole });
  let read: RecognizedPage[];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SCAN.secondsPerPage * 1000 * pages.length); });
    const got = await Promise.race([reader.readPages(bytes, pages), late]);
    if (!got) return failed();
    read = got;
  } catch {
    return failed();
  } finally {
    clearTimeout(timer);
  }
  const kept = read.filter(p => pages.includes(p.page) && sureShare(p) >= SCAN.sureShare && p.paragraphs.some(x => x.trim()));
  const poor = pages.filter(n => !kept.some(p => p.page === n));
  const b = new SegmentBuilder(sourceId);
  for (const p of [...kept].sort((x, y) => x.page - y.page)) {
    for (const para of p.paragraphs) {
      // No section number in the label: "p. 2, read from a scan" says where it is and that it is recognised text.
      b.add(/^(\d+[.)]|[-•*])\s/.test(para.trim()) ? 'list_item' : 'paragraph', para, { page: p.page, heading: FROM_A_SCAN });
    }
  }
  const base = r.status === 'ok' && !pending.replaceAll ? r.segments : [];
  // Every passage in page order, the text layer's first within a page, then numbered again.
  const merged = [...base, ...b.segments].map((s, i) => ({ s, i })).sort((x, y) => (x.s.locator.page ?? 0) - (y.s.locator.page ?? 0) || x.i - y.i)
    .map(({ s }, i): IngestSegment => ({ ...s, id: `${sourceId}:${i + 1}` }));
  const words = kept.flatMap(p => p.words);
  const sure = words.length ? Math.round((words.filter(w => w.confidence >= SCAN.sureWord).length / words.length) * 100) : 0;
  const warnings = [
    // The line naming pages with no text is replaced by what became of them.
    ...(r.status === 'ok' ? r.warnings.filter(w => w !== READER_WORDS.pageWithoutText(pending.pages)) : []),
    ...(kept.length ? [READER_WORDS.readFromScan(kept.map(p => p.page).sort((x, y) => x - y), sure)] : []),
    ...(poor.length ? [READER_WORDS.scanPoor(poor)] : []),
    ...(pending.pages.length > pages.length ? [READER_WORDS.scanCut(pages.length, pending.pages.length)] : []),
  ];
  if (!merged.length) return { status: 'needs_ocr', format: 'pdf', message: READER_WORDS.scanTooPoor };
  return { status: 'ok', format: 'pdf', segments: merged, warnings };
}
