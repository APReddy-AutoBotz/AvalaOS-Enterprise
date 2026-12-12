// MADE UP FOR AVALA OS: Excel workbooks as companies keep them, for the Excel sweep (overnight plan 3 of 13 December
// 2026, task 2), built when a test asks and never kept as a binary. The parts are those Excel writes: the workbook with
// its sheet list, each sheet's rows and cells (shared strings, numbers, booleans, formulas with their saved results),
// hidden rows and columns, merged cells, sheet protection, and the styles that show a number as a date or a time.
import { zipStored } from '../../../flowchart/fixtures/visio/build.ts';
import { esc } from '../awkward/build.ts';

/** A cell: text, a number, a boolean, a formula with its saved result (or none), a date or time by style, or empty. */
export type Cell = string | number | boolean | null | { f: string; v?: number | string; error?: string } | { date: number; as: 'date' | 'time' | 'datetime' | 'elapsed' } | { percent: number; as?: '0%' | '0.00%' | '0.0%' };
export interface Sheet {
  name: string;
  state?: 'hidden' | 'veryHidden';
  /** Rows from row 1, each its cells from column A. */
  rows: Cell[][];
  /** Row numbers hidden in Excel (1-based). */
  hiddenRows?: number[];
  /** Column letters hidden in Excel. */
  hiddenCols?: string[];
  merges?: string[];
  /** Protected with a password ("Protect Sheet"): the cells can still be read, as in Excel. */
  protect?: boolean;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const ODR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const STYLE = { date: 1, time: 2, datetime: 3, elapsed: 4 } as const;
const PERCENT = { '0%': 5, '0.00%': 6, '0.0%': 7 } as const;
export const col = (n: number) => { let s = ''; for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s; return s; };
const colNo = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

export function workbook(sheets: Sheet[]): Uint8Array {
  const strings: string[] = [];
  const si = (s: string) => { let i = strings.indexOf(s); if (i < 0) { strings.push(s); i = strings.length - 1; } return i; };
  const cell = (ref: string, c: Cell): string => {
    if (c === null) return '';
    if (typeof c === 'string') return `<c r="${ref}" t="s"><v>${si(c)}</v></c>`;
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
    if (typeof c === 'boolean') return `<c r="${ref}" t="b"><v>${c ? 1 : 0}</v></c>`;
    if ('date' in c) return `<c r="${ref}" s="${STYLE[c.as]}"><v>${c.date}</v></c>`;
    if ('percent' in c) return `<c r="${ref}" s="${PERCENT[c.as ?? '0%']}"><v>${c.percent}</v></c>`;
    if (c.error) return `<c r="${ref}" t="e"><f>${esc(c.f)}</f><v>${esc(c.error)}</v></c>`;
    if (typeof c.v === 'string') return `<c r="${ref}" t="str"><f>${esc(c.f)}</f><v>${esc(c.v)}</v></c>`;
    return `<c r="${ref}"><f>${esc(c.f)}</f>${c.v !== undefined ? `<v>${c.v}</v>` : ''}</c>`;
  };
  const sheetXml = (s: Sheet) => {
    const hiddenCols = (s.hiddenCols ?? []).map(colNo).sort((a, b) => a - b);
    const cols = hiddenCols.length ? `<cols>${hiddenCols.map(n => `<col min="${n}" max="${n}" width="0" hidden="1" customWidth="1"/>`).join('')}</cols>` : '';
    const rows = s.rows.map((r, i) => {
      const cells = r.map((c, j) => cell(`${col(j + 1)}${i + 1}`, c)).join('');
      return `<row r="${i + 1}"${s.hiddenRows?.includes(i + 1) ? ' hidden="1"' : ''}>${cells}</row>`;
    }).join('');
    const protect = s.protect ? '<sheetProtection algorithmName="SHA-512" hashValue="bWFkZS11cA==" saltValue="bWFkZS11cA==" spinCount="100000" sheet="1" objects="1" scenarios="1"/>' : '';
    const merges = s.merges?.length ? `<mergeCells count="${s.merges.length}">${s.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    return `${XML}<worksheet ${NS} xmlns:r="${ODR}">${cols}<sheetData>${rows}</sheetData>${protect}${merges}</worksheet>`;
  };
  const parts = sheets.map(sheetXml);
  return zipStored(([
    { name: '[Content_Types].xml', data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>` },
    { name: '_rels/.rels', data: `${XML}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${ODR}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `${XML}<workbook ${NS} xmlns:r="${ODR}"><workbookPr/><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `${XML}<Relationships xmlns="${REL}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ODR}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdSS" Type="${ODR}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rIdSt" Type="${ODR}/styles" Target="styles.xml"/></Relationships>` },
    ...parts.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x })),
    { name: 'xl/sharedStrings.xml', data: `${XML}<sst ${NS} count="${strings.length}" uniqueCount="${strings.length}">${strings.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>` },
    { name: 'xl/styles.xml', data: `${XML}<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="[h]:mm"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="20" applyNumberFormat="1"/><xf numFmtId="22" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/><xf numFmtId="10" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>` },
  ] as { name: string; data: string }[]).map(e => [e.name, e.data] as [string, string]));
}
