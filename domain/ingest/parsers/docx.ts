// Word .docx: paragraphs in document order with heading levels, list numbers as Word shows them
// (from numbering.xml, including styles that carry numbering), and tables row by row.
// Deleted tracked changes, field codes and comments are not text and are left out.
// Awkward files (round 2 of 11 to 12 December 2026): tracked changes are read as if accepted, and text moved with
// them is read once, where it now stands; a table inside a table is read after the row that holds it; a text box is
// read once, after the paragraph it is anchored to; lists that share a definition count on together unless one says
// "Restart at"; comments, footnotes, headers, footers and pictures are left out and named (`READER_WORDS`).
import { attr, openZip, xmlUnescape } from '../zip.ts';
import { leadingSection, SegmentBuilder, type IngestSegment } from '../segment.ts';
import type { SourceLocator } from '../../processModel/types.ts';
import { READER_WORDS } from './words.ts';
import { wordTurns } from './wordTranscript.ts';
import type { Picture, PictureRef } from '../pictures.ts';

interface StyleInfo { name: string; basedOn?: string; numId?: string; ilvl?: number; outline?: number }
interface Level { start: number; fmt: string; text: string }

/** Visible text of a paragraph or cell fragment. */
function runText(xml: string): string {
  let out = '';
  const re = /<w:t(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>|<w:noBreakHyphen\/>/g;
  for (const m of xml.matchAll(re)) {
    if (m[1] !== undefined) out += xmlUnescape(m[1]);
    else if (m[0] === '<w:tab/>') out += '\t';
    else if (m[0] === '<w:noBreakHyphen/>') out += '-';
    else out += '\n';
  }
  return out;
}

function parseStyles(xml: string | null): Map<string, StyleInfo> {
  const styles = new Map<string, StyleInfo>();
  if (!xml) return styles;
  for (const m of xml.matchAll(/<w:style\b([^>]*)(?<!\/)>([\s\S]*?)<\/w:style>/g)) {
    const id = attr(m[1], 'styleId');
    if (!id) continue;
    const body = m[2];
    const info: StyleInfo = { name: attr(/<w:name\b[^>]*>/.exec(body)?.[0] ?? '', 'val') ?? id };
    const based = /<w:basedOn\b[^>]*>/.exec(body);
    if (based) info.basedOn = attr(based[0], 'val');
    const numId = /<w:numId\b[^>]*>/.exec(body);
    if (numId) info.numId = attr(numId[0], 'val');
    const ilvl = /<w:ilvl\b[^>]*>/.exec(body);
    if (ilvl) info.ilvl = Number(attr(ilvl[0], 'val'));
    const outline = /<w:outlineLvl\b[^>]*>/.exec(body);
    if (outline) info.outline = Number(attr(outline[0], 'val'));
    styles.set(id, info);
  }
  return styles;
}

function parseNumbering(xml: string | null) {
  const abstract = new Map<string, Map<number, Level>>();
  const nums = new Map<string, { abstractId: string; startOverride: Map<number, number> }>();
  if (!xml) return { abstract, nums };
  for (const m of xml.matchAll(/<w:abstractNum\b([^>]*)(?<!\/)>([\s\S]*?)<\/w:abstractNum>/g)) {
    const levels = new Map<number, Level>();
    for (const l of m[2].matchAll(/<w:lvl\b([^>]*)(?<!\/)>([\s\S]*?)<\/w:lvl>/g)) {
      const ilvl = Number(attr(l[1], 'ilvl'));
      const start = Number(attr(/<w:start\b[^>]*>/.exec(l[2])?.[0] ?? '', 'val') ?? 1);
      const fmt = attr(/<w:numFmt\b[^>]*>/.exec(l[2])?.[0] ?? '', 'val') ?? 'decimal';
      const text = attr(/<w:lvlText\b[^>]*>/.exec(l[2])?.[0] ?? '', 'val') ?? '';
      levels.set(ilvl, { start: Number.isFinite(start) ? start : 1, fmt, text });
    }
    abstract.set(attr(m[1], 'abstractNumId') ?? '', levels);
  }
  for (const m of xml.matchAll(/<w:num\b([^>]*)(?<!\/)>([\s\S]*?)<\/w:num>/g)) {
    const startOverride = new Map<number, number>();
    for (const o of m[2].matchAll(/<w:lvlOverride\b([^>]*)(?<!\/)>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const s = /<w:startOverride\b[^>]*>/.exec(o[2]);
      if (s) startOverride.set(Number(attr(o[1], 'ilvl')), Number(attr(s[0], 'val')));
    }
    nums.set(attr(m[1], 'numId') ?? '', { abstractId: attr(/<w:abstractNumId\b[^>]*>/.exec(m[2])?.[0] ?? '', 'val') ?? '', startOverride });
  }
  return { abstract, nums };
}

function roman(n: number): string {
  const table: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}
function letters(n: number): string {
  let out = '';
  while (n > 0) { n--; out = String.fromCharCode(97 + (n % 26)) + out; n = Math.floor(n / 26); }
  return out;
}
function formatNumber(n: number, fmt: string): string {
  switch (fmt) {
    case 'lowerLetter': return letters(n);
    case 'upperLetter': return letters(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'decimalZero': return String(n).padStart(2, '0');
    default: return String(n);
  }
}

/** Where the element `name` that starts at `start` ends (after its closing tag), counting elements of the same name inside it. */
export function elementEnd(xml: string, start: number, name: string): number {
  const re = new RegExp(`<${name}(?=[\\s>/])[^>]*>|</${name}>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[0].startsWith('</')) { depth--; if (depth <= 0) return re.lastIndex; }
    else if (m[0].endsWith('/>')) { if (depth === 0) return re.lastIndex; }
    else depth++;
  }
  return xml.length;
}

/** Every element `name` in `xml` taken out whole (nested ones included), and what was taken. */
function takeOut(xml: string, name: string): { rest: string; taken: string[] } {
  const open = new RegExp(`<${name}(?=[\\s>/])`, 'g');
  const taken: string[] = [];
  let rest = '';
  let at = 0;
  for (let m = open.exec(xml); m; m = open.exec(xml)) {
    const end = elementEnd(xml, m.index, name);
    rest += xml.slice(at, m.index);
    taken.push(xml.slice(m.index, end));
    at = end;
    open.lastIndex = end;
  }
  return { rest: rest + xml.slice(at), taken };
}

/** The paragraphs and tables of `xml` in order, each whole, without looking inside them. */
function blocks(xml: string): { kind: 'p' | 'tbl'; xml: string }[] {
  const out: { kind: 'p' | 'tbl'; xml: string }[] = [];
  const start = /<w:(p|tbl)(?=[\s>/])/g;
  for (let m = start.exec(xml); m; m = start.exec(xml)) {
    const kind = m[1] as 'p' | 'tbl';
    const end = elementEnd(xml, m.index, `w:${kind}`);
    out.push({ kind, xml: xml.slice(m.index, end) });
    start.lastIndex = end;
  }
  return out;
}

/** The children `name` of `xml` (rows of a table, cells of a row), each whole. */
function children(xml: string, name: string): string[] {
  const inner = xml.slice(xml.indexOf('>') + 1);
  const out: string[] = [];
  const start = new RegExp(`<${name}(?=[\\s>/])`, 'g');
  for (let m = start.exec(inner); m; m = start.exec(inner)) {
    const end = elementEnd(inner, m.index, name);
    out.push(inner.slice(m.index, end));
    start.lastIndex = end;
  }
  return out;
}

export interface DocxReading { segments: IngestSegment[]; warnings: string[]; pictures: number; /** With `pictures: true`: each picture with its bytes and its place (domain/ingest/pictures.ts). */ found?: Picture[] }

export async function parseDocx(bytes: Uint8Array, sourceId: string): Promise<IngestSegment[]> {
  return (await readDocx(bytes, sourceId)).segments;
}

export async function readDocx(bytes: Uint8Array, sourceId: string, opts: { pictures?: boolean } = {}): Promise<DocxReading> {
  const zip = openZip(bytes);
  const raw = await zip.readText('word/document.xml');
  if (raw === null) throw new Error('This file has no Word document body.');
  const styles = parseStyles(await zip.readText('word/styles.xml'));
  const { abstract, nums } = parseNumbering(await zip.readText('word/numbering.xml'));

  // What Word shows: the older copy of a drawing (mc:Fallback) and text moved away (w:moveFrom) are not read.
  const doc = takeOut(takeOut(raw, 'mc:Fallback').rest, 'w:moveFrom').rest;
  const warnings: string[] = [];
  if (/<w:(ins|del|moveTo|moveFrom)(?=[\s>])/.test(raw)) warnings.push(READER_WORDS.trackedChanges);
  const comments = new Set([...raw.matchAll(/<w:commentReference\b[^>]*>/g)].map(m => attr(m[0], 'id') ?? m.index)).size;
  if (comments) warnings.push(READER_WORDS.comments(comments));
  const notes = [...raw.matchAll(/<w:(footnote|endnote)Reference\b/g)].length;
  if (notes) warnings.push(READER_WORDS.notes(notes));
  for (const name of zip.names.filter(x => /^word\/(header|footer)\d*\.xml$/.test(x))) {
    if (runText((await zip.readText(name)) ?? '').trim()) { warnings.push(READER_WORDS.headersFooters); break; }
  }
  const pictures = [...doc.matchAll(/<a:blip\b|<v:imagedata\b/g)].length;

  const resolve = (styleId: string | undefined): { headingLevel?: number; numId?: string; ilvl?: number; name?: string } => {
    const out: { headingLevel?: number; numId?: string; ilvl?: number; name?: string } = {};
    for (let id = styleId, guard = 0; id && guard < 20; guard++) {
      const s = styles.get(id);
      if (!s) break;
      out.name ??= s.name;
      const h = /^heading (\d)$/i.exec(s.name);
      if (out.headingLevel === undefined && h) out.headingLevel = Number(h[1]);
      if (out.headingLevel === undefined && s.outline !== undefined && s.outline < 9) out.headingLevel = s.outline + 1;
      if (/^title$/i.test(s.name) && out.headingLevel === undefined) out.headingLevel = 0;
      out.numId ??= s.numId;
      out.ilvl ??= s.ilvl;
      id = s.basedOn;
    }
    return out;
  };

  // counters[abstractId][ilvl]: lists that share a definition count on together, as in Word; a list with
  // "Restart at" (a start override) restarts its levels the first time it is used.
  const counters = new Map<string, number[]>();
  const restarted = new Set<string>();
  const listLabel = (numId: string, ilvl: number): string | null => {
    const num = nums.get(numId);
    if (!num || numId === '0') return null;
    const levels = abstract.get(num.abstractId);
    const lvl = levels?.get(ilvl);
    if (!levels || !lvl) return null;
    const startOf = (i: number) => num.startOverride.get(i) ?? levels.get(i)?.start ?? 1;
    let c = counters.get(num.abstractId) ?? [];
    if (num.startOverride.size && !restarted.has(numId)) {
      restarted.add(numId);
      c = c.slice(0, Math.min(...num.startOverride.keys()));
    }
    for (let i = 0; i < ilvl; i++) if (c[i] === undefined) c[i] = startOf(i);
    c[ilvl] = c[ilvl] === undefined ? startOf(ilvl) : c[ilvl] + 1;
    c.length = ilvl + 1; // deeper levels restart
    counters.set(num.abstractId, c);
    if (lvl.fmt === 'bullet' || lvl.fmt === 'none') return '';
    return lvl.text.replace(/%(\d)/g, (_, d: string) => {
      const i = Number(d) - 1;
      return formatNumber(c[i] ?? startOf(i), levels.get(i)?.fmt ?? 'decimal');
    });
  };

  const b = new SegmentBuilder(sourceId);
  // Each picture where it sits: after the passages read before it (domain/ingest/pictures.ts).
  const placed: (Omit<PictureRef, 'part'> & { rel: string })[] = [];
  const notePictures = (xml: string, at: SourceLocator) => {
    for (const m of xml.matchAll(/<w:drawing\b[\s\S]*?<\/w:drawing>|<w:pict\b[\s\S]*?<\/w:pict>/g)) {
      const rel = attr(/<a:blip\b[^>]*>/.exec(m[0])?.[0] ?? '', 'r:embed') ?? attr(/<v:imagedata\b[^>]*>/.exec(m[0])?.[0] ?? '', 'r:id');
      if (!rel) continue;
      const ext = /<wp:extent\b[^>]*>/.exec(m[0])?.[0];
      const cx = ext ? Number(attr(ext, 'cx')) : undefined, cy = ext ? Number(attr(ext, 'cy')) : undefined;
      placed.push({ rel, after: b.segments.length, at, ...(Number.isFinite(cx) && Number.isFinite(cy) ? { cx, cy } : {}) });
    }
  };
  let section: string | undefined;
  let heading: string | undefined;
  let paragraphNo = 0;
  let tableNo = 0;
  const loc = (): SourceLocator => {
    const l: SourceLocator = { lineStart: paragraphNo, lineEnd: paragraphNo };
    if (section) l.section = section;
    if (heading) l.heading = heading;
    return l;
  };

  const readTable = (xml: string, where?: string) => {
    tableNo++;
    const no = tableNo;
    const name = where ? `Table ${no} (${where})` : `Table ${no}`;
    let rowNo = 0;
    for (const row of children(xml, 'w:tr')) {
      rowNo++;
      const inside: string[] = [];
      const cells = children(row, 'w:tc').map(cell => blocks(cell).map(x => {
        if (x.kind === 'tbl') { inside.push(x.xml); return ''; }
        return runText(takeOut(x.xml, 'w:txbxContent').rest).trim();
      }).filter(Boolean).join(' '));
      paragraphNo++;
      const l = loc();
      l.cell = `${name}, row ${rowNo}`;
      b.add('table_row', cells.join(' | '), l);
      if (opts.pictures) notePictures(row, l);
      for (const t of inside) readTable(t, `inside table ${no}, row ${rowNo}`);
    }
  };

  const readParagraph = (raw: string) => {
    const { rest: xml, taken: boxes } = takeOut(raw, 'w:txbxContent');
    paragraphNo++;
    const pPr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(xml)?.[1] ?? '';
    const style = resolve(attr(/<w:pStyle\b[^>]*>/.exec(pPr)?.[0] ?? '', 'val'));
    const ownNum = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(pPr)?.[1];
    const numId = ownNum ? attr(/<w:numId\b[^>]*>/.exec(ownNum)?.[0] ?? '', 'val') : style.numId;
    const ilvl = Number((ownNum ? attr(/<w:ilvl\b[^>]*>/.exec(ownNum)?.[0] ?? '', 'val') : undefined) ?? style.ilvl ?? 0);
    const text = runText(xml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '')).trim();
    if (text) {
      const label = numId ? listLabel(numId, ilvl) : null;
      const full = label ? `${label} ${text}` : text;
      if (style.headingLevel !== undefined) {
        heading = full;
        section = leadingSection(full) ?? section;
        b.add('heading', full, loc(), style.headingLevel);
      } else if (label !== null) {
        const s = leadingSection(full);
        if (s) section = s;
        b.add('list_item', full, loc(), ilvl);
      } else {
        const s = leadingSection(full);
        if (s) section = s;
        b.add('paragraph', full, loc());
      }
    }
    if (opts.pictures) notePictures(xml, loc());
    // A text box's own paragraphs, after the paragraph that holds it.
    for (const box of boxes) readBlocks(box.slice(box.indexOf('>') + 1));
  };

  const readBlocks = (xml: string) => {
    for (const x of blocks(xml)) {
      if (x.kind === 'tbl') readTable(x.xml);
      else readParagraph(x.xml);
    }
  };

  readBlocks(/<w:body>([\s\S]*)<\/w:body>/.exec(doc)?.[1] ?? doc);
  if (pictures && b.segments.length) warnings.push(READER_WORDS.pictures(pictures));
  // A file with the shape of a meeting transcript is still read as a Word document; the line offers the person the
  // reading as a transcript (wordTranscript.ts). Nothing is read as one without their press.
  if (wordTurns(b.segments)) warnings.unshift(READER_WORDS.looksLikeTranscript);
  let found: Picture[] | undefined;
  if (opts.pictures && placed.length) {
    const rels = new Map([...((await zip.readText('word/_rels/document.xml.rels')) ?? '').matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], 'Id') ?? '', attr(m[0], 'Target') ?? '']));
    found = [];
    for (const p of placed) {
      const target = rels.get(p.rel);
      if (!target || /^https?:/i.test(target)) continue;
      const part = target.startsWith('/') ? target.slice(1) : `word/${target.replace(/^\.\//, '')}`;
      const bytes = await zip.read(part);
      if (bytes) found.push({ part, after: p.after, at: p.at, ...(p.cx !== undefined ? { cx: p.cx, cy: p.cy } : {}), bytes });
    }
  }
  return { segments: b.segments, warnings, pictures, ...(found ? { found } : {}) };
}
