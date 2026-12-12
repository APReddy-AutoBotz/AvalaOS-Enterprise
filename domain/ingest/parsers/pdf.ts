// PDF with a text layer, through pdf.js. The caller passes the pdf.js module so the same code runs
// in the browser (with its worker) and in Node tests (the legacy build).
// Text is grouped into lines by baseline, and lines into paragraphs by spacing. A document with
// little or no text is reported as needing OCR rather than returning nothing.
// Awkward files (round 2 of 11 to 12 December 2026): a page set in two columns is read down the left column, then
// down the right (`columnsOf`); a page with no text among pages with text is named; a form's filled-in fields are
// read as "name: value" from its widgets, and its empty ones counted; a file locked with a password says so.
import { leadingSection, SegmentBuilder, type IngestSegment } from '../segment.ts';
import type { SourceLocator } from '../../processModel/types.ts';
import { READER_WORDS } from './words.ts';

/** The part of pdf.js this parser uses. */
export interface PdfJs {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; disableFontFace?: boolean; useSystemFonts?: boolean; verbosity?: number }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; getAnnotations?(): Promise<unknown[]>; cleanup?(): void }>;
    }>;
    destroy(): Promise<void>;
  };
}

interface TextItem { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean }
interface Widget { subtype?: string; fieldType?: string; fieldName?: string; alternativeText?: string; fieldValue?: unknown; checkBox?: boolean; radioButton?: boolean }

/** A piece of text on the page: where it starts and ends across, its baseline, its height. */
export interface Placed { x: number; end: number; y: number; h: number; str: string }

/** Fewer lines than this on either side, and a page is not read as two columns. */
const MIN_COLUMN_LINES = 3;

/**
 * A page set in two columns: the gap down the page that no narrow piece of text crosses, with lines on both sides
 * over the same stretch of the page, and lines in each column that run on into the next (as text set in columns
 * does, and a table's cells do not). Pieces wider than half the text across (a title over both columns) may cross
 * the gap only above or below the columns. Undefined when the page is not read as two columns.
 */
