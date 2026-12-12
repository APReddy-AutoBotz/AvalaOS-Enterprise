// draw.io / diagrams.net files: plain or compressed diagrams, swimlanes (including nested pools),
// shapes by style, and connectors with their own or child labels.
import { attr, inflateRaw as unpack, xmlUnescape } from '../ingest/zip.ts';
import { READ_LIMITS, ReadLimitError } from '../ingest/limits.ts';
import { checkXml } from '../ingest/xmlShape.ts';
import { classifyEvents, tidy, type FlowGraph, type FlowNode } from './graph.ts';

interface Cell { at: number; id: string; value: string; style: string; parent: string; vertex: boolean; edge: boolean; source?: string; target?: string }

/**
 * Visible text of a draw.io label. `value` is the attribute as read (`attr` has already undone the file's own XML
 * escaping, once). A cell whose style says `html=1` holds HTML: its tags are taken out and its entities undone, once;
 * so "Check &lt;b&gt; first", which draw.io writes for a person who typed "Check <b> first", reads as they typed it.
 * Any other label is plain text, kept as written. (Round 2 of 10 to 11 December 2026, block 2: the reader used to
 * undo the escaping a second time, so text a person typed between angle brackets was taken out as if it were a tag.)
 */
export function labelText(value: string, html = true): string {
  const text = html
    ? xmlUnescape(value
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(div|p|li)>/gi, ' ')
      .replace(/<\/?[a-zA-Z][^<>]*>/g, '')
      .replace(/&nbsp;/g, ' '))
    : value;
  return text.replace(/\s+/g, ' ').trim();
}

/** A compressed page unpacked, at most `READ_LIMITS.diagramBytes` (a few kilobytes can unpack to gigabytes), then
 *  URI-decoded and checked whole; a page that does not decode is damaged. */
async function unpackPage(content: string): Promise<string> {
  let bin: Uint8Array;
  try { bin = Uint8Array.from(atob(content.replace(/\s+/g, '')), c => c.charCodeAt(0)); } catch { throw new ReadLimitError('damaged'); }
  let text: string;
  try {
    const bytes = await unpack(bin, READ_LIMITS.diagramBytes, READ_LIMITS.diagramBytes);
    text = decodeURIComponent(new TextDecoder().decode(bytes));
  } catch (err) {
    if (err instanceof ReadLimitError) throw err;
    throw new ReadLimitError('damaged');
  }
  checkXml(text);
  return text;
}

/** The mxGraphModel of the first page; compressed pages are base64 + deflate + URI-encoded. */
async function firstModel(xml: string, warnings: string[]): Promise<string> {
  const diagrams = [...xml.matchAll(/<diagram\b[^>]*(?<!\/)>([\s\S]*?)<\/diagram>/g)];
  if (diagrams.length > 1) warnings.push(`The file has ${diagrams.length} pages; only the first was read.`);
  const content = diagrams.length ? diagrams[0][1].trim() : xml;
  if (content.startsWith('<') || content.includes('<mxGraphModel')) return content;
  return unpackPage(content);
}

