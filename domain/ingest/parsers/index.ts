// One entry point: bytes and a file name in, ordered segments or a clear state out.
import type { ParseResult, SourceFormat } from '../segment.ts';
import { looksLikeTranscript, parsePlainText, parseSrt, parseTranscriptText, parseVtt, transcriptWarnings, type CueNotes } from './text.ts';
import { readDocx } from './docx.ts';
import { parsePptx } from './pptx.ts';
import { parseEml } from './eml.ts';
import { parseXlsx } from './xlsx.ts';
import { parsePdf, type PdfJs } from './pdf.ts';
import { ZipError } from '../zip.ts';
import { kindOf, LIMIT_WORDS, limitLine, protectedOffice, READ_LIMITS, ReadLimitError, storedSize } from '../limits.ts';
import { checkXml } from '../xmlShape.ts';
import { READER_WORDS } from './words.ts';
import { PENDING_SCAN, readScanned, type ScanReader } from '../scan.ts';
import { PENDING_PICTURES, readPictures } from '../pictures.ts';
import { parseDrawio } from '../../flowchart/drawio.ts';
import { parseBpmn } from '../../flowchart/bpmn.ts';
import { parseVsdx, VISIO_WORDS } from '../../flowchart/visio.ts';
import { graphToSegments, type FlowGraph } from '../../flowchart/graph.ts';

export const MAX_FILE_BYTES = READ_LIMITS.fileBytes;

export interface ParseOptions {
  /** pdf.js, needed only for PDF files. */
  pdfjs?: PdfJs | (() => Promise<PdfJs>);
  /** What reads a PDF's scanned pages on this device (journey/process/scanReader.ts, or a test's stand-in). Without it a
   *  scanned PDF is refused and a page with no text is named, as before. */
  scan?: ScanReader;
}

const ext = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);

function textFormat(name: string, text: string): SourceFormat {
  const e = ext(name);
  if (e === 'vtt' || /^﻿?WEBVTT/.test(text)) return 'vtt';
  if (e === 'srt' || /^﻿?\d+\r?\n\d{2}:\d{2}:\d{2},\d{3} -->/.test(text)) return 'srt';
  if (e === 'md' || e === 'markdown') return 'md';
  return looksLikeTranscript(text) ? 'transcript_txt' : 'txt';
}

export async function parseFile(file: { name: string; bytes: Uint8Array; sourceId: string }, opts: ParseOptions = {}): Promise<ParseResult> {
  let r = await withinTime(readFile(file, opts), READ_LIMITS.readSeconds * 1000);
  // Scanned pages are read after the reading, with their own time (a few seconds a page): `domain/ingest/scan.ts`.
  const pending = PENDING_SCAN.get(r);
  if (pending && opts.scan) r = await readScanned(r, pending, file.bytes, file.sourceId, opts.scan);
  // Pictures inside a Word or PowerPoint file, read on this device too: domain/ingest/pictures.ts.
  const pictures = PENDING_PICTURES.get(r);
  if (pictures && opts.scan?.readPictures) { const scan = opts.scan; r = await readPictures(r, pictures, file.sourceId, { readPictures: x => scan.readPictures!(x) }); }
  if (r.status !== 'ok') return r;
  // A reading the database would refuse is refused here, in plain words (`READ_LIMITS.storedPassages`, `storedBytes`).
  if (r.segments.length > READ_LIMITS.storedPassages) return { status: 'unsupported', format: r.format, message: LIMIT_WORDS.tooManyPassages(r.segments.length) };
  if (storedSize(r.segments, READ_LIMITS.storedBytes) > READ_LIMITS.storedBytes) return { status: 'unsupported', format: r.format, message: LIMIT_WORDS.tooMuchText };
  return r;
}

/** The reading, or a plain line once `ms` have passed without it ending (`READ_LIMITS.readSeconds`). */
export async function withinTime(reading: Promise<ParseResult>, ms: number): Promise<ParseResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ParseResult>(resolve => { timer = setTimeout(() => resolve({ status: 'error', format: 'unknown', message: LIMIT_WORDS.tookTooLong }), ms); });
  try { return await Promise.race([reading, late]); } finally { clearTimeout(timer); }
}

