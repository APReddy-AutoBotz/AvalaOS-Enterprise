// Pictures inside Word and PowerPoint files, read on the person's device (overnight plan 3 of 13 December 2026, second
// chat, task 1; kept open for the owner, on #517's scan reader and #491's PowerPoint reader). A screenshot or a scanned
// page pasted into a document is recognised as #517 recognises a scanned PDF page: nothing of it leaves the device to be
// read. Each passage it gives sits where the picture sits in the document and says which picture it came from and how
// sure the recognition was. Logos, icons and small decorations are left out by one stated rule (`PICTURES`), and so are
// pictures drawn as shapes (.emf, .wmf, .svg), which hold no dots to recognise. The recognising is passed in.
import type { IngestSegment, ParseResult } from './segment.ts';
import type { SourceLocator } from '../processModel/types.ts';
import { SegmentBuilder } from './segment.ts';
import { SCAN, type RecognizedPage } from './scan.ts';
import { READER_WORDS } from './parsers/words.ts';

/** A picture as the document places it: where it sits, how large it is shown, and its file in the package. */
export interface PictureRef {
  /** The picture's file in the package ("word/media/image1.png"). */
  part: string;
  /** Shown size in EMU (914,400 to the inch, 360,000 to the centimetre), when the document gives it. */
  cx?: number; cy?: number;
  /** How many passages of the document's own text come before it. */
  after: number;
  /** Where it is, for its passages' label: the place the text around it has (a slide, a section, a paragraph). */
  at: SourceLocator;
}
export interface Picture extends PictureRef { bytes: Uint8Array }

/** What reads pictures: the browser's (Tesseract on the picture), or a test's stand-in. `page` in each answer is the id. */
export interface PictureReader {
  readPictures(pictures: { id: number; bytes: Uint8Array; type: string }[]): Promise<RecognizedPage[]>;
}

/**
 * The rule for what is a picture to read and what a decoration: a picture is read when it is shown at least 4 by 2 cm,
 * has at least 300 by 100 dots of its own, is a kind made of dots (PNG, JPEG, GIF, BMP, WebP), and is not shown 3 or
 * more times in the file (a logo on every slide, an icon beside every step). Anything else is left out and counted.
 */
export const PICTURES = { minWidthCm: 4, minHeightCm: 2, minPixelWidth: 300, minPixelHeight: 100, repeatedAt: 3 } as const;
const EMU_PER_CM = 360_000;

const DOTS: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };
const SHAPES = new Set(['emf', 'wmf', 'svg', 'emz', 'wmz']);
const extOf = (part: string) => /\.([a-z0-9]+)$/i.exec(part)?.[1]?.toLowerCase() ?? '';

/** A picture's own size in dots, read from the first bytes of PNG, JPEG, GIF, BMP or WebP; null when they say none. */
export function pixelSize(b: Uint8Array): { width: number; height: number } | null {
  const u16be = (o: number) => (b[o]! << 8) | b[o + 1]!;
  const u32be = (o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
  const u16le = (o: number) => b[o]! | (b[o + 1]! << 8);
  const i32le = (o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32be(16), height: u32be(20) };
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: u16le(6), height: u16le(8) };
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) return { width: Math.abs(i32le(18)), height: Math.abs(i32le(22)) };
  if (b.length >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
    if (kind === 'VP8X') return { width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)) };
    if (kind === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (kind === 'VP8L') { const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    // A JPEG: walk its markers to the first frame header, which holds the size (SOF0 to SOF15, not DHT, JPG or DAC).
    for (let o = 2; o + 9 < b.length;) {
      if (b[o] !== 0xff) { o++; continue; }
      const m = b[o + 1]!;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { o += m === 0xff ? 1 : 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: u16be(o + 7), height: u16be(o + 5) };
      o += 2 + u16be(o + 2);
    }
  }
  return null;
}

/** Which pictures are read, and how many were left out, by `PICTURES`'s rule. */
export function pick(pictures: readonly Picture[]): { read: Picture[]; small: number; repeated: number; shapes: number } {
  const uses = new Map<string, number>();
  for (const p of pictures) uses.set(p.part, (uses.get(p.part) ?? 0) + 1);
  let small = 0, repeated = 0, shapes = 0;
  const read: Picture[] = [];
  for (const p of pictures) {
    const ext = extOf(p.part);
    if (SHAPES.has(ext) || !DOTS[ext]) { shapes++; continue; }
    if ((uses.get(p.part) ?? 0) >= PICTURES.repeatedAt) { repeated++; continue; }
    const shownSmall = p.cx !== undefined && p.cy !== undefined && (p.cx < PICTURES.minWidthCm * EMU_PER_CM || p.cy < PICTURES.minHeightCm * EMU_PER_CM);
    const dots = pixelSize(p.bytes);
    const fewDots = !dots || dots.width < PICTURES.minPixelWidth || dots.height < PICTURES.minPixelHeight;
    if (shownSmall || fewDots) { small++; continue; }
    read.push(p);
  }
  return { read, small, repeated, shapes };
}

