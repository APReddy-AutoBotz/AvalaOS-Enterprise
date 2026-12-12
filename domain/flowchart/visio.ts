// A Visio flowchart (.vsdx) read into the same graph the draw.io and BPMN readers give (overnight plan, round 2 of
// 10 to 11 December 2026, block 3), so it then goes through the same reading as a draw.io file (`graphToSegments`).
// A .vsdx file is a ZIP of XML parts, opened with the same reader as Word files (`openZip`): no library.
//
// What is read, from the first page: the shapes of Visio's flowchart stencils by their master's name (Process,
// Decision, Start/End and the like), each with its text; connectors with their text, from the page's glue (Connects);
// and the bands of a cross-functional flowchart (Swimlane, Functional band) as lanes, a shape belonging to the band
// its centre lies in. Anything else is left out and named in plain words in the warnings the Sources stage shows,
// never guessed. A file with no flowchart shape says so. Pure: bytes in, a graph or a plain reason out.
//
// Awkward files (night of 11 to 12 December 2026, block 3): shapes inside groups and inside the frame are read where
// they lie, through their group's position, turn and flip; a band turned on the page holds what lies inside it as
// turned; a step with no text of its own takes its master's; a flow that continues on another page, a link, macros
// and a box lying behind steps are said in plain words. None of it is guessed: where the file does not say, nothing
// is read (a connector merely lying near a shape stays unread, as before).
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
  pages: (n: number, name: string) => (name ? `The file has ${n} pages; only the first, "${name}", was read.` : `The file has ${n} pages; only the first was read.`),
  leftOut: (text: string, master: string) => (text ? `Left out: "${text}", a Visio "${master}" shape, which is not a flowchart step.` : `Left out: a Visio "${master}" shape with no text, which is not a flowchart step.`),
  leftOutPlain: (text: string) => `Left out: "${text}", text or a shape from no flowchart stencil.`,
  leftOutMore: (n: number) => `${n} more shapes were left out in the same way.`,
  leftOutEmpty: (n: number) => (n === 1 ? 'A shape with no text and from no flowchart stencil was left out.' : `${n} shapes with no text and from no flowchart stencil were left out.`),
  connectorToLeftOut: (text: string) => (text ? `Left out: the connector "${text}", which joins a shape that was left out.` : 'Left out: a connector that joins a shape that was left out.'),
  connectorLoose: (text: string) => (text ? `Left out: the connector "${text}", which is not attached to a shape at both ends.` : 'Left out: a connector that is not attached to a shape at both ends.'),
  laneNoPlace: (name: string) => `The lane "${name}" has no size in the file, so no shape could be placed in it.`,
  offPage: (text: string) => (text ? `The flow continues on another page at "${text}" (an off-page reference); only this page was read.` : 'The flow continues on another page (an off-page reference); only this page was read.'),
  link: (text: string) => (text ? `The step "${text}" links to a page or a file, which was not opened.` : 'A step links to a page or a file, which was not opened.'),
  macros: 'The file holds macros; they were neither run nor read.',
  behindSteps: (text: string, master: string, n: number) => `Left out: "${text}", a ${master ? `Visio "${master}" shape` : 'shape from no flowchart stencil'} lying behind ${n === 1 ? 'a step' : `${n} steps`}. If it marks a lane, draw it with Visio's Swimlane shape and it is read as one.`,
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
const OFF_PAGE = 'off-page reference';
const FRAME = new Set(['cff container', 'separator', 'phase', 'title', 'page title', 'cross-functional flowchart']);

const MAX_NAMED = 10;
const NONE: El = { name: '', attrs: '', children: [], text: [] };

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