export function columnsOf(items: Placed[]): { left: Placed[]; right: Placed[]; above: Placed[]; below: Placed[] } | undefined {
  if (items.length < MIN_COLUMN_LINES * 2) return undefined;
  const minX = Math.min(...items.map(i => i.x));
  const maxX = Math.max(...items.map(i => i.end));
  const span = maxX - minX;
  if (span <= 0) return undefined;
  const narrow = items.filter(i => i.end - i.x < span * 0.5);
  // The widest stretch across the middle of the page that no narrow piece covers.
  const covered = narrow.map(i => [i.x, i.end] as const).sort((a, b) => a[0] - b[0]);
  let best: { from: number; to: number } | undefined;
  let reach = -Infinity;
  for (const [x, end] of covered) {
    if (reach > -Infinity && x > reach) {
      const from = reach, to = x;
      const mid = (from + to) / 2;
      if (mid > minX + span * 0.25 && mid < maxX - span * 0.25 && to - from >= 12 && (!best || to - from > best.to - best.from)) best = { from, to };
    }
    reach = Math.max(reach, end);
  }
  if (!best) return undefined;
  const left = narrow.filter(i => i.end <= best!.from + 0.5);
  const right = narrow.filter(i => i.x >= best!.to - 0.5);
  const wide = items.filter(i => !narrow.includes(i));
  const baselines = (xs: Placed[]) => new Set(xs.map(i => Math.round(i.y))).size;
  if (baselines(left) < MIN_COLUMN_LINES || baselines(right) < MIN_COLUMN_LINES) return undefined;
  const top = Math.max(...[...left, ...right].map(i => i.y));
  const bottom = Math.min(...[...left, ...right].map(i => i.y));
  // Side by side: each column reaches into the other's stretch of the page.
  const lTop = Math.max(...left.map(i => i.y)), lBottom = Math.min(...left.map(i => i.y));
  const rTop = Math.max(...right.map(i => i.y)), rBottom = Math.min(...right.map(i => i.y));
  const overlap = Math.min(lTop, rTop) - Math.max(lBottom, rBottom);
  if (overlap < Math.min(lTop - lBottom, rTop - rBottom) * 0.5) return undefined;
  if (wide.some(i => i.y <= top && i.y >= bottom)) return undefined;
  // Text that runs on: a line ending without a full stop or colon, followed in its column by a line in lower case.
  const runsOn = (xs: Placed[]) => {
    const lines = [...new Set(xs.map(i => Math.round(i.y)))].sort((a, b) => b - a)
      .map(y => xs.filter(i => Math.round(i.y) === y).sort((a, b) => a.x - b.x).map(i => i.str).join(' ').trim());
    let count = 0;
    for (let k = 0; k + 1 < lines.length; k++) if (!/[.:;!?]$/.test(lines[k]) && /^[a-z(]/.test(lines[k + 1])) count++;
    return count / Math.max(1, lines.length - 1);
  };
  if (runsOn(left) < 0.25 || runsOn(right) < 0.25) return undefined;
  return { left, right, above: wide.filter(i => i.y > top), below: wide.filter(i => i.y < bottom) };
}

/** A form field read from its widget: "name: value", or null when it is empty, unticked or not a field. */
export function fieldLine(w: Widget): { name: string; text: string | null } | null {
  if (w.subtype !== 'Widget' || !w.fieldType || w.fieldType === 'Sig') return null;
  const name = (w.alternativeText || w.fieldName || '').trim();
  if (!name) return null;
  const v = w.fieldValue;
  let value = '';
  if (w.fieldType === 'Btn') {
    if (w.checkBox) value = typeof v === 'string' && v !== 'Off' && v !== '' ? 'ticked' : '';
    else if (w.radioButton) value = typeof v === 'string' && v !== 'Off' ? v : '';
    else return null; // a push button holds no answer
  } else if (Array.isArray(v)) value = v.map(String).join(', ');
  else if (typeof v === 'string') value = v;
  value = value.replace(/\s+/g, ' ').trim();
  return { name, text: value ? `${name}: ${value}` : null };
}

/** Fewer characters than this per page on average means the pages are images. */
export const MIN_CHARS_PER_PAGE = 40;

export async function parsePdf(bytes: Uint8Array, sourceId: string, pdfjs: PdfJs): Promise<{ segments: IngestSegment[]; needsOcr: boolean; pages: number; warnings: string[]; /** Pages with no text and no field: a scan, or blank. */ noText: number[] }> {
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const b = new SegmentBuilder(sourceId);
  let chars = 0;
  let section: string | undefined;
  const noText: number[] = [];
  const inColumns: number[] = [];
  let filled = 0;
  let empty = 0;
  try {
    for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
      const page = await doc.getPage(pageNo);
      const content = await page.getTextContent();
      const items = (content.items as TextItem[]).filter(i => typeof i.str === 'string' && Array.isArray(i.transform));
      const placed: Placed[] = items.filter(it => it.str.trim()).map(it => {
        const x = it.transform[4];
        return { x, end: x + (it.width || 0), y: it.transform[5], h: Math.abs(it.height || it.transform[3] || 10), str: it.str };
      });

      // Lines: items whose baselines are within half a glyph height belong together. A page in two columns is
      // read in parts (above, left, right, below), each starting a new paragraph.
      const columns = columnsOf(placed);
      if (columns) inColumns.push(pageNo);
      const parts = columns ? [columns.above, columns.left, columns.right, columns.below] : [placed];
      const lines: { y: number; h: number; first: boolean; parts: { x: number; end: number; str: string }[] }[] = [];
      for (const part of parts) {
        const own: typeof lines = [];
        for (const it of part) {
          let line = own.find(l => Math.abs(l.y - it.y) < Math.max(l.h, it.h) * 0.5);
          if (!line) { line = { y: it.y, h: it.h, first: false, parts: [] }; own.push(line); }
          line.parts.push({ x: it.x, end: it.end, str: it.str });
          line.h = Math.max(line.h, it.h);
        }
        own.sort((a, b2) => b2.y - a.y);
        if (own.length) own[0].first = true;
        lines.push(...own);
      }
      const texts = lines.map(l => {
        l.parts.sort((a, b2) => a.x - b2.x);
        let s = '';
        let prevEnd = -Infinity;
        for (const p of l.parts) {
          const gap = p.x - prevEnd;
          if (s && gap > l.h * 0.15 && !s.endsWith(' ') && !p.str.startsWith(' ')) s += ' ';
          s += p.str;
          prevEnd = p.end;
        }
        return s.replace(/\s+/g, ' ').trim();
      });
      const pageChars = texts.join('').length;
      chars += pageChars;

      // Paragraphs: a larger gap, a numbered or bulleted line, or a short line ending a sentence starts a new one.
      let para: { text: string; start: number; end: number } | null = null;
      const flush = () => {
        if (!para) return;
        const s = leadingSection(para.text);
        if (s) section = s;
        const l: SourceLocator = { page: pageNo, lineStart: para.start, lineEnd: para.end };
        if (section) l.section = section;
        b.add(/^(\d+[.)]|[-•*])\s/.test(para.text) ? 'list_item' : 'paragraph', para.text, l);
        para = null;
      };
      texts.forEach((t, i) => {
        const n = i + 1;
        const gap = i > 0 ? lines[i - 1].y - lines[i].y : 0;
        const startsNew = i === 0 || lines[i].first || gap > lines[i].h * 1.8 || /^(\d+(\.\d+)*[.)]?|[-•*])\s/.test(t);
        if (startsNew) flush();
        if (!para) para = { text: t, start: n, end: n };
        else { para.text = para.text.endsWith('-') ? para.text.slice(0, -1) + t : `${para.text} ${t}`; para.end = n; }
      });
      flush();

      // A form's fields: what is filled in, read once per field.
      const seen = new Set<string>();
      let fields = 0;
      for (const w of ((await page.getAnnotations?.()) ?? []) as Widget[]) {
        const f = fieldLine(w);
        const key = w.fieldName ?? f?.name ?? '';
        if (!f || seen.has(key)) continue;
        seen.add(key);
        fields++;
        if (f.text === null) { empty++; continue; }
        filled++;
        b.add('paragraph', f.text, { page: pageNo, cell: `field ${w.fieldName ?? f.name}` });
      }
      if (pageChars === 0 && fields === 0) noText.push(pageNo);
      page.cleanup?.();
    }
    const pages = doc.numPages;
    const warnings: string[] = [];
    if (inColumns.length) warnings.push(READER_WORDS.twoColumns(inColumns));
    if (noText.length && noText.length < pages) warnings.push(READER_WORDS.pageWithoutText(noText));
    if (filled || empty) warnings.push(READER_WORDS.formFields(filled, empty));
    return { segments: b.segments, needsOcr: pages > 0 && chars / pages < MIN_CHARS_PER_PAGE && filled === 0, pages, warnings, noText };
  } finally {
    await task.destroy();
  }
}