/** A reading of a Word or PowerPoint file waiting for its pictures (set by `parseFile`'s readers, read by `parseFile`). */
export interface PendingPictures { pictures: Picture[]; format: 'docx' | 'pptx' }
export const PENDING_PICTURES = new WeakMap<ParseResult, PendingPictures>();

const sureShare = (p: RecognizedPage) => (p.words.length ? p.words.filter(w => w.confidence >= SCAN.sureWord).length / p.words.length : 0);
const percent = (p: RecognizedPage) => Math.round(sureShare(p) * 100);

/**
 * The reading with its pictures read and each passage put where its picture sits; or the reading as it was, with a
 * line. A Word file of pictures only is read this way too; if none of them gives words surely, it is refused as before.
 */
export async function readPictures(r: ParseResult, pending: PendingPictures, sourceId: string, reader: PictureReader): Promise<ParseResult> {
  const { read: chosen, small, repeated, shapes } = pick(pending.pictures);
  const read = chosen.slice(0, SCAN.maxPages);
  const base = r.status === 'ok' ? r.segments : [];
  const baseWarnings = r.status === 'ok' ? r.warnings.filter(w => !/ in the document (was|were) not read: what /.test(w)) : [];
  const leftOut = [
    ...(small + repeated ? [READER_WORDS.picturesLeftOut(small + repeated)] : []),
    ...(shapes ? [READER_WORDS.picturesShapes(shapes)] : []),
  ];
  // A reading that failed or found nothing keeps the reading as it was: with a line when it had text, else its refusal.
  const keepAsWas = (extra: string): ParseResult => (r.status === 'ok' ? { ...r, warnings: [...r.warnings, extra] } : r);
  if (!read.length) return r.status === 'ok' ? { ...r, warnings: [...baseWarnings, ...leftOut] } : r;

  let answers: RecognizedPage[];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SCAN.secondsPerPage * 1000 * read.length); });
    const got = await Promise.race([reader.readPictures(read.map((p, i) => ({ id: i + 1, bytes: p.bytes, type: DOTS[extOf(p.part)]! }))), late]);
    if (!got) return keepAsWas(READER_WORDS.picturesFailed);
    answers = got;
  } catch {
    return keepAsWas(READER_WORDS.picturesFailed);
  } finally {
    clearTimeout(timer);
  }

  // Each picture's passages, numbered by the picture's place among those read, labelled with how sure it was read.
  const byPlace = new Map<number, IngestSegment[]>();
  const kept: RecognizedPage[] = [];
  let poor = 0, wordless = 0;
  for (const [i, p] of read.entries()) {
    const a = answers.find(x => x.page === i + 1);
    const text = (a?.paragraphs ?? []).filter(x => x.trim());
    if (!a || !a.words.length || !text.length) { wordless++; continue; }
    if (sureShare(a) < SCAN.sureShare) { poor++; continue; }
    kept.push(a);
    const b = new SegmentBuilder(sourceId);
    for (const para of text) b.add(/^(\d+[.)]|[-•*])\s/.test(para.trim()) ? 'list_item' : 'paragraph', para, { ...p.at, cell: READER_WORDS.pictureLabel(i + 1, percent(a)) });
    byPlace.set(p.after, [...(byPlace.get(p.after) ?? []), ...b.segments]);
  }
  // In the document's order: before each passage of its own text, the pictures that come before it.
  const merged: IngestSegment[] = [];
  for (let k = 0; k <= base.length; k++) {
    merged.push(...(byPlace.get(k) ?? []));
    if (k < base.length) merged.push(base[k]!);
  }
  const segments = merged.map((s, i) => ({ ...s, id: `${sourceId}:${i + 1}` }));
  const words = kept.flatMap(p => p.words);
  const sure = words.length ? Math.round((words.filter(w => w.confidence >= SCAN.sureWord).length / words.length) * 100) : 0;
  const warnings = [
    ...baseWarnings,
    ...(kept.length ? [READER_WORDS.picturesRead(kept.length, sure)] : []),
    ...(poor ? [READER_WORDS.picturesPoor(poor)] : []),
    ...(wordless ? [READER_WORDS.picturesWordless(wordless)] : []),
    ...(chosen.length > read.length ? [READER_WORDS.picturesCut(read.length, chosen.length)] : []),
    ...leftOut,
  ];
  if (!segments.length) return r;
  return { status: 'ok', format: pending.format, segments, warnings };
}
