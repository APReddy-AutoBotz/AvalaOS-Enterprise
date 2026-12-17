// MADE UP FOR AVALA OS: hostile files for the readers (plan of 12 to 13 December 2026, second chat, block 1). Each is
// built when a test asks for it, never kept as a binary: a zip that unpacks to far more than it weighs, entries that
// lie about their size, nesting a thousand deep, a file cut short, random bytes. They hold no real content.
import { deflateRawSync } from 'node:zlib';
import { docx, p, tbl, xlsx, pdf, type XlsxCell } from '../awkward/build.ts';
import { pptx } from '../pptx/build.ts';
import { eml, longChain, nestedParts } from '../eml/build.ts';

export interface ZipEntry { name: string; data: Uint8Array | string; /** Stored as is (0) or deflated (8). */ method?: 0 | 8; /** The size the directory declares, when it should lie. */ declared?: number }

const enc = (s: Uint8Array | string) => (typeof s === 'string' ? new TextEncoder().encode(s) : s);

/** A zip written by hand, so its directory can say what a test needs it to say. CRCs are left at 0: the reader does not check them. */
export function zip(entries: ZipEntry[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = enc(e.data);
    const method = e.method ?? 8;
    const body = method === 8 ? new Uint8Array(deflateRawSync(raw, { level: 9 })) : raw;
    const name = new TextEncoder().encode(e.name);
    const size = e.declared ?? raw.length;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, method, true);
    lv.setUint32(18, body.length, true); lv.setUint32(22, size, true); lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const dir = new Uint8Array(46 + name.length);
    const dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 20, true); dv.setUint16(10, method, true);
    dv.setUint32(20, body.length, true); dv.setUint32(24, size, true); dv.setUint16(28, name.length, true); dv.setUint32(42, offset, true);
    dir.set(name, 46);
    locals.push(local, body);
    central.push(dir);
    offset += local.length + body.length;
  }
  const dirBytes = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, dirBytes, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirBytes + 22);
  let at = 0;
  for (const part of [...locals, ...central, end]) { out.set(part, at); at += part.length; }
  return out;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
