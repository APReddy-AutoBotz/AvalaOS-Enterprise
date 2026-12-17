// Excel .xlsx: one segment per non-empty row of each visible sheet, cells joined with " | ".
// Values are the stored results; formulas are not evaluated and macros are never read.
// Awkward files (round 2 of 11 to 12 December 2026): a number the cell's format shows as a date or time is read as
// one (2026-12-01, 09:30, 2026-12-01 09:30, or hours for an elapsed time), from the workbook's own date system; a
// formula with no saved result, a cell showing an error, merged cells, hidden sheets and rows past the limit are named (`READER_WORDS`).
import { attr, openZip, xmlUnescape } from '../zip.ts';
import { SegmentBuilder, type IngestSegment } from '../segment.ts';
import { READER_WORDS } from './words.ts';

export const MAX_ROWS_PER_SHEET = 5000;

const colNumber = (letters: string) => [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
const colLetters = (n: number) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

type Shown = 'date' | 'datetime' | 'time' | 'elapsed' | 'minutes';

/** How Excel's built-in number formats show a number, for those that show a date or time. */
const BUILT_IN: Record<number, Shown> = { 14: 'date', 15: 'date', 16: 'date', 17: 'date', 18: 'time', 19: 'time', 20: 'time', 21: 'time', 22: 'datetime', 45: 'time', 46: 'elapsed', 47: 'minutes' };

/** What a custom format code shows: a date, a time or an elapsed time; undefined for any other number. */
export function shownAs(code: string): Shown | undefined {
  const bare = code.split(';')[0].replace(/"[^"]*"|\\.|_.|\*./g, '');
  if (/\[(h+|m+|s+)\]/i.test(bare)) return 'elapsed';
  const plain = bare.replace(/\[[^\]]*\]/g, '');
  const date = /[dy]/i.test(plain);
  const time = /[hs]/i.test(plain);
  if (date && time) return 'datetime';
  if (date) return 'date';
  if (time) return 'time';
  if (/^m+$/i.test(plain.replace(/[^a-z]/gi, ''))) return 'date'; // a month alone
  return undefined;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Whether Excel shows a stored number as a real date or time in this format. It does not for a negative number (it
 * shows ####), nor, in the 1900 date system, for a date below 1 (day 0 shows as "0 January 1900") or for day 60 (29
 * February 1900, a day that did not exist). Such a number is read as stored and named (`READER_WORDS.notADate`).
 */
export function showsAsDate(value: number, shown: Shown, date1904 = false): boolean {
  if (!Number.isFinite(value) || value < 0) return false;
  if (shown === 'date' || shown === 'datetime') return date1904 || (value >= 1 && Math.floor(value) !== 60);
  return true;
}

/** A stored number as the date or time its format shows, from the workbook's date system (only where `showsAsDate`). */
export function excelDate(value: number, shown: Shown, date1904 = false): string {
  if (shown === 'minutes') {
    // Excel's format 47, "mm:ss.0": minutes and seconds of the hour, with tenths.
    const tenths = Math.round(value * 864000) % 36000;
    return `${pad(Math.floor(tenths / 600))}:${pad(Math.floor(tenths / 10) % 60)}.${tenths % 10}`;
  }
  if (shown === 'elapsed') {
    const minutes = Math.round(value * 24 * 60);
    return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;
  }
  const whole = Math.floor(value);
  let seconds = Math.round((value - whole) * 86400);
  let days = whole;
  if (seconds >= 86400) { seconds -= 86400; days += 1; }
  const clock = `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}${seconds % 60 ? `:${pad(seconds % 60)}` : ''}`;
  if (shown === 'time') return clock;
  // Excel's 1900 system counts 29 February 1900, which did not exist; days from 1 March 1900 count from 30 December 1899.
  const base = date1904 ? Date.UTC(1904, 0, 1) : days >= 61 ? Date.UTC(1899, 11, 30) : Date.UTC(1899, 11, 31);
  const d = new Date(base + days * 86400000);
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return shown === 'datetime' ? `${day} ${clock}` : day;
}

const inlineText = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/t>/g)].map(m => xmlUnescape(m[1])).join('');