// --- Where a shape lies on the page: Visio gives each shape's pin in its group's own coordinates, with the group's
// turn (Angle, in radians) and flips about its local pin. A matrix [a, b, c, d, e, f] maps x, y to
// a·x + c·y + e, b·x + d·y + f. ---
type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const apply = (m: Matrix, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
function inverse(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return null;
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}
/** A shape's own coordinates (origin at its lower left) into its group's, or null when its pin or size is missing. */
function local(shape: El): Matrix | null {
  const px = cell(shape, 'PinX'), py = cell(shape, 'PinY');
  if (px === null || py === null) return null;
  const w = cell(shape, 'Width') ?? 0, h = cell(shape, 'Height') ?? 0;
  const lx = cell(shape, 'LocPinX') ?? w / 2, ly = cell(shape, 'LocPinY') ?? h / 2;
  const t = cell(shape, 'Angle') ?? 0, fx = cell(shape, 'FlipX') === 1 ? -1 : 1, fy = cell(shape, 'FlipY') === 1 ? -1 : 1;
  const a = Math.cos(t) * fx, b = Math.sin(t) * fx, c = -Math.sin(t) * fy, d = Math.cos(t) * fy;
  return [a, b, c, d, px - (a * lx + c * ly), py - (b * lx + d * ly)];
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
    const pages = kids(kid(parseXml(pagesXml), 'Pages') ?? NONE, 'Page')
      .filter(p => at(p, 'Background') !== '1');
    if (!pages.length) return { ok: false, reason: 'not_flowchart', message: VISIO_WORDS.notFlowchart };
    const pageRels = await rels(zip, 'visio/pages/pages.xml');
    const relId = (el: El) => { const r = kid(el, 'Rel'); return r ? attr(` ${r.attrs}`, 'id') : undefined; };
    const pagePart = pageRels.get(relId(pages[0]!) ?? '') ?? 'visio/pages/page1.xml';
    const pageXml = await zip.readText(pagePart);
    if (!pageXml) return { ok: false, reason: 'damaged', message: VISIO_WORDS.damaged };

    // The masters' universal names, by id, and the text a master gives a shape that has none of its own.
    const masters = new Map<string, string>();
    const masterText = new Map<string, string>();
    const mastersXml = await zip.readText('visio/masters/masters.xml');
    if (mastersXml) {
      const masterRels = await rels(zip, 'visio/masters/masters.xml');
      for (const m of kids(kid(parseXml(mastersXml), 'Masters') ?? NONE, 'Master')) {
        const id = at(m, 'ID'), name = at(m, 'NameU') ?? at(m, 'Name');
        if (!id) continue;
        if (name) masters.set(id, name.replace(/\.\d+$/, ''));
        const part = masterRels.get(relId(m) ?? '');
        const xml = part ? await zip.readText(part) : null;
        const first = xml ? kids(kid(kid(parseXml(xml), 'MasterContents') ?? NONE, 'Shapes') ?? NONE, 'Shape')[0] : undefined;
        const t = first ? kid(first, 'Text') : undefined;
        if (t) masterText.set(id, plain(allText(t)));
      }
    }

    const graph: FlowGraph = { lanes: [], nodes: [], edges: [], warnings: [] };
    if (pages.length > 1) graph.warnings.push(VISIO_WORDS.pages(pages.length, at(pages[0]!, 'NameU') ?? at(pages[0]!, 'Name') ?? ''));
    if (zip.names.some(n => /(^|\/)vbaProject\.bin$/i.test(n))) graph.warnings.push(VISIO_WORDS.macros);
    const contents = kid(parseXml(pageXml), 'PageContents');

    const ownText = (s: El) => { const t = kid(s, 'Text'); return t ? plain(allText(t)) : null; };
    const textOf = (s: El): string => {
      const own = ownText(s);
      if (own !== null) return own;
      const fromMaster = masterText.get(at(s, 'Master') ?? '');
      if (fromMaster) return fromMaster;
      // A band's or a frame's label is often held by a part inside it (its heading).
      const inner = kid(s, 'Shapes');
      if (inner) for (const c of kids(inner, 'Shape')) { const x = textOf(c); if (x) return x; }
      return '';
    };
    // A shape's stencil is its master; a shape drawn by hand has none (its own name, "Sheet.8", says nothing).
    const masterOf = (s: El) => { const id = at(s, 'Master'); return (id && masters.get(id)) || ''; };
    const isOneD = (s: El) => cell(s, 'BeginX') !== null && cell(s, 'EndX') !== null;
    const hasLink = (s: El) => kids(s, 'Section').some(x => at(x, 'N') === 'Hyperlink' && kids(x, 'Row').some(r => kids(r, 'Cell').some(c => (at(c, 'N') === 'Address' || at(c, 'N') === 'SubAddress') && !!at(c, 'V'))));

    /** A rectangle on the page, in its own coordinates: what lies inside it is found by turning the point back. */
    interface Box { id: string; back: Matrix; w: number; h: number; centre: { x: number; y: number }; wide: number; tall: number }
    const boxOf = (id: string, s: El, parent: Matrix | null): Box | null => {
      const own = local(s), w = cell(s, 'Width'), h = cell(s, 'Height');
      if (!parent || !own || w === null || h === null || w <= 0 || h <= 0) return null;
      const m = times(parent, own), back = inverse(m);
      if (!back) return null;
      const corners = [apply(m, 0, 0), apply(m, w, 0), apply(m, 0, h), apply(m, w, h)];
      const xs = corners.map(c => c.x), ys = corners.map(c => c.y);
      return { id, back, w, h, centre: apply(m, w / 2, h / 2), wide: Math.max(...xs) - Math.min(...xs), tall: Math.max(...ys) - Math.min(...ys) };
    };
    const EPS = 1e-9;
    const inside = (b: Box, p: { x: number; y: number }) => { const q = apply(b.back, p.x, p.y); return q.x >= -EPS && q.x <= b.w + EPS && q.y >= -EPS && q.y <= b.h + EPS; };

    const boxes: Box[] = [];
    const lanesWithoutSize: string[] = [];
    const events = new Set<string>();
    const connectors = new Map<string, string>();
    /** What is left out, in the order met; a box lying behind steps is named as such once every step is placed. */
    const leftOut: (string | { text: string; master: string; box: Box })[] = [];
    const place = new Map<string, { x: number; y: number }>();

    /** The shapes of one level: the page's, a group's or the frame's, with where that level lies on the page. */
    const visit = (level: El | undefined, parent: Matrix | null, inFrame: boolean) => {
      for (const s of kids(level ?? NONE, 'Shape')) {
        const id = at(s, 'ID');
        if (!id) continue;
        const master = masterOf(s);
        const key = masterKey(master);
        const inner = kid(s, 'Shapes');
        const here = parent && local(s) ? times(parent, local(s)!) : null;
        if (CONNECTOR.has(key) || (!STEP[key] && !LANE.has(key) && isOneD(s))) { connectors.set(id, textOf(s)); continue; }
        if (LANE.has(key)) {
          const name = textOf(s) || `Lane ${graph.lanes.length + 1}`;
          graph.lanes.push({ id, name });
          const box = boxOf(id, s, parent);
          if (box) boxes.push(box); else lanesWithoutSize.push(name);
          continue;
        }
        if (FRAME.has(key)) {
          const text = ownText(s) ?? (inner ? '' : textOf(s));
          if (!graph.title && text && (key === 'cff container' || key === 'title' || key === 'page title')) graph.title = text;
          // The frame of a cross-functional flowchart may hold its bands and steps: read them where they lie.
          if (inner) visit(inner, here, true);
          continue;
        }
        if (key === OFF_PAGE) { graph.warnings.push(VISIO_WORDS.offPage(textOf(s))); continue; }
        const kind = STEP[key];
        if (!kind) {
          // A group drawn by hand (no stencil): what is inside it is read where it lies; its own text, if any, is named.
          if (inner && !master) {
            const own = ownText(s);
            if (own) leftOut.push(VISIO_WORDS.leftOutPlain(own));
            visit(inner, here, inFrame);
            continue;
          }
          const text = textOf(s);
          // The parts of a frame (its headings and dividers) are layout: left out without a word unless they hold text.
          if (inFrame && !master && !text) continue;
          const box = text ? boxOf(id, s, parent) : null;
          leftOut.push(box ? { text, master, box } : master ? VISIO_WORDS.leftOut(text, master) : text ? VISIO_WORDS.leftOutPlain(text) : '');
          continue;
        }
        const text = textOf(s);
        const node: FlowNode = { id, kind: kind === 'event' ? 'task' : kind, label: text };
        if (kind === 'event') events.add(id);
        graph.nodes.push(node);
        if (hasLink(s)) graph.warnings.push(VISIO_WORDS.link(text));
        const px = cell(s, 'PinX'), py = cell(s, 'PinY');
        if (parent && px !== null && py !== null) place.set(id, apply(parent, px, py));
      }
    };
    visit(kid(contents ?? NONE, 'Shapes'), IDENTITY, false);

    // A shape belongs to the band its centre lies in; bands are listed top to bottom, or left to right when upright
    // (taller than wide as they lie on the page, turned or not).
    const upright = boxes.length > 0 && boxes.every(b => b.tall > b.wide);
    const order = new Map(boxes.map(b => [b.id, upright ? b.centre.x : -b.centre.y]));
    graph.lanes.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
    for (const n of graph.nodes) {
      const p = place.get(n.id);
      if (!p) continue;
      const lane = boxes.find(b => inside(b, p));
      if (lane) n.laneId = lane.id;
    }
    for (const name of lanesWithoutSize) graph.warnings.push(VISIO_WORDS.laneNoPlace(name));
    const words = leftOut.map(x => {
      if (typeof x === 'string') return x;
      const behind = [...place.values()].filter(p => inside(x.box, p)).length;
      return behind ? VISIO_WORDS.behindSteps(x.text, x.master, behind) : x.master ? VISIO_WORDS.leftOut(x.text, x.master) : VISIO_WORDS.leftOutPlain(x.text);
    });

    // Connectors from the page's glue: where each one begins and ends.
    const ends = new Map<string, { from?: string; to?: string }>();
    for (const c of kids(kid(contents ?? NONE, 'Connects') ?? NONE, 'Connect')) {
      const from = at(c, 'FromSheet'), to = at(c, 'ToSheet'), which = at(c, 'FromCell');
      if (!from || !to || !connectors.has(from)) continue;
      const e = ends.get(from) ?? {};
      if (which === 'BeginX') e.from = to; else if (which === 'EndX') e.to = to;
      ends.set(from, e);
    }
    const nodeIds = new Set(graph.nodes.map(n => n.id));
    for (const [id, text] of connectors) {
      const e = ends.get(id);
      if (!e?.from || !e.to || e.from === e.to) { words.push(VISIO_WORDS.connectorLoose(text)); continue; }
      if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) { words.push(VISIO_WORDS.connectorToLeftOut(text)); continue; }
      graph.edges.push({ id, from: e.from, to: e.to, ...(text ? { label: text } : {}) });
    }

    const named = words.filter(Boolean);
    const unnamed = words.length - named.length;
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