export async function parseDrawio(xml: string): Promise<FlowGraph> {
  const warnings: string[] = [];
  const model = await firstModel(xml, warnings);
  const cells: Cell[] = [];
  for (const m of model.matchAll(/<mxCell\b([^>]*?)(\/>|>)/g)) {
    const tag = ` ${m[1]}`;
    const id = attr(tag, 'id');
    if (!id) continue;
    cells.push({
      at: m.index ?? 0, id, value: attr(tag, 'value') ?? '', style: attr(tag, 'style') ?? '', parent: attr(tag, 'parent') ?? '',
      vertex: attr(tag, 'vertex') === '1', edge: attr(tag, 'edge') === '1', source: attr(tag, 'source'), target: attr(tag, 'target'),
    });
  }
  // draw.io also saves cells as <UserObject label="..."><mxCell .../></UserObject>
  for (const m of model.matchAll(/<(?:UserObject|object)\b([^>]*)>\s*<mxCell\b([^>]*?)(\/>|>)/g)) {
    const outer = ` ${m[1]}`, inner = ` ${m[2]}`;
    const id = attr(outer, 'id');
    if (!id || cells.some(c => c.id === id)) continue;
    cells.push({
      at: m.index ?? 0, id, value: attr(outer, 'label') ?? '', style: attr(inner, 'style') ?? '', parent: attr(inner, 'parent') ?? '',
      vertex: attr(inner, 'vertex') === '1', edge: attr(inner, 'edge') === '1', source: attr(inner, 'source'), target: attr(inner, 'target'),
    });
  }
  cells.sort((a, b) => a.at - b.at);
  const byId = new Map(cells.map(c => [c.id, c]));
  const styleOf = (c: Cell) => c.style.split(';')[0];
  const has = (c: Cell, key: string) => new RegExp(`(^|;)${key}(=|;|$)`).test(c.style);
  const isLane = (c: Cell) => c.vertex && (has(c, 'swimlane') || styleOf(c) === 'swimlane' || has(c, 'shape=swimlane') || has(c, 'shape=pool'));
  // Whether a cell's label is HTML (draw.io's `html=1`); the label reader takes out tags only then.
  const isHtml = (c: Cell) => /(^|;)html=1(;|$)/.test(c.style);
  const label = (c: Cell) => labelText(c.value, isHtml(c));
  const isText = (c: Cell) => styleOf(c) === 'text' || has(c, 'text') || has(c, 'edgeLabel') || has(c, 'shape=note') || has(c, 'shape=callout');

  const graph: FlowGraph = { lanes: [], nodes: [], edges: [], warnings };
  const title = cells.find(c => c.vertex && styleOf(c) === 'text' && c.parent === '1');
  if (title) graph.title = label(title);

  // Lanes: the innermost swimlane is the lane; a lane inside a pool keeps its own name.
  for (const c of cells) if (isLane(c)) graph.lanes.push({ id: c.id, name: label(c) || 'Lane' });
  const laneIds = new Set(graph.lanes.map(l => l.id));
  const laneOf = (c: Cell): string | undefined => {
    for (let p = byId.get(c.parent), guard = 0; p && guard < 20; p = byId.get(p.parent), guard++) if (laneIds.has(p.id)) return p.id;
    return undefined;
  };
  // A pool that only contains lanes is not a lane itself.
  for (const l of [...graph.lanes]) {
    const children = cells.filter(c => c.parent === l.id);
    if (children.length && children.every(c => laneIds.has(c.id))) graph.lanes = graph.lanes.filter(x => x.id !== l.id);
  }

  const circles = new Set<string>();
  for (const c of cells) {
    if (!c.vertex || isLane(c) || isText(c)) continue;
    const text = label(c);
    let kind: FlowNode['kind'] = 'task';
    // draw.io's BPMN gateway (its BPMN library's diamond, `shape=mxgraph.bpmn.gateway2`, and the older
    // `shape=mxgraph.bpmn.gateway`) is a decision, as the plain rhombus is; its `gwType` says whether it is parallel
    // (found by the third chat's read-back of the maps, #478, 12 December 2026: it was read as a step).
    const bpmnGateway = has(c, 'shape=mxgraph.bpmn.gateway2') || has(c, 'shape=mxgraph.bpmn.gateway');
    if (has(c, 'rhombus') || has(c, 'shape=rhombus') || bpmnGateway) kind = 'gateway';
    else if (has(c, 'ellipse') || has(c, 'shape=ellipse') || has(c, 'shape=mxgraph.bpmn.event')) { kind = 'task'; circles.add(c.id); }
    else if (has(c, 'shape=process') || has(c, 'shape=mxgraph.flowchart.predefined_process')) kind = 'subprocess';
    const node: FlowNode = { id: c.id, kind, label: text };
    // As the BPMN reader does: parallel, or exclusive for every other kind of BPMN gateway (inclusive, complex, event).
    if (bpmnGateway) node.gatewayType = /(^|;)gwType=parallel(;|$)/.test(c.style) ? 'parallel' : 'exclusive';
    const lane = laneOf(c);
    if (lane) node.laneId = lane;
    graph.nodes.push(node);
  }
  for (const c of cells) {
    if (!c.edge || !c.source || !c.target) continue;
    const childLabel = cells.filter(x => x.parent === c.id && x.vertex).map(x => label(x)).filter(Boolean).join(' ');
    const text = label(c) || childLabel;
    graph.edges.push({ id: c.id, from: c.source, to: c.target, ...(text ? { label: text } : {}) });
  }
  tidy(graph);
  classifyEvents(graph, circles);
  return graph;
}
