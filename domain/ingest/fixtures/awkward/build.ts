// MADE UP FOR AVALA OS: awkward Word, Excel, PDF and transcript files for the readers (overnight plan, round 2 of
// 11 to 12 December 2026, second chat, block 1). Every name, number and sentence is made up. Nothing here is a
// binary file: each file is built from its description when a test asks for it, the same bytes every time.
// The Word and Excel files follow Office's own parts (content types, relationships, the document or workbook, its
// styles); the PDF files follow PDF 1.4 with the standard Helvetica font, written object by object.
import { zipStored } from '../../../flowchart/fixtures/visio/build.ts';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const ODR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- Word ----------

const W_NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  `xmlns:r="${ODR}"`,
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  'xmlns:v="urn:schemas-microsoft-com:vml"',
  'mc:Ignorable="wps"',
].join(' ');

/** A run of text. */
export const r = (text: string) => `<w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
/** A paragraph of runs (or raw run XML), with an optional style and list numbering. */
export function p(content: string, opts: { style?: string; num?: [numId: number, ilvl: number] } = {}): string {
  const runs = content.startsWith('<') ? content : r(content);
  const ppr = opts.style || opts.num
    ? `<w:pPr>${opts.style ? `<w:pStyle w:val="${opts.style}"/>` : ''}${opts.num ? `<w:numPr><w:ilvl w:val="${opts.num[1]}"/><w:numId w:val="${opts.num[0]}"/></w:numPr>` : ''}</w:pPr>`
    : '';
  return `<w:p>${ppr}${runs}</w:p>`;
}
/** A table: each cell is either text or block XML (paragraphs, another table). */
export const tbl = (rows: string[][]) =>
  `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>${rows.map(row => `<w:tr>${row.map(c => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${c.startsWith('<') ? c : p(c)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
/** Text inserted with track changes on, as Word writes it. */
export const ins = (text: string) => `<w:ins w:id="${text.length}" w:author="Made Up Reviewer" w:date="2026-12-01T10:00:00Z">${r(text)}</w:ins>`;
/** Text deleted with track changes on. */
export const del = (text: string) => `<w:del w:id="${text.length + 100}" w:author="Made Up Reviewer" w:date="2026-12-01T10:00:00Z"><w:r><w:delText xml:space="preserve">${esc(text)}</w:delText></w:r></w:del>`;
/** Text moved with track changes on: Word keeps it at both places, marked "moved from" and "moved to". */
export const moveFrom = (text: string) => `<w:moveFrom w:id="301" w:author="Made Up Reviewer" w:date="2026-12-01T10:00:00Z">${r(text)}</w:moveFrom>`;
export const moveTo = (text: string) => `<w:moveTo w:id="302" w:author="Made Up Reviewer" w:date="2026-12-01T10:00:00Z">${r(text)}</w:moveTo>`;
/** A comment's marks in the body; its words go in comments.xml. */
export const commented = (id: number, text: string) => `<w:commentRangeStart w:id="${id}"/>${r(text)}<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`;
/** A text box anchored in a paragraph, written as Word 2010 and later write it: a drawing, with an older copy as a fallback. */
export function textBox(paragraphs: string[]): string {
  const inner = paragraphs.map(t => p(t)).join('');
  return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:extent cx="1828800" cy="914400"/><wp:docPr id="1" name="Text Box 1"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape id="Text Box 1" type="#_x0000_t202"><v:textbox><w:txbxContent>${inner}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
}
/** A picture in a run. */
export const picture = (n: number) => `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="5486400" cy="7315200"/><wp:docPr id="${n + 10}" name="Picture ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="scan${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

const STYLES = `${XML}<w:styles ${W_NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style></w:styles>`;

export interface DocxSpec {
  body: string;
  numbering?: string;
  comments?: { id: number; text: string }[];
  headers?: string[];
  footers?: string[];
}

export function docx(spec: DocxSpec): Uint8Array {
  const headers = spec.headers ?? [], footers = spec.footers ?? [];
  const hf = [...headers.map((_, i) => `header${i + 1}.xml`), ...footers.map((_, i) => `footer${i + 1}.xml`)];
  const sect = `<w:sectPr>${headers.map((_, i) => `<w:headerReference w:type="${i ? 'first' : 'default'}" r:id="rIdH${i + 1}"/>`).join('')}${footers.map((_, i) => `<w:footerReference w:type="${i ? 'first' : 'default'}" r:id="rIdF${i + 1}"/>`).join('')}<w:pgSz w:w="11906" w:h="16838"/></w:sectPr>`;
  const parts: [string, string][] = [
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${spec.numbering ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' : ''}${spec.comments ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' : ''}${hf.map(n => `<Override PartName="/word/${n}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${n.startsWith('header') ? 'header' : 'footer'}+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${ODR}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `${XML}<Relationships xmlns="${REL}"><Relationship Id="rIdS" Type="${ODR}/styles" Target="styles.xml"/>${spec.numbering ? `<Relationship Id="rIdN" Type="${ODR}/numbering" Target="numbering.xml"/>` : ''}${spec.comments ? `<Relationship Id="rIdC" Type="${ODR}/comments" Target="comments.xml"/>` : ''}${headers.map((_, i) => `<Relationship Id="rIdH${i + 1}" Type="${ODR}/header" Target="header${i + 1}.xml"/>`).join('')}${footers.map((_, i) => `<Relationship Id="rIdF${i + 1}" Type="${ODR}/footer" Target="footer${i + 1}.xml"/>`).join('')}</Relationships>`],
    ['word/document.xml', `${XML}<w:document ${W_NS}><w:body>${spec.body}${sect}</w:body></w:document>`],
    ['word/styles.xml', STYLES],
  ];
  if (spec.numbering) parts.push(['word/numbering.xml', `${XML}<w:numbering ${W_NS}>${spec.numbering}</w:numbering>`]);
  if (spec.comments) parts.push(['word/comments.xml', `${XML}<w:comments ${W_NS}>${spec.comments.map(c => `<w:comment w:id="${c.id}" w:author="Made Up Reviewer" w:date="2026-12-01T10:00:00Z">${p(c.text)}</w:comment>`).join('')}</w:comments>`]);
  headers.forEach((t, i) => parts.push([`word/header${i + 1}.xml`, `${XML}<w:hdr ${W_NS}>${p(t)}</w:hdr>`]));
  footers.forEach((t, i) => parts.push([`word/footer${i + 1}.xml`, `${XML}<w:ftr ${W_NS}>${p(t)}</w:ftr>`]));
  return zipStored(parts);
}

/** A decimal list definition: abstract list `abstractId`, levels "%1." and "%1.%2". */
export const decimalList = (abstractId: number) =>
  `<w:abstractNum w:abstractNumId="${abstractId}"><w:multiLevelType w:val="multilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/></w:lvl></w:abstractNum>`;
/** A list instance; with `restartAt`, Word's "Restart at" on level 0. */
export const num = (numId: number, abstractId: number, restartAt?: number) =>
  `<w:num w:numId="${numId}"><w:abstractNumId w:val="${abstractId}"/>${restartAt !== undefined ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${restartAt}"/></w:lvlOverride>` : ''}</w:num>`;

// ---------- Excel ----------

export interface XlsxCell { ref: string; text?: string; number?: number; bool?: boolean; formula?: string; style?: number }
export interface XlsxSheet { name: string; state?: 'hidden' | 'veryHidden'; cells: XlsxCell[]; merges?: string[] }
export interface XlsxSpec {
  sheets: XlsxSheet[];
  /** Number formats by id, for custom ones (id 164 and up). */
  numFmts?: Record<number, string>;
  /** Cell styles (cellXfs), each a number format id; style 0 is General. */
  cellXfs?: number[];
  date1904?: boolean;
  /** A sheet's XML written whole, for sheets too large to describe cell by cell. */
  rawSheets?: Record<string, string>;
}

export function sheetXml(cells: XlsxCell[], merges: string[] = [], strings: string[] = []): string {
  const rows = new Map<number, XlsxCell[]>();
  for (const c of cells) {
    const n = Number(/\d+$/.exec(c.ref)![0]);
    rows.set(n, [...(rows.get(n) ?? []), c]);
  }
  const cell = (c: XlsxCell) => {
    const s = c.style ? ` s="${c.style}"` : '';
    const f = c.formula ? `<f>${esc(c.formula)}</f>` : '';
    if (c.text !== undefined) {
      let i = strings.indexOf(c.text);
      if (i < 0) { strings.push(c.text); i = strings.length - 1; }
      return `<c r="${c.ref}"${s} t="s">${f}<v>${i}</v></c>`;
    }
    if (c.bool !== undefined) return `<c r="${c.ref}"${s} t="b">${f}<v>${c.bool ? 1 : 0}</v></c>`;
    if (c.number !== undefined) return `<c r="${c.ref}"${s}>${f}<v>${c.number}</v></c>`;
    return `<c r="${c.ref}"${s}>${f}</c>`;
  };
  const body = [...rows.keys()].sort((a, b) => a - b).map(n => `<row r="${n}">${rows.get(n)!.map(cell).join('')}</row>`).join('');
  const m = merges.length ? `<mergeCells count="${merges.length}">${merges.map(x => `<mergeCell ref="${x}"/>`).join('')}</mergeCells>` : '';
  return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${ODR}"><sheetData>${body}</sheetData>${m}</worksheet>`;
}

export function xlsx(spec: XlsxSpec): Uint8Array {
  const strings: string[] = [];
  const sheets = spec.sheets.map(s => spec.rawSheets?.[s.name] ?? sheetXml(s.cells, s.merges, strings));
  const fmts = Object.entries(spec.numFmts ?? {});
  const xfs = spec.cellXfs ?? [0];
  return zipStored([
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${ODR}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${ODR}">${spec.date1904 ? '<workbookPr date1904="1"/>' : '<workbookPr/>'}<sheets>${spec.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${REL}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ODR}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdSS" Type="${ODR}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rIdSt" Type="${ODR}/styles" Target="styles.xml"/></Relationships>`],
    ...sheets.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, x] as [string, string]),
    ['xl/sharedStrings.xml', `${XML}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`],
    ['xl/styles.xml', `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fmts.length ? `<numFmts count="${fmts.length}">${fmts.map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${esc(code)}"/>`).join('')}</numFmts>` : ''}<fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.map(id => `<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0"${id ? ' applyNumberFormat="1"' : ''}/>`).join('')}</cellXfs></styleSheet>`],
  ]);
}

// ---------- PDF ----------

export interface PdfLine { x: number; y: number; text: string; size?: number }
export interface PdfField { name: string; label?: string; kind: 'text' | 'check'; value?: string; rect: [number, number, number, number] }
export interface PdfPage { lines?: PdfLine[]; /** A grey picture over the whole page, as a scanner writes it, and no text. */ scan?: boolean; fields?: PdfField[] }
export interface PdfSpec { pages: PdfPage[]; /** Protected with a password that is not empty, so it cannot be opened without it. */ password?: boolean }

const pdfString = (s: string) => `(${s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`;

export function pdf(spec: PdfSpec): Uint8Array {
  const objects: string[] = []; // objects[i] is object i + 1
  const add = (body: string) => { objects.push(body); return objects.length; };
  const catalog = add('');
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const pageIds: number[] = [];
  const fieldIds: number[] = [];
  for (const page of spec.pages) {
    let content = '';
    for (const l of page.lines ?? []) content += `BT /F1 ${l.size ?? 11} Tf ${l.x} ${l.y} Td ${pdfString(l.text)} Tj ET\n`;
    let resources = `<< /Font << /F1 ${font} 0 R >> >>`;
    if (page.scan) {
      const w = 8, h = 8;
      const img = add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${w * h} >>\nstream\n${'\x80'.repeat(w * h)}\nendstream`);
      resources = `<< /XObject << /Im1 ${img} 0 R >> >>`;
      content += 'q 595 0 0 842 0 0 cm /Im1 Do Q\n';
    }
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
    const pageId = add('');
    const annots: number[] = [];
    for (const f of page.fields ?? []) {
      const rect = f.rect.join(' ');
      const tu = f.label ? ` /TU ${pdfString(f.label)}` : '';
      const id = f.kind === 'text'
        ? add(`<< /Type /Annot /Subtype /Widget /FT /Tx /T ${pdfString(f.name)}${tu}${f.value !== undefined ? ` /V ${pdfString(f.value)}` : ''} /Rect [${rect}] /P ${pageId} 0 R /F 4 /DA (/Helv 10 Tf 0 g) >>`)
        : add(`<< /Type /Annot /Subtype /Widget /FT /Btn /T ${pdfString(f.name)}${tu} /V /${f.value === 'Yes' ? 'Yes' : 'Off'} /AS /${f.value === 'Yes' ? 'Yes' : 'Off'} /Rect [${rect}] /P ${pageId} 0 R /F 4 /MK << /CA (4) >> /AP << /N << /Yes ${add('<< /Length 0 >>\nstream\n\nendstream')} 0 R /Off ${add('<< /Length 0 >>\nstream\n\nendstream')} 0 R >> >> >>`);
      annots.push(id);
      fieldIds.push(id);
    }
    objects[pageId - 1] = `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources ${resources} /Contents ${stream} 0 R${annots.length ? ` /Annots [${annots.map(a => `${a} 0 R`).join(' ')}]` : ''} >>`;
    pageIds.push(pageId);
  }
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map(i => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R${fieldIds.length ? ` /AcroForm << /Fields [${fieldIds.map(i => `${i} 0 R`).join(' ')}] /DA (/Helv 10 Tf 0 g) >>` : ''} >>`;
  // A password: the standard security handler (revision 2), whose check of an empty password fails.
  const encrypt = spec.password ? add(`<< /Filter /Standard /V 1 /R 2 /O <${'4f'.repeat(32)}> /U <${'55'.repeat(32)}> /P -44 >>`) : 0;

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R${encrypt ? ` /Encrypt ${encrypt} 0 R /ID [<${'ab'.repeat(16)}> <${'ab'.repeat(16)}>]` : ''} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, ch => ch.charCodeAt(0) & 0xff);
}
