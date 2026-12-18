// The maps as a draw.io file (overnight plan of 10 December 2026, block 3; `docs/next-plan.md`, "Flow files: draw.io
// export"). Beside the BPMN download: the same graph (`modelToGraph`) and the same layout (`layout`, the BPMN export's
// columns by longest path and rows inside each lane), lanes as swimlanes, one page per map. The As-Is page draws the
// steps plain; the To-Be page colours each step by how it will be done, as the To-Be map on screen does, and names it
// in the shape's tooltip. Its proof is the round trip: read back with `parseDrawio`, each page gives the same steps,
// lanes, decision points and paths. Pure string output.
import type { ProcessModel } from '../processModel/types.ts';
import { layout, modelToGraph, type Box } from './bpmn.ts';
import type { FlowGraph, FlowNode } from './graph.ts';
import { MODE_STYLE, type StepMode } from './svg.ts';

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A label is HTML in draw.io (html=1, so it wraps): its own text escaped for HTML, then for the file. */
const label = (s: string) => xml(xml(s));
/** Ids draw.io keeps: "0" and "1" are its own root and layer. */
const cellId = (s: string) => `c-${s}`.replace(/[^\w.:-]/g, '_');
const laneId = (s: string) => `lane-${s}`.replace(/[^\w.:-]/g, '_');

const SHAPE: Record<FlowNode['kind'], string> = {
  start: 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;',
  end: 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;strokeWidth=3;',
  gateway: 'rhombus;whiteSpace=wrap;html=1;',
  task: 'rounded=1;whiteSpace=wrap;html=1;',
  subprocess: 'shape=process;whiteSpace=wrap;html=1;',
};
const LANE = 'swimlane;horizontal=0;startSize=30;html=1;';
const EDGE = 'edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;endArrow=block;';
const TITLE = 'text;html=1;align=left;verticalAlign=middle;fontStyle=1;fontSize=14;';
const TITLE_H = 40;

export interface DrawioPage {
  /** The page's tab name in draw.io. */
  name: string;
  /** How each step will be done, for a To-Be map; absent for the As-Is map. */
  modes?: ReadonlyMap<string, StepMode>;
}

/** One page: the title, the lanes, the shapes inside their lane, and the connectors. */
function page(graph: FlowGraph, p: DrawioPage & { exceptions?: ReadonlySet<string> }, index: number): string {
  const { boxes, lanes } = layout(graph);
  const out: string[] = [];
  out.push(`  <diagram id="page-${index + 1}" name="${xml(p.name)}">`);
  out.push('    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0">');
  out.push('      <root>');
  out.push('        <mxCell id="0" />');
  out.push('        <mxCell id="1" parent="0" />');
  out.push(`        <mxCell id="title" value="${label(graph.title ?? p.name)}" style="${TITLE}" vertex="1" parent="1"><mxGeometry x="0" y="0" width="600" height="30" as="geometry" /></mxCell>`);
  // Lanes are draw.io swimlanes; a shape sits inside its lane, placed relative to it.
  const laneBox = new Map<string, Box>();
  for (const l of graph.lanes) {
    const b = lanes.get(l.id);
    if (!b) continue;
    laneBox.set(l.id, b);
    out.push(`        <mxCell id="${laneId(l.id)}" value="${label(l.name)}" style="${LANE}" vertex="1" parent="1"><mxGeometry x="${b.x}" y="${b.y + TITLE_H}" width="${b.w}" height="${b.h}" as="geometry" /></mxCell>`);
  }
  for (const n of graph.nodes) {
    const b = boxes.get(n.id)!;
    const lane = n.laneId ? laneBox.get(n.laneId) : undefined;
    const parent = lane ? laneId(n.laneId!) : '1';
    const x = lane ? b.x - lane.x : b.x, y = lane ? b.y - lane.y : b.y + TITLE_H;
    const mode = p.modes?.get(n.id);
    const geometry = `<mxGeometry x="${x}" y="${y}" width="${b.w}" height="${b.h}" as="geometry" />`;
    if (mode && (n.kind === 'task' || n.kind === 'subprocess')) {
      const st = MODE_STYLE[mode.mode];
      const how = `${st.label}${mode.check ? ', with a person\'s check' : ''}`;
      out.push(`        <UserObject label="${label(n.label)}" tooltip="${xml(how)}" approach="${xml(how)}" id="${cellId(n.id)}"><mxCell style="${SHAPE[n.kind]}fillColor=${st.fill};strokeColor=${st.stroke};${mode.check ? 'dashed=1;' : ''}" vertex="1" parent="${parent}">${geometry}</mxCell></UserObject>`);
    } else {
      out.push(`        <mxCell id="${cellId(n.id)}" value="${label(n.label)}" style="${SHAPE[n.kind]}" vertex="1" parent="${parent}">${geometry}</mxCell>`);
    }
  }
  for (const e of graph.edges) {
    // An exception path is dashed, as the map on Flows draws it.
    const style = `${EDGE}${p.exceptions?.has(e.id) ? 'dashed=1;' : ''}`;
    out.push(`        <mxCell id="${cellId(e.id)}" value="${label(e.label ?? '')}" style="${style}" edge="1" parent="1" source="${cellId(e.from)}" target="${cellId(e.to)}"><mxGeometry relative="1" as="geometry" /></mxCell>`);
  }
  out.push('      </root>');
  out.push('    </mxGraphModel>');
  out.push('  </diagram>');
  return out.join('\n');
}

/** The process's maps as one draw.io file, one page each, in the order given. */
export function modelToDrawio(model: ProcessModel, pages: readonly DrawioPage[]): string {
  const graph = modelToGraph(model);
  const exceptions = new Set(model.flows.filter(f => f.isException).map(f => f.id));
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<mxfile host="Avala OS" type="device">', ...pages.map((p, i) => page({ ...graph, title: `${p.name} of ${model.meta.name}` }, { ...p, exceptions }, i)), '</mxfile>', ''].join('\n');
}

/** The file's pages, each as a file of its own (draw.io reads one page at a time; so does `parseDrawio`). */
export function drawioPages(file: string): { name: string; file: string }[] {
  return [...file.matchAll(/<diagram\b[^>]*\bname="([^"]*)"[^>]*>[\s\S]*?<\/diagram>/g)].map(m => ({ name: m[1]!, file: `<mxfile>${m[0]}</mxfile>` }));
}