/** A Word file's few parts, with the document's XML as given. */
export const wordParts = (documentXml: string, extra: ZipEntry[] = []): ZipEntry[] => [
  { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
  { name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W}><w:body>${documentXml}</w:body></w:document>` },
  ...extra,
];

/** Spaces that deflate to almost nothing: `mb` megabytes of XML whitespace. */
export const air = (mb: number) => ' '.repeat(mb * 1024 * 1024);

/** A table inside a table, `depth` times. */
export const nestedTables = (depth: number) => {
  let x = p('Made-up innermost cell.');
  for (let i = 0; i < depth; i++) x = tbl([[x]]);
  return docx({ body: x });
};

/** A drawing's elements nested `depth` deep, for the Visio and XML readers. */
export const nestedXml = (tag: string, depth: number, inner = '') => `${`<${tag}>`.repeat(depth)}${inner}${`</${tag}>`.repeat(depth)}`;

/** Bytes from a fixed seed, so a test is the same every time. */
export function randomBytes(n: number, seed = 7): Uint8Array {
  const out = new Uint8Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; out[i] = s >>> 24; }
  return out;
}

/** The first part of a file, as a download cut short leaves it. */
export const cutShort = (bytes: Uint8Array, keep = 0.5) => bytes.slice(0, Math.floor(bytes.length * keep));

/** A sheet of `rows` by `cols` cells, written whole as XML, for sizes too large to describe cell by cell. */
export function wideSheet(rows: number, cols: number): string {
  const col = (n: number) => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  const names = Array.from({ length: cols }, (_, c) => col(c));
  const parts: string[] = ['<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'];
  for (let r = 1; r <= rows; r++) {
    let row = `<row r="${r}">`;
    for (let c = 0; c < cols; c++) row += `<c r="${names[c]}${r}"><v>${c}</v></c>`;
    parts.push(row, '</row>');
  }
  parts.push('</sheetData></worksheet>');
  return parts.join('');
}

export { docx, p, tbl, xlsx, pdf, type XlsxCell };

const text = (s: string) => new TextEncoder().encode(s);
const sheetBook = (parts: ZipEntry[], names: string[]) => zip([
  { name: 'xl/workbook.xml', data: `<workbook><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
  { name: 'xl/_rels/workbook.xml.rels', data: `<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/s${i}.xml"/>`).join('')}</Relationships>` },
  ...parts,
]);
const visio = (pageXml: string) => zip([
  { name: '[Content_Types].xml', data: '<Types/>' },
  { name: 'visio/pages/pages.xml', data: '<Pages><Page ID="0" Name="P"><Rel r:id="rId1"/></Page></Pages>' },
  { name: 'visio/pages/_rels/pages.xml.rels', data: '<Relationships><Relationship Id="rId1" Target="page1.xml"/></Relationships>' },
  { name: 'visio/pages/page1.xml', data: pageXml },
]);
const laughs = '<!DOCTYPE d [<!ENTITY a "aaaaaaaaaa">' + 'bcdefghi'.split('').map((c, i) => `<!ENTITY ${c} "${`&${'abcdefghi'[i]};`.repeat(10)}">`).join('') + ']>';
const pdfPages = (count: number) => pdf({ pages: Array.from({ length: count }, (_, i) => ({ lines: [{ x: 72, y: 700, text: `Made-up page ${i + 1}, with enough words on it to be read as text.` }] })) });

/** What a hostile file must end as: the status, and words the person reads (`LIMIT_WORDS`' or the reader's own plain
 *  line), or the passages read for a file that is within every limit. */
export interface HostileCase { file: () => [string, Uint8Array]; status: string; says?: RegExp; passages?: number }

/** Every hostile file, by name: each ends within `HOSTILE_SECONDS` and `HOSTILE_MB` (`hostile.test.ts`). */
export const HOSTILE: Record<string, HostileCase> = {
  // A zip that unpacks to gigabytes.
  'Word, one part of 60 MB from a few kilobytes': { file: () => ['bomb.docx', zip(wordParts(`<w:p><w:r><w:t>Made-up text.</w:t></w:r></w:p>${air(60)}`))], status: 'ok', passages: 1 },
  'Word, forty parts of 60 MB each': { file: () => ['headers.docx', zip(wordParts('<w:p><w:r><w:t>x</w:t></w:r></w:p>', Array.from({ length: 40 }, (_, i) => ({ name: `word/header${i + 1}.xml`, data: `<w:hdr>${air(60)}</w:hdr>` }))))], status: 'unsupported', says: /unpacks to far more than its own size/ },
  'Word, one part of 100 MB': { file: () => ['huge.docx', zip(wordParts(`<w:p><w:r><w:t>x</w:t></w:r></w:p>${air(100)}`))], status: 'unsupported', says: /unpacks to far more than its own size/ },
  'Word, a part that unpacks past what it declares': { file: () => ['lies.docx', zip(wordParts(`<w:p><w:r><w:t>x</w:t></w:r></w:p>${air(30)}`).map(e => (e.name === 'word/document.xml' ? { ...e, declared: 100 } : e)))], status: 'error', says: /damaged or cut short, so it could not be read as a Word document/ },
  'Excel, thirty sheets of 60 MB each': { file: () => ['sheets.xlsx', sheetBook(Array.from({ length: 30 }, (_, i) => ({ name: `xl/worksheets/s${i}.xml`, data: `<worksheet><sheetData>${air(60)}</sheetData></worksheet>` })), Array.from({ length: 30 }, (_, i) => `S${i}`))], status: 'unsupported', says: /unpacks to far more than its own size/ },
  'draw.io, a compressed page of 150 MB': { file: () => ['bomb.drawio', text(`<mxfile><diagram>${Buffer.from(deflateRawSync(Buffer.from(encodeURIComponent(`<mxGraphModel><root>${' '.repeat(150 * 1024 * 1024)}</root></mxGraphModel>`)), { level: 9 })).toString('base64')}</diagram></mxfile>`)], status: 'unsupported', says: /unpacks to far more than its own size/ },
  // XML that expands without end: entities are never expanded.
  'BPMN, a billion laughs': { file: () => ['laughs.bpmn', text(`<?xml version="1.0"?>${laughs}<definitions><process id="p"><startEvent id="s" name="Start"/><task id="t" name="&i;"/><sequenceFlow id="f" sourceRef="s" targetRef="t"/></process></definitions>`)], status: 'ok', passages: 2 },
  'draw.io, a billion laughs': { file: () => ['laughs.drawio', text(`<?xml version="1.0"?>${laughs}<mxfile><diagram><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="&i;" vertex="1" parent="1"/></root></mxGraphModel></diagram></mxfile>`)], status: 'ok', passages: 1 },
  // A sheet of a million cells.
  'Excel, a million cells': { file: () => ['million.xlsx', sheetBook([{ name: 'xl/worksheets/s0.xml', data: wideSheet(1000, 1000) }], ['Big'])], status: 'unsupported', says: /gives 5,000 passages; a source holds at most 5,000|more text than one source can keep/ },
  'Excel, one row of 16,384 cells': { file: () => ['wide.xlsx', sheetBook([{ name: 'xl/worksheets/s0.xml', data: wideSheet(1, 16384) }], ['Wide'])], status: 'ok' },
  // Nesting a thousand deep.
  'Word, tables nested a thousand deep': { file: () => ['nested.docx', nestedTables(1000)], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'Word, tables nested a hundred deep': { file: () => ['nested100.docx', nestedTables(100)], status: 'ok', passages: 1 },
  'draw.io, objects nested a hundred thousand deep': { file: () => ['nested.drawio', text(`<mxfile><diagram><mxGraphModel><root>${nestedXml('object', 100_000, '<mxCell id="1" vertex="1" value="x"/>')}</root></mxGraphModel></diagram></mxfile>`)], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'BPMN, sub-processes nested a hundred thousand deep': { file: () => ['nested.bpmn', text(`<definitions><process id="p">${nestedXml('subProcess', 100_000, '<task id="t" name="x"/>')}</process></definitions>`)], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'Visio, shapes nested a hundred thousand deep': { file: () => ['nested.vsdx', visio(`<PageContents><Shapes>${nestedXml('Shape', 100_000)}</Shapes></PageContents>`)], status: 'error', says: /could not be opened: it may be damaged/ },
  // A tag that never closes, or a < with no >: the readers' patterns would search to the end for each.
  'Word, two million text runs never closed': { file: () => ['unclosed.docx', zip(wordParts(`<w:p><w:r>${'<w:t>x'.repeat(2_000_000)}`))], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'Word, eight hundred thousand empty text runs': { file: () => ['runs.docx', zip(wordParts(`<w:p><w:r>${'<w:t xml:space="preserve"/>'.repeat(800_000)}</w:r></w:p>`))], status: 'empty' },
  'Word, a million styles with no end tag': { file: () => ['styles.docx', zip(wordParts('<w:p><w:r><w:t>Made-up text.</w:t></w:r></w:p>', [{ name: 'word/styles.xml', data: `<w:styles>${'<w:style w:styleId="a"/>'.repeat(1_000_000)}</w:styles>` }]))], status: 'ok', passages: 1 },
  'Excel, two million shared strings never closed': { file: () => ['strings.xlsx', sheetBook([{ name: 'xl/sharedStrings.xml', data: `<sst>${'<si><t>x'.repeat(2_000_000)}` }, { name: 'xl/worksheets/s0.xml', data: '<worksheet><sheetData/></worksheet>' }], ['A'])], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'Excel, two million empty rows': { file: () => ['rows.xlsx', sheetBook([{ name: 'xl/worksheets/s0.xml', data: `<worksheet><sheetData>${'<row r="1"/>'.repeat(2_000_000)}</sheetData></worksheet>` }], ['A'])], status: 'empty' },
  'BPMN, two hundred thousand processes never closed': { file: () => ['unclosed.bpmn', text(`<definitions>${'<process id="p">'.repeat(200_000)}`)], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'BPMN, a million tags with no >': { file: () => ['nogt.bpmn', text(`<definitions><process id="p">${'<task name="x" '.repeat(1_000_000)}`)], status: 'error', says: /damaged or cut short, so it could not be read as a BPMN diagram/ },
  'BPMN, a million empty processes': { file: () => ['empty.bpmn', text(`<definitions>${'<process id="p"/>'.repeat(1_000_000)}</definitions>`)], status: 'empty' },
  'draw.io, two million pages never closed': { file: () => ['unclosed.drawio', text(`<mxfile>${'<diagram>'.repeat(2_000_000)}`)], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'draw.io, a million empty pages': { file: () => ['empty.drawio', text(`<mxfile>${'<diagram id="d"/>'.repeat(1_000_000)}</mxfile>`)], status: 'empty' },
  'Transcript, two million voice tags with no >': { file: () => ['nogt.vtt', text(`WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${'<v x '.repeat(2_000_000)}`)], status: 'unsupported', says: /more text than one source can keep/ },
  'Transcript, two million tags with no >': { file: () => ['tags.srt', text(`1\n00:00:01,000 --> 00:00:02,000\n${'<i'.repeat(2_000_000)}`)], status: 'unsupported', says: /more text than one source can keep/ },
  // Too many passages, or too much text, for one source.
  'Word, three hundred thousand paragraphs': { file: () => ['paragraphs.docx', docx({ body: p('Made-up line.').repeat(300_000) })], status: 'unsupported', says: /gives 300,000 passages; a source holds at most 5,000/ },
  'Transcript, four hundred thousand cues': { file: () => ['cues.vtt', text(`WEBVTT\n\n${Array.from({ length: 400_000 }, (_, i) => `00:00:01.000 --> 00:00:02.000\nAnna: made-up ${i}\n`).join('\n')}`)], status: 'unsupported', says: /gives 400,000 passages/ },
  'Text, one line of 25 million characters': { file: () => ['line.txt', text('word '.repeat(4_900_000))], status: 'unsupported', says: /more text than one source can keep/ },
  'Text, a million and a half lines': { file: () => ['lines.txt', text('Made-up line.\n\n'.repeat(1_500_000))], status: 'unsupported', says: /gives 1,500,000 passages/ },
  'PDF, three thousand pages': { file: () => ['pages.pdf', pdfPages(3000)], status: 'ok', passages: 3000 },
  // A file cut short.
  'Word, cut short': { file: () => ['cut.docx', cutShort(docx({ body: p('Made-up text.').repeat(2000) }))], status: 'error', says: /damaged or cut short, so it could not be read as a Word document/ },
  'Excel, cut short': { file: () => ['cut.xlsx', cutShort(xlsx({ sheets: [{ name: 'A', cells: Array.from({ length: 500 }, (_, i): XlsxCell => ({ ref: `A${i + 1}`, text: `Made-up ${i}` })) }] }))], status: 'error', says: /damaged or cut short, so it could not be read as an Excel workbook/ },
  'PDF, cut short': { file: () => ['cut.pdf', cutShort(pdfPages(20))], status: 'error', says: /damaged or cut short, so it could not be read as a PDF/ },
  'Visio, cut short': { file: () => ['cut.vsdx', cutShort(visio('<PageContents><Shapes><Shape ID="1"/></Shapes></PageContents>'))], status: 'error', says: /could not be opened: it may be damaged/ },
  'draw.io, cut short': { file: () => ['cut.drawio', cutShort(text('<mxfile><diagram><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Made-up step" vertex="1" parent="1"/></root></mxGraphModel></diagram></mxfile>'), 0.6)], status: 'error', says: /damaged or cut short, so it could not be read as a draw.io diagram/ },
  'BPMN, cut short': { file: () => ['cut.bpmn', cutShort(text('<definitions><process id="p"><startEvent id="s" name="Start"/><task id="t" name="Made-up task"/><sequenceFlow id="f" sourceRef="s" targetRef="t"/></process></definitions>'), 0.6)], status: 'error', says: /damaged or cut short, so it could not be read as a BPMN diagram/ },
  'Transcript, cut short': { file: () => ['cut.vtt', cutShort(text('WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nAnna: Made-up words about the work.\n\n00:00:05.000 --> 00:00:09.000\nBen: More made-up words.\n'), 0.7)], status: 'ok' },
  // Random bytes under each name.
  // Named .docx or .xlsx but no ZIP at all: damaged as far as anyone can tell, in the damaged file's own words (agreed with
  // #470, which refuses a text file so named the same way, 12 December 2026).
  ...Object.fromEntries(['docx', 'xlsx', 'pptx', 'eml', 'pdf', 'vtt', 'srt', 'txt', 'drawio', 'bpmn', 'vsdx'].map(e => [`Random bytes named .${e}`, {
    file: () => [`random.${e}`, randomBytes(200_000)] as [string, Uint8Array],
    status: e === 'pdf' || e === 'docx' || e === 'xlsx' || e === 'pptx' ? 'error' : 'unsupported',
    ...(e === 'docx' ? { says: /damaged or cut short, so it could not be read as a Word document/ } : e === 'xlsx' ? { says: /damaged or cut short, so it could not be read as an Excel workbook/ } : e === 'pptx' ? { says: /damaged or cut short, so it could not be read as a PowerPoint presentation/ } : {}),
  }])),
  // PowerPoint (kept open for the owner): cut short, a slide that unpacks to 100 MB, groups nested a thousand deep, a
  // slide of three hundred thousand paragraphs.
  'PowerPoint, cut short': { file: () => ['cut.pptx', cutShort(pptx(Array.from({ length: 40 }, (_, i) => ({ title: `Made-up slide ${i + 1}`, body: ['Made-up words.'] }))))], status: 'error', says: /damaged or cut short, so it could not be read as a PowerPoint presentation/ },
  'PowerPoint, one slide of 100 MB': { file: () => ['huge.pptx', pptx([{ title: 'Made-up', raw: `<!--${air(100)}-->` }])], status: 'unsupported', says: /unpacks to far more than its own size/ },
  'PowerPoint, groups nested a thousand deep': { file: () => ['nested.pptx', pptx([{ title: 'Made-up', raw: nestedXml('p:grpSp', 1001) }])], status: 'unsupported', says: /nests its parts more than 1,000 deep/ },
  'PowerPoint, three hundred thousand paragraphs': { file: () => ['paragraphs.pptx', pptx([{ title: 'Made-up', body: Array.from({ length: 300_000 }, () => 'Made-up line.') }])], status: 'unsupported', says: /passages; a source holds at most 5,000/ },
  // Email (kept open for the owner): cut short, a body past what a source keeps, three hundred thousand paragraphs, parts
  // nested a thousand deep, a hundred thousand parts, a reply chain quoted two thousand deep, and a header with no end.
  'Email, cut short': { file: () => ['cut.eml', cutShort(eml({ parts: [{ type: 'text/plain', body: 'Made-up words before the cut.' }, { type: 'application/pdf', encoding: 'base64', disposition: 'attachment; filename="made-up.pdf"', body: 'QUJD'.repeat(50_000) }] }))], status: 'ok' },
  'Email, a body of 24 MB': { file: () => ['huge.eml', eml({ body: 'word '.repeat(4_800_000) })], status: 'unsupported', says: /more text than one source can keep/ },
  'Email, three hundred thousand paragraphs': { file: () => ['paragraphs.eml', eml({ body: 'Made-up line.\n\n'.repeat(300_000) })], status: 'unsupported', says: /gives 300,001 passages/ },
  'Email, parts nested a thousand deep': { file: () => ['nested.eml', nestedParts(1000)], status: 'unsupported', says: /far more parts, or parts inside parts, than a mail program writes/ },
  'Email, a hundred thousand parts': { file: () => ['parts.eml', eml({ parts: Array.from({ length: 100_000 }, () => ({ type: 'text/plain', body: 'x' })) })], status: 'unsupported', says: /far more parts, or parts inside parts, than a mail program writes/ },
  'Email, a reply chain quoted two thousand deep': { file: () => ['chain.eml', longChain(2000)], status: 'ok' },
  'Email, formatted only, 20 MB of tags never closed': { file: () => ['tags.eml', eml({ type: 'text/html', body: `<p>Made-up words.</p>${'<style<a <!--'.repeat(1_500_000)}` })], status: 'ok' },
  'Email, 40 levels deep around a body of 23 MB': { file: () => ['deep-huge.eml', nestedParts(40, 'x'.repeat(23_000_000))], status: 'unsupported', says: /more text than one source can keep/ },
  'Email, a header of 20 MB with no end': { file: () => ['header.eml', new TextEncoder().encode(`Subject: ${'x'.repeat(20_000_000)}`)], status: 'empty' },
};
