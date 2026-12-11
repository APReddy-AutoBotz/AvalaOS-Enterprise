// A Visio flowchart (.vsdx) read into the same graph the draw.io and BPMN readers give (overnight plan, round 2 of
// 10 to 11 December 2026, block 3), so it then goes through the same reading as a draw.io file (`graphToSegments`).
// A .vsdx file is a ZIP of XML parts, opened with the same reader as Word files (`openZip`): no library.
//
// What is read, from the first page: the shapes of Visio's flowchart stencils by their master's name (Process,
// Decision, Start/End and the like), each with its text; connectors with their text, from the page's glue (Connects);
// and the bands of a cross-functional flowchart (Swimlane, Functional band) as lanes, a shape belonging to the band
// its centre lies in. Anything else is left out and named in plain words in the warnings the Sources stage shows,
// never guessed. A file with no flowchart shape says so. Pure: bytes in, a graph or a plain reason out.
import { attr, openZip, xmlUnescape } from '../ingest/zip.ts';
import { classifyEvents, tidy, type FlowGraph, type FlowNode, type FlowNodeKind } from './graph.ts';

/** What a reading gives: the graph, or why the file is not read as a flowchart. */
// Both variants name every field, so narrowing on `ok` works without strictNullChecks (as `IngestResult` does).
export type VisioReading =
  | { ok: true; graph: FlowGraph; reason?: undefined; message?: undefined }
  | { ok: false; reason: 'not_visio' | 'not_flowchart' | 'damaged'; message: string; graph?: undefined };

export const VISIO_WORDS = {
  notVisio: 'This file is not a Visio drawing (.vsdx). Open it in Visio and save it as a Visio drawing, or export the diagram as draw.io, BPMN or PNG.',
  damaged: 'This Visio file could not be opened: it may be damaged. Open it in Visio, save it again as a Visio drawing (.vsdx), and upload that.',
  notFlowchart: 'This Visio file has no flowchart shapes on its first page (Process, Decision, Start/End), so it was not read as a flowchart.',
  oldFormat: "Visio's older format (.vsd) is not read. Open it in Visio and save it as a Visio drawing (.vsdx), or export it as draw.io, BPMN or PNG.",
  pages: (n: number) => `The file has ${n} pages; only the first was read.`,
  leftOut: (text: string, master: string) => (text ? `Left out: "${text}", a Visio "${master}" shape, which is not a flowchart step.` : `Left out: a Visio "${master}" shape with no text, which is not a flowchart step.`),
  leftOutPlain: (text: string) => `Left out: "${text}", text or a shape from no flowchart stencil.`,
  leftOutMore: (n: number) => `${n} more shapes were left out in the same way.`,
  leftOutEmpty: (n: number) => (n === 1 ? 'A shape with no text and from no flowchart stencil was left out.' : `${n} shapes with no text and from no flowchart stencil were left out.`),
  connectorToLeftOut: (text: string) => (text ? `Left out: the connector "${text}", which joins a shape that was left out.` : 'Left out: a connector that joins a shape that was left out.'),
  connectorLoose: (text: string) => (text ? `Left out: the connector "${text}", which is not attached to a shape at both ends.` : 'Left out: a connector that is not attached to a shape at both ends.'),
  laneNoPlace: (name: string) => `The lane "${name}" has no size in the file, so no shape could be placed in it.`,
} as const;

/** Flowchart stencils' masters by their universal name, lower case, without Visio's ".12" suffix. */
const STEP: Record<string, FlowNodeKind | 'event'> = {
  process: 'task', 'alternate process': 'task', 'manual operation': 'task', preparation: 'task',
  subprocess: 'subprocess', 'predefined process': 'subprocess',
  decision: 'gateway',
  'start/end': 'event', terminator: 'event', start: 'event', end: 'event',
};
const CONNECTOR = new Set(['dynamic connector', 'connector', 'line-curve connector', 'straight connector', 'curved connector', 'flowchart connector']);
const LANE = new Set(['swimlane', 'swimlane (vertical)', 'functional band', 'swimlane list']);
/** The frame and parts of a cross-functional flowchart: layout, read for the title only. */
const FRAME = new Set(['cff container', 'separator', 'phase', 'title', 'page title', 'cross-functional flowchart']);

const MAX_NAMED = 10;

// --- A small XML tree: Visio's parts are well-formed XML with a default namespace. ---
interface El { name: string; attrs: string; children: El[]; text: string[] }