async function readFile(file: { name: string; bytes: Uint8Array; sourceId: string }, opts: ParseOptions): Promise<ParseResult> {
  const { name, bytes, sourceId } = file;
  if (bytes.length === 0) return { status: 'empty', format: 'unknown', message: 'The file is empty.' };
  if (bytes.length > MAX_FILE_BYTES) return { status: 'unsupported', format: 'unknown', message: LIMIT_WORDS.tooLarge };
  const e = ext(name);

  try {
    if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46]) || e === 'pdf') {
      if (!opts.pdfjs) return { status: 'error', format: 'pdf', message: 'PDF reading is not available here.' };
      const pdfjs = typeof opts.pdfjs === 'function' ? await opts.pdfjs() : opts.pdfjs;
      const r = await parsePdf(bytes, sourceId, pdfjs);
      if (r.needsOcr) {
        const out: ParseResult = { status: 'needs_ocr', format: 'pdf', message: 'This PDF has little or no selectable text (it looks scanned). Run OCR on it, or upload the original document.' };
        PENDING_SCAN.set(out, { pages: Array.from({ length: r.pages }, (_, k) => k + 1), replaceAll: true });
        return out;
      }
      if (!r.segments.length) return { status: 'empty', format: 'pdf', message: 'No text was found.' };
      const out: ParseResult = { status: 'ok', format: 'pdf', segments: r.segments, warnings: r.warnings };
      if (r.noText.length) PENDING_SCAN.set(out, { pages: r.noText, replaceAll: false });
      return out;
    }
    // Visio's older binary format shares the old Office signature: say what to do about it, not "Word or Excel".
    // So is one renamed .vsdx (night of 11 to 12 December 2026, block 3).
    if (e === 'vsd' || ((e === 'vsdx' || e === 'vsdm') && startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]))) return { status: 'unsupported', format: 'unknown', message: VISIO_WORDS.oldFormat };
    // A .docx, .xlsx or .pptx protected with a password or a sensitivity label shares the old Office signature: say so,
    // not "save it as .docx" (it already is). An old .doc or .xls, renamed or not, keeps the old format's line.
    // Outlook's own .msg shares the old Office signature: say how to save it as an email Avala OS reads, not "Word or Excel".
    if (e === 'msg') return { status: 'unsupported', format: 'unknown', message: READER_WORDS.outlookMsg };
    const locked = protectedOffice(e, bytes);
    if (locked) return { status: 'unsupported', format: 'unknown', message: LIMIT_WORDS.protectedOffice(locked) };
    if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
      return { status: 'unsupported', format: 'unknown', message: 'Old Word and Excel formats (.doc, .xls) are not supported. Save the file as .docx or .xlsx.' };
    }
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
      if (e === 'xlsx' || e === 'xlsm') {
        const r = await parseXlsx(bytes, sourceId);
        return r.segments.length ? { status: 'ok', format: 'xlsx', segments: r.segments, warnings: r.warnings } : { status: 'empty', format: 'xlsx', message: ['No cell values were found.', ...r.warnings].join(' ') };
      }
      // A Visio drawing (round 2 of 10 to 11 December 2026, block 3): read as a flowchart, as a draw.io file is.
      if (e === 'vsdx' || e === 'vsdm') {
        const r = await parseVsdx(bytes);
        if (!r.ok) return r.reason === 'not_visio' ? { status: 'unsupported', format: 'unknown', message: r.message } : { status: r.reason === 'not_flowchart' ? 'unsupported' : 'error', format: 'vsdx', message: r.message };
        return flowchartResult(r.graph, sourceId, 'vsdx');
      }
      // A PowerPoint presentation (kept open for the owner): its slides in order, with their notes (parsers/pptx.ts).
      if (e === 'pptx' || e === 'pptm') {
        const r = await parsePptx(bytes, sourceId, { pictures: Boolean(opts.scan?.readPictures) });
        const out: ParseResult = r.segments.length ? { status: 'ok', format: 'pptx', segments: r.segments, warnings: r.warnings } : { status: 'empty', format: 'pptx', message: READER_WORDS.noSlideText };
        if (r.found?.length) PENDING_PICTURES.set(out, { pictures: r.found, format: 'pptx' });
        return out;
      }
      if (e === 'docx' || e === 'docm' || e === '') {
        const r = await readDocx(bytes, sourceId, { pictures: Boolean(opts.scan?.readPictures) });
        const out: ParseResult = !r.segments.length && r.pictures ? { status: 'needs_ocr', format: 'docx', message: READER_WORDS.onlyPictures }
          : r.segments.length ? { status: 'ok', format: 'docx', segments: r.segments, warnings: r.warnings } : { status: 'empty', format: 'docx', message: 'No text was found.' };
        if (r.found?.length) PENDING_PICTURES.set(out, { pictures: r.found, format: 'docx' });
        return out;
      }
      return { status: 'unsupported', format: 'unknown', message: `.${e} files are not supported here.` };
    }
    // Named .pptx but not a ZIP at all: damaged as far as anyone can tell, in the damaged file's own words, as a .docx or
    // .xlsx is below. Kept apart from those two lines so this and #470, which adds them too, merge in either order.
    if (e === 'pptx' || e === 'pptm') return { status: 'error', format: 'unknown', message: READER_WORDS.notWhole('a PowerPoint presentation') };
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff'].includes(e)) {
      return { status: 'needs_vision', format: 'image', message: 'Images are read as flowcharts by the AI; what is read from them is marked inferred.' };
    }
    // Named .vsdx but not a ZIP at all (an image or a text file renamed): not a Visio drawing, rather than "damaged".
    if (e === 'vsdx' || e === 'vsdm') return { status: 'unsupported', format: 'unknown', message: VISIO_WORDS.notVisio };
    // Named .docx or .xlsx but not a ZIP at all (damaged, cut short, or a text file renamed): refused in the same words as
    // a damaged Word or Excel file, never read as plain text and kept as a source of the wrong kind.
    if (e === 'docx' || e === 'docm') return { status: 'error', format: 'unknown', message: READER_WORDS.notWhole('a Word document') };
    if (e === 'xlsx' || e === 'xlsm') return { status: 'error', format: 'unknown', message: READER_WORDS.notWhole('an Excel workbook') };
    if (e === 'svg') {
      return { status: 'unsupported', format: 'unknown', message: 'Export the diagram as draw.io, BPMN or PNG and upload that.' };
    }

    // An email saved as a file (kept open for the owner): the message and the thread it quotes (parsers/eml.ts).
    if (e === 'eml') {
      const r = parseEml(bytes, sourceId);
      if (r.ok) return { status: 'ok', format: 'eml', segments: r.segments, warnings: r.warnings };
      const refused = r as Extract<typeof r, { ok: false }>;
      return { status: refused.status, format: refused.status === 'empty' ? 'eml' : 'unknown', message: refused.message };
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    if (text.includes('\u0000')) return { status: 'unsupported', format: 'unknown', message: 'This looks like a binary file, not text.' };
    if (e === 'drawio' || e === 'bpmn' || (e === 'xml' && /<mxfile\b|<mxGraphModel\b|<(\w+:)?definitions\b/.test(text))) {
      const isDrawio = e === 'drawio' || /<mxfile\b|<mxGraphModel\b/.test(text);
      checkXml(text);
      const graph = isDrawio ? await parseDrawio(text) : parseBpmn(text);
      return flowchartResult(graph, sourceId, isDrawio ? 'drawio' : 'bpmn');
    }
    const format = textFormat(name, text);
    const notes: CueNotes = { together: 0 };
    const segments =
      format === 'vtt' ? parseVtt(text, sourceId, notes)
        : format === 'srt' ? parseSrt(text, sourceId, notes)
          : format === 'transcript_txt' ? parseTranscriptText(text, sourceId)
            : parsePlainText(text, sourceId, format === 'md');
    const warnings = format === 'vtt' || format === 'srt' || format === 'transcript_txt' ? transcriptWarnings(segments, notes) : [];
    return segments.length ? { status: 'ok', format, segments, warnings } : { status: 'empty', format, message: 'No text was found.' };
  } catch (err) {
    // pdf.js names a file it cannot open without a password so; its message is not shown.
    if ((err as { name?: string } | null)?.name === 'PasswordException') return { status: 'error', format: 'pdf', message: READER_WORDS.password };
    // Every other failure is said in plain words, never in the reader's own (`LIMIT_WORDS`): a part past a limit, a
    // file damaged or cut short, or anything a reader or pdf.js throws on bytes it cannot make sense of.
    const kind = kindOf(ext(name));
    if (err instanceof ReadLimitError) return { status: err.kind === 'damaged' ? 'error' : 'unsupported', format: 'unknown', message: limitLine(err.kind, kind) };
    return { status: 'error', format: 'unknown', message: LIMIT_WORDS.damaged(kind) };
  }
}

/** A parsed flowchart as segments, one per shape. */
export function flowchartResult(graph: FlowGraph, sourceId: string, format: 'drawio' | 'bpmn' | 'vsdx'): ParseResult {
  const segments = graphToSegments(graph, sourceId);
  return segments.length ? { status: 'ok', format, segments, warnings: graph.warnings } : { status: 'empty', format, message: 'No shapes were found in the diagram.' };
}
