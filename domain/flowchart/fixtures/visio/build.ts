// MADE UP FOR AVALA OS: the Visio flowcharts the reader is tested with (overnight plan, round 2 of 10 to 11 December
// 2026, block 3). Every name and step is made up. Each file is built here from its description, the same way every
// time (no dates, stored ZIP entries), so the files in this folder can be checked against a fresh build:
//   node domain/flowchart/fixtures/visio/build.ts        writes the .vsdx files and prints their SHA-256
// The parts follow Visio's own layout of a .vsdx drawing: content types, relationships, the document, one or more
// pages with their shapes, cells, text and glue (Connects), and the masters of the stencils used.
import { createHash } from 'node:crypto';

export interface VisioShape { id: number; master: string; text?: string; x: number; y: number; w?: number; h?: number }
export interface VisioConnector { id: number; from: number; to: number; text?: string; master?: string }
export interface VisioSpec {
  name: string;
  /** Extra pages after the first, empty. */
  morePages?: number;
  shapes: VisioShape[];
  connectors: VisioConnector[];
  /** Connectors glued at one end only (begin), left loose. */
  loose?: VisioConnector[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML = '<?xml version="1.0" encoding="utf-8" standalone="yes"?>\r\n';

/** The masters the spec uses, numbered in the order they first appear. */
function mastersOf(spec: VisioSpec): string[] {
  const out: string[] = [];
  for (const m of [...spec.shapes.map(s => s.master), ...spec.connectors.map(c => c.master ?? 'Dynamic connector'), ...(spec.loose ?? []).map(c => c.master ?? 'Dynamic connector')]) if (m && !out.includes(m)) out.push(m);
  return out;
}

function pageXml(spec: VisioSpec, masters: string[]): string {
  const mid = (m: string) => String(masters.indexOf(m) + 2);
  const shape = (s: VisioShape) => {
    const master = s.master ? ` Master="${mid(s.master)}"` : '';
    const cells = [['PinX', s.x], ['PinY', s.y], ['Width', s.w ?? 1], ['Height', s.h ?? 0.75], ['LocPinX', (s.w ?? 1) / 2], ['LocPinY', (s.h ?? 0.75) / 2]]
      .map(([n, v]) => `<Cell N="${n}" V="${v}"/>`).join('');
    const text = s.text !== undefined ? `<Text><cp IX="0"/>${esc(s.text)}</Text>` : '';
    return `<Shape ID="${s.id}" NameU="${esc(s.master || 'Sheet')}.${s.id}" Type="Shape"${master}>${cells}${text}</Shape>`;
  };
  const connector = (c: VisioConnector) => {
    const m = c.master ?? 'Dynamic connector';
    const text = c.text ? `<Text><cp IX="0"/>${esc(c.text)}</Text>` : '';
    return `<Shape ID="${c.id}" NameU="${esc(m)}.${c.id}" Type="Shape" Master="${mid(m)}"><Cell N="BeginX" V="0"/><Cell N="BeginY" V="0"/><Cell N="EndX" V="1"/><Cell N="EndY" V="1"/>${text}</Shape>`;
  };
  const glue = [
    ...spec.connectors.flatMap(c => [`<Connect FromSheet="${c.id}" FromCell="BeginX" FromPart="9" ToSheet="${c.from}" ToCell="PinX" ToPart="3"/>`, `<Connect FromSheet="${c.id}" FromCell="EndX" FromPart="12" ToSheet="${c.to}" ToCell="PinX" ToPart="3"/>`]),
    ...(spec.loose ?? []).map(c => `<Connect FromSheet="${c.id}" FromCell="BeginX" FromPart="9" ToSheet="${c.from}" ToCell="PinX" ToPart="3"/>`),
  ];
  return `${XML}<PageContents ${NS}><Shapes>${spec.shapes.map(shape).join('')}${[...spec.connectors, ...(spec.loose ?? [])].map(connector).join('')}</Shapes><Connects>${glue.join('')}</Connects></PageContents>`;
}

/** The parts of the drawing, in a fixed order. */
export function vsdxParts(spec: VisioSpec): [string, string][] {
  const masters = mastersOf(spec);
  const pages = 1 + (spec.morePages ?? 0);
  const pageNames = Array.from({ length: pages }, (_, i) => `page${i + 1}.xml`);
  return [
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/><Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>${pageNames.map(p => `<Override PartName="/visio/pages/${p}" ContentType="application/vnd.ms-visio.page+xml"/>`).join('')}<Override PartName="/visio/masters/masters.xml" ContentType="application/vnd.ms-visio.masters+xml"/>${masters.map((_, i) => `<Override PartName="/visio/masters/master${i + 1}.xml" ContentType="application/vnd.ms-visio.master+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/document" Target="visio/document.xml"/></Relationships>`],
    ['visio/document.xml', `${XML}<VisioDocument ${NS}><DocumentSettings/></VisioDocument>`],
    ['visio/_rels/document.xml.rels', `${XML}<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/masters" Target="masters/masters.xml"/><Relationship Id="rId2" Type="http://schemas.microsoft.com/visio/2010/relationships/pages" Target="pages/pages.xml"/></Relationships>`],
    ['visio/pages/pages.xml', `${XML}<Pages ${NS}>${pageNames.map((_, i) => `<Page ID="${i}" NameU="Page-${i + 1}" Name="Page-${i + 1}"><PageSheet/><Rel r:id="rId${i + 1}"/></Page>`).join('')}</Pages>`],
    ['visio/pages/_rels/pages.xml.rels', `${XML}<Relationships xmlns="${REL}">${pageNames.map((p, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.microsoft.com/visio/2010/relationships/page" Target="${p}"/>`).join('')}</Relationships>`],
    ['visio/pages/page1.xml', pageXml(spec, masters)],
    ...pageNames.slice(1).map(p => [`visio/pages/${p}`, `${XML}<PageContents ${NS}><Shapes/></PageContents>`] as [string, string]),
    ['visio/masters/masters.xml', `${XML}<Masters ${NS}>${masters.map((m, i) => `<Master ID="${i + 2}" NameU="${esc(m)}" Name="${esc(m)}"><PageSheet/><Rel r:id="rId${i + 1}"/></Master>`).join('')}</Masters>`],
    ['visio/masters/_rels/masters.xml.rels', `${XML}<Relationships xmlns="${REL}">${masters.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.microsoft.com/visio/2010/relationships/master" Target="master${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...masters.map((_, i) => [`visio/masters/master${i + 1}.xml`, `${XML}<MasterContents ${NS}><Shapes/></MasterContents>`] as [string, string]),
  ];
}

// --- A ZIP of stored entries, the same bytes every time. ---
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zipStored(parts: [string, string][]): Uint8Array {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of parts) {
    const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(10, 0x00210000, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint32(12, 0x00210000, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, offset, true);
    local.push(new Uint8Array(h.buffer), n, d);
    central.push(new Uint8Array(c.buffer), n);
    offset += 30 + n.length + d.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, parts.length, true); e.setUint16(10, parts.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  const all = [...local, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const a of all) { out.set(a, at); at += a.length; }
  return out;
}

export const vsdx = (spec: VisioSpec) => zipStored(vsdxParts(spec));

// --- The fixtures. Made up for Avala OS. ---

/** A plain flow: start, two steps, end; no lanes. */
export const PLAIN: VisioSpec = {
  name: 'plain',
  shapes: [
    { id: 1, master: 'Start/End', text: 'Badge request received', x: 1, y: 8 },
    { id: 2, master: 'Process', text: 'Check the visitor details', x: 3, y: 8 },
    { id: 3, master: 'Process', text: 'Print the visitor badge', x: 5, y: 8 },
    { id: 4, master: 'Start/End', text: 'Badge handed over', x: 7, y: 8 },
  ],
  connectors: [{ id: 10, from: 1, to: 2 }, { id: 11, from: 2, to: 3 }, { id: 12, from: 3, to: 4 }],
};

/** A cross-functional flowchart with three bands, a frame with the title, and steps in each band. */
export const CROSS_FUNCTIONAL: VisioSpec = {
  name: 'cross-functional',
  shapes: [
    { id: 1, master: 'CFF Container', text: 'Made-up visitor badges, as it is today', x: 5, y: 6, w: 10, h: 7.5 },
    { id: 2, master: 'Swimlane', text: 'Host', x: 5, y: 8.5, w: 10, h: 2.5 },
    { id: 3, master: 'Swimlane', text: 'Reception', x: 5, y: 6, w: 10, h: 2.5 },
    { id: 4, master: 'Swimlane', text: 'Security office', x: 5, y: 3.5, w: 10, h: 2.5 },
    { id: 5, master: 'Start/End', text: 'Visit booked', x: 1.5, y: 8.5 },
    { id: 6, master: 'Process', text: 'Send the visitor details', x: 3.5, y: 8.5 },
    { id: 7, master: 'Process', text: 'Check the visitor in', x: 5.5, y: 6 },
    { id: 8, master: 'Process', text: 'Approve the site access', x: 7.5, y: 3.5 },
    { id: 9, master: 'Start/End', text: 'Visitor on site', x: 9, y: 6 },
  ],
  connectors: [{ id: 20, from: 5, to: 6 }, { id: 21, from: 6, to: 7 }, { id: 22, from: 7, to: 8 }, { id: 23, from: 8, to: 9 }],
};

/** A decision with labelled paths; also a shape from another stencil, a note, a loose connector and a second page,
 *  which the reader leaves out and names. */
export const DECISION: VisioSpec = {
  name: 'decision',
  morePages: 1,
  shapes: [
    { id: 1, master: 'Start/End', text: 'Badge request received', x: 1, y: 8 },
    { id: 2, master: 'Process', text: 'Look up the visitor', x: 3, y: 8 },
    { id: 3, master: 'Decision', text: 'Visited before?', x: 5, y: 8 },
    { id: 4, master: 'Process', text: 'Reprint the old badge', x: 7, y: 9 },
    { id: 5, master: 'Subprocess', text: 'Register a new visitor', x: 7, y: 7 },
    { id: 6, master: 'Start/End', text: 'Badge ready', x: 9, y: 8 },
    { id: 7, master: 'Database', text: 'Visitor register', x: 3, y: 6 },
    { id: 8, master: '', text: 'Note: made up for Avala OS', x: 1, y: 6 },
  ],
  connectors: [
    { id: 20, from: 1, to: 2 }, { id: 21, from: 2, to: 3 },
    { id: 22, from: 3, to: 4, text: 'Yes' }, { id: 23, from: 3, to: 5, text: 'No' },
    { id: 24, from: 4, to: 6 }, { id: 25, from: 5, to: 6 },
    { id: 26, from: 2, to: 7, text: 'Read' },
  ],
  loose: [{ id: 27, from: 6, to: 6, text: 'Later' }],
};

/** A Visio drawing that is not a flowchart: boxes from a general stencil only. */
export const NOT_A_FLOWCHART: VisioSpec = {
  name: 'not-a-flowchart',
  shapes: [{ id: 1, master: 'Rectangle', text: 'Floor plan, reception', x: 2, y: 2 }, { id: 2, master: 'Rectangle', text: 'Floor plan, lobby', x: 4, y: 2 }],
  connectors: [],
};

export const FIXTURES: VisioSpec[] = [PLAIN, CROSS_FUNCTIONAL, DECISION, NOT_A_FLOWCHART];

/** A damaged copy of the cross-functional file: its last third cut off, so its directory is gone. */
export const damaged = (bytes: Uint8Array) => bytes.slice(0, Math.floor(bytes.length * 2 / 3));

export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

if (import.meta.url === `file://${process.argv[1]}`) {
  const { writeFileSync } = await import('node:fs');
  const dir = new URL('./', import.meta.url);
  const files: [string, Uint8Array][] = [...FIXTURES.map(f => [`${f.name}.vsdx`, vsdx(f)] as [string, Uint8Array]), ['damaged.vsdx', damaged(vsdx(CROSS_FUNCTIONAL))]];
  for (const [name, bytes] of files) { writeFileSync(new URL(name, dir), bytes); console.log(`${sha256(bytes)}  ${name}`); }
}