function parseXml(xml: string): El {
  const root: El = { name: '#root', attrs: '', children: [], text: [] };
  const stack: El[] = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of xml.matchAll(re)) {
    const top = stack[stack.length - 1]!;
    if (m[1] !== undefined) { top.text.push(m[1]); continue; }
    if (m[6] !== undefined) { top.text.push(xmlUnescape(m[6])); continue; }
    if (!m[3]) continue; // a comment or a declaration
    const name = m[3].split(':').pop()!;
    if (m[2] === '/') { if (stack.length > 1 && top.name === name) stack.pop(); continue; }
    const el: El = { name, attrs: m[4] ?? '', children: [], text: [] };
    top.children.push(el);
    if (m[5] !== '/') stack.push(el);
  }
  return root;
}
const kids = (el: El, name: string) => el.children.filter(c => c.name === name);
const kid = (el: El, name: string) => el.children.find(c => c.name === name);
const at = (el: El, name: string) => attr(` ${el.attrs}`, name);
/** All the text inside an element, its own and its children's (a Text element's fields and runs). */
const allText = (el: El): string => el.text.join('') + el.children.map(allText).join('');
const plain = (s: string) => s.replace(/[\u2028\u2029\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();

function cell(shape: El, n: string): number | null {
  const c = kids(shape, 'Cell').find(x => at(x, 'N') === n);
  const v = c ? Number(at(c, 'V')) : NaN;
  return Number.isFinite(v) ? v : null;
}

/** The targets of a part's relationships, by id, relative to the part's own folder. */
async function rels(zip: ReturnType<typeof openZip>, part: string): Promise<Map<string, string>> {
  const dir = part.slice(0, part.lastIndexOf('/') + 1);
  const file = `${dir}_rels/${part.slice(dir.length)}.rels`;
  const xml = await zip.readText(file);
  const out = new Map<string, string>();
  if (!xml) return out;
  for (const m of xml.matchAll(/<Relationship\b([^>]*)>/g)) {
    const id = attr(` ${m[1]}`, 'Id'), target = attr(` ${m[1]}`, 'Target');
    if (id && target) out.set(id, target.startsWith('/') ? target.slice(1) : dir + target);
  }
  return out;
}

const masterKey = (name: string) => name.toLowerCase().replace(/\.\d+$/, '').trim();

/** Reads a .vsdx file's first page as a flowchart. Never throws. */
export async function parseVsdx(bytes: Uint8Array): Promise<VisioReading> {
  let zip: ReturnType<typeof openZip>;
  try { zip = openZip(bytes); } catch { return { ok: false, reason: 'damaged', message: VISIO_WORDS.damaged }; }
  if (!zip.names.includes('visio/document.xml') && !zip.names.some(n => n.startsWith('visio/pages/'))) return { ok: false, reason: 'not_visio', message: VISIO_WORDS.notVisio };
  try {
    const pagesXml = await zip.readText('visio/pages/pages.xml');
    if (!pagesXml) return { ok: false, reason: 'damaged', message: VISIO_WORDS.damaged };
    const pages = kids(kid(parseXml(pagesXml), 'Pages') ?? { name: '', attrs: '', children: [], text: [] }, 'Page')
      .filter(p => at(p, 'Background') !== '1');
    if (!pages.length) return { ok: false, reason: 'not_flowchart', message: VISIO_WORDS.notFlowchart };
    const pageRels = await rels(zip, 'visio/pages/pages.xml');
    const relId = (el: El) => { const r = kid(el, 'Rel'); return r ? attr(` ${r.attrs}`, 'id') : undefined; };
    const pagePart = pageRels.get(relId(pages[0]!) ?? '') ?? 'visio/pages/page1.xml';
    const pageXml = await zip.readText(pagePart);
    if (!pageXml) return { ok: false, reason: 'damaged', message: VISIO_WORDS.damaged };

    // The masters' universal names, by id.
    const masters = new Map<string, string>();
    const mastersXml = await zip.readText('visio/masters/masters.xml');
    if (mastersXml) for (const m of kids(kid(parseXml(mastersXml), 'Masters') ?? { name: '', attrs: '', children: [], text: [] }, 'Master')) {
      const id = at(m, 'ID'), name = at(m, 'NameU') ?? at(m, 'Name');
      if (id && name) masters.set(id, name.replace(/\.\d+$/, ''));
    }

    const graph: FlowGraph = { lanes: [], nodes: [], edges: [], warnings: [] };
    if (pages.length > 1) graph.warnings.push(VISIO_WORDS.pages(pages.length));
    const contents = kid(parseXml(pageXml), 'PageContents');
    const shapes = kids(kid(contents ?? { name: '', attrs: '', children: [], text: [] }, 'Shapes') ?? { name: '', attrs: '', children: [], text: [] }, 'Shape');

    const textOf = (s: El): string => {
      const t = kid(s, 'Text');
      if (t) return plain(allText(t));
      // A band's or a frame's label is often held by a part inside it (its heading).
      const inner = kid(s, 'Shapes');
      if (inner) for (const c of kids(inner, 'Shape')) { const x = textOf(c); if (x) return x; }
      return '';
    };
    // A shape's stencil is its master; a shape drawn by hand has none (its own name, "Sheet.8", says nothing).
    const masterOf = (s: El) => { const id = at(s, 'Master'); return (id && masters.get(id)) || ''; };
    const isOneD = (s: El) => cell(s, 'BeginX') !== null && cell(s, 'EndX') !== null;

    interface Box { id: string; name: string; left: number; right: number; bottom: number; top: number }
    const boxes: Box[] = [];
    const lanesWithoutSize: string[] = [];
    const events = new Set<string>();
    const connectors = new Map<string, string>();
    const leftOut: string[] = [];
    const place = new Map<string, { x: number; y: number }>();

    for (const s of shapes) {
      const id = at(s, 'ID');
      if (!id) continue;
      const master = masterOf(s);
      const key = masterKey(master);
      const text = textOf(s);
      if (CONNECTOR.has(key) || (!STEP[key] && !LANE.has(key) && isOneD(s))) { connectors.set(id, text); continue; }
      if (LANE.has(key)) {
        const name = text || `Lane ${graph.lanes.length + 1}`;
        graph.lanes.push({ id, name });
        const px = cell(s, 'PinX'), py = cell(s, 'PinY'), w = cell(s, 'Width'), h = cell(s, 'Height');
        if (px === null || py === null || w === null || h === null) { lanesWithoutSize.push(name); continue; }
        const lx = cell(s, 'LocPinX') ?? w / 2, ly = cell(s, 'LocPinY') ?? h / 2;
        boxes.push({ id, name, left: px - lx, right: px - lx + w, bottom: py - ly, top: py - ly + h });
        continue;
      }
      if (FRAME.has(key)) { if (!graph.title && text && (key === 'cff container' || key === 'title' || key === 'page title')) graph.title = text; continue; }
      const kind = STEP[key];
      if (!kind) {
        leftOut.push(master ? VISIO_WORDS.leftOut(text, master) : text ? VISIO_WORDS.leftOutPlain(text) : '');
        continue;
      }
      const node: FlowNode = { id, kind: kind === 'event' ? 'task' : kind, label: text };
      if (kind === 'event') events.add(id);
      graph.nodes.push(node);
      const px = cell(s, 'PinX'), py = cell(s, 'PinY');
      if (px !== null && py !== null) place.set(id, { x: px, y: py });
    }

    // A shape belongs to the band its centre lies in; bands are listed top to bottom, or left to right when upright.
    const upright = boxes.length > 0 && boxes.every(b => b.top - b.bottom > b.right - b.left);
    const order = new Map(boxes.map(b => [b.id, upright ? b.left : -b.top]));
    graph.lanes.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
    for (const n of graph.nodes) {
      const p = place.get(n.id);
      if (!p) continue;
      const lane = boxes.find(b => p.x >= b.left && p.x <= b.right && p.y >= b.bottom && p.y <= b.top);
      if (lane) n.laneId = lane.id;
    }
    for (const name of lanesWithoutSize) graph.warnings.push(VISIO_WORDS.laneNoPlace(name));

    // Connectors from the page's glue: where each one begins and ends.
    const ends = new Map<string, { from?: string; to?: string }>();
    for (const c of kids(kid(contents ?? { name: '', attrs: '', children: [], text: [] }, 'Connects') ?? { name: '', attrs: '', children: [], text: [] }, 'Connect')) {
      const from = at(c, 'FromSheet'), to = at(c, 'ToSheet'), which = at(c, 'FromCell');
      if (!from || !to || !connectors.has(from)) continue;
      const e = ends.get(from) ?? {};
      if (which === 'BeginX') e.from = to; else if (which === 'EndX') e.to = to;
      ends.set(from, e);
    }
    const nodeIds = new Set(graph.nodes.map(n => n.id));
    for (const [id, text] of connectors) {
      const e = ends.get(id);
      if (!e?.from || !e.to || e.from === e.to) { leftOut.push(VISIO_WORDS.connectorLoose(text)); continue; }
      if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) { leftOut.push(VISIO_WORDS.connectorToLeftOut(text)); continue; }
      graph.edges.push({ id, from: e.from, to: e.to, ...(text ? { label: text } : {}) });
    }

    const named = leftOut.filter(Boolean);
    const unnamed = leftOut.length - named.length;
    graph.warnings.push(...named.slice(0, MAX_NAMED));
    if (named.length > MAX_NAMED) graph.warnings.push(VISIO_WORDS.leftOutMore(named.length - MAX_NAMED));
    if (unnamed) graph.warnings.push(VISIO_WORDS.leftOutEmpty(unnamed));

    tidy(graph);
    classifyEvents(graph, events);
    if (!graph.nodes.length) return { ok: false, reason: 'not_flowchart', message: VISIO_WORDS.notFlowchart };
    return { ok: true, graph };
  } catch {
    // A damaged entry (ZipError) or anything else unreadable: never a half-read flowchart.
    return { ok: false, reason: 'damaged', message: VISIO_WORDS.damaged };
  }
}