export async function parseXlsx(bytes: Uint8Array, sourceId: string): Promise<{ segments: IngestSegment[]; warnings: string[] }> {
  const zip = openZip(bytes);
  const workbook = await zip.readText('xl/workbook.xml');
  if (workbook === null) throw new Error('This file has no Excel workbook.');
  const rels = (await zip.readText('xl/_rels/workbook.xml.rels')) ?? '';
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id');
    const t = attr(m[0], 'Target');
    if (id && t) target.set(id, t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`);
  }
  const shared = [...((await zip.readText('xl/sharedStrings.xml')) ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => inlineText(m[1]));

  // The number format of each cell style, for dates and times.
  const stylesXml = (await zip.readText('xl/styles.xml')) ?? '';
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\b[^>]*>/g)) custom.set(Number(attr(m[0], 'numFmtId')), attr(m[0], 'formatCode') ?? '');
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? '';
  const shownOf = [...xfs.matchAll(/<xf\b[^>]*>/g)].map(m => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    return custom.has(id) ? shownAs(custom.get(id)!) : BUILT_IN[id];
  });
  // A percentage format: how many decimals it shows (Excel's built-in 9 and 10, or a custom code with a % outside quotes).
  const percentOf = [...xfs.matchAll(/<xf\b[^>]*>/g)].map(m => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    if (id === 9) return 0;
    if (id === 10) return 2;
    const code = custom.get(id)?.split(';')[0]?.replace(/"[^"]*"|\\.|_.|\*./g, '');
    if (!code || !code.includes('%')) return undefined;
    return /\.([0#?]+)/.exec(code)?.[1]?.length ?? 0;
  });
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(workbook);

  const b = new SegmentBuilder(sourceId);
  const warnings: string[] = [];
  for (const sheet of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(sheet[0], 'name') ?? 'Sheet';
    if ((attr(sheet[0], 'state') ?? 'visible') !== 'visible') { warnings.push(READER_WORDS.hiddenSheet(name)); continue; }
    const path = target.get(attr(sheet[0], 'id') ?? '');
    const xml = path ? await zip.readText(path) : null;
    if (!xml) continue;
    // Rows and columns hidden in Excel are not read as if shown, as a hidden sheet is not: named, not read (overnight
    // plan 3 of 13 December 2026, rule 24). A hidden column is one whose <col> range says hidden="1".
    // Excel has 16,384 columns: each is marked once at most, and the marking stops after two million steps whatever a
    // hostile file's ranges say.
    const hiddenMark = new Uint8Array(16385);
    let marking = 0;
    for (const c of (/<cols>([\s\S]*?)<\/cols>/.exec(xml)?.[1] ?? '').matchAll(/<col\b[^>]*>/g)) {
      if (!/\bhidden="(1|true)"/.test(c[0])) continue;
      const lo = Math.max(1, Number(attr(c[0], 'min')) || 1), hi = Math.min(16384, Number(attr(c[0], 'max')) || 0);
      for (let k = lo; k <= hi && marking < 2_000_000; k++, marking++) hiddenMark[k] = 1;
    }
    const hiddenCols = { has: (k: number) => k >= 1 && k <= 16384 && hiddenMark[k] === 1 };
    const hiddenRows: number[] = [];
    const hiddenColsWithValues = new Set<number>();
    let rows = 0;
    let withValues = 0;
    const noResult: string[] = [];
    const errors: string[] = [];
    const notADate: string[] = [];
    for (const row of xml.matchAll(/<row\b([^>]*)(?<!\/)>([\s\S]*?)<\/row>/g)) {
      if (rows >= MAX_ROWS_PER_SHEET) {
        if (/<v>|<is>/.test(row[2])) withValues++;
        continue;
      }
      const rowNo = Number(attr(` ${row[1]}`, 'r'));
      if (/\bhidden="(1|true)"/.test(row[1]) && /<v>|<is>/.test(row[2])) { hiddenRows.push(rowNo); continue; }
      const values: { col: number; text: string }[] = [];
      for (const c of row[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(` ${c[1]}`, 'r') ?? '';
        const type = attr(` ${c[1]}`, 't');
        const inner = c[2] ?? '';
        // A cell where Excel shows an error (#DIV/0!, #N/A, #REF! and the others) holds no value: named, not read (the
        // owner, 17 December 2026). Told by the cell's own type, never by its words, so "N/A" a person typed is read.
        // One in a hidden column is left to that column's line.
        if (type === 'e') {
          const at = colNumber(/^[A-Z]+/.exec(ref)?.[0] ?? 'A');
          if (hiddenCols.has(at)) hiddenColsWithValues.add(at); else errors.push(ref);
          continue;
        }
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        let text = '';
        if (type === 's' && v !== undefined) text = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') text = inlineText(inner);
        else if (type === 'b' && v !== undefined) text = v === '1' ? 'TRUE' : 'FALSE';
        else if (v !== undefined && (type === undefined || type === 'n') && shownOf[Number(attr(` ${c[1]}`, 's') ?? 0)] && Number.isFinite(Number(v))) {
          const shown = shownOf[Number(attr(` ${c[1]}`, 's') ?? 0)]!;
          if (showsAsDate(Number(v), shown, date1904)) text = excelDate(Number(v), shown, date1904);
          else { text = xmlUnescape(v); notADate.push(ref); }
        } else if (v !== undefined && (type === undefined || type === 'n') && percentOf[Number(attr(` ${c[1]}`, 's') ?? 0)] !== undefined && Number.isFinite(Number(v))) {
          // A percentage is read as Excel shows it, "2%", not as the fraction it stores, 0.02 (overnight plan 3 of 13
          // December 2026, rule 24: a tolerance of 2% read "0.02").
          const decimals = percentOf[Number(attr(` ${c[1]}`, 's') ?? 0)]!;
          text = `${(Number(v) * 100).toFixed(decimals)}%`;
        } else if (v !== undefined) text = xmlUnescape(v);
        else if (/<f\b/.test(inner)) noResult.push(ref);
        text = text.trim();
        const at = colNumber(/^[A-Z]+/.exec(ref)?.[0] ?? 'A');
        if (text && hiddenCols.has(at)) { hiddenColsWithValues.add(at); continue; }
        if (text) values.push({ col: at, text });
      }
      if (!values.length) continue;
      rows++;
      withValues++;
      const first = colLetters(values[0].col);
      const last = colLetters(values[values.length - 1].col);
      const cell = `${name}!${first}${rowNo}${last !== first ? `:${last}${rowNo}` : ''}`;
      // An empty cell between two values keeps its place, so each value stays under its column: a RACI row with a blank
      // read "Post invoice | R | A" where the sheet says the Controller, not the Lead, is accountable (overnight plan 3
      // of 13 December 2026, rule 24). The passage reads "Post invoice | R | | A".
      const byCol = new Map(values.map(v => [v.col, v.text]));
      const span: string[] = [];
      // A hidden column is not a blank: it is left out, as Excel's view leaves it out.
      for (let k = values[0].col; k <= values[values.length - 1].col; k++) if (!hiddenCols.has(k)) span.push(byCol.get(k) ?? '');
      b.add('table_row', span.join(' | '), { cell });
    }
    if (hiddenRows.length || hiddenColsWithValues.size) warnings.push(READER_WORDS.hiddenRowsCols(name, hiddenRows, [...hiddenColsWithValues].sort((x, y) => x - y).map(colLetters)));
    if (withValues > rows) warnings.push(READER_WORDS.tooManyRows(name, withValues, rows));
    if (noResult.length) warnings.push(READER_WORDS.noSavedResult(name, noResult));
    if (errors.length) warnings.push(READER_WORDS.errorCells(name, errors));
    if (notADate.length) warnings.push(READER_WORDS.notADate(name, notADate));
    const merged = [...xml.matchAll(/<mergeCell\b[^>]*>/g)].map(m => attr(m[0], 'ref') ?? '').filter(Boolean);
    if (merged.length) warnings.push(READER_WORDS.merged(name, merged));
  }
  return { segments: b.segments, warnings };
}
