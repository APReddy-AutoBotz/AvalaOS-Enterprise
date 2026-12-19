import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDrawio, labelText } from './drawio.ts';
import { modelToBpmn, modelToGraph, parseBpmn, graphToBpmn } from './bpmn.ts';
import { graphSignature, graphToSegments, type FlowGraph } from './graph.ts';
import { readingToGraph, readFlowchart } from './vision.ts';
import { parseFile } from '../ingest/parsers/index.ts';
import { downgradeInferred } from '../extract/assemble.ts';
import { validateRequest } from '../ai/gateway.ts';
import { TASKS } from '../ai/tasks.ts';
import type { ProcessModel } from '../processModel/types.ts';

const corpusDir = new URL('../../eval/corpus/ap-invoice/', import.meta.url);
const drawioXml = readFileSync(new URL('sources/05-AP-Invoice-AsIs.drawio', corpusDir), 'utf8');
const gold: ProcessModel = JSON.parse(readFileSync(new URL('expected.model.json', corpusDir), 'utf8'));

const laneName = (g: FlowGraph, id: string) => g.lanes.find(l => l.id === g.nodes.find(n => n.id === id)?.laneId)?.name;

test('the draw.io As-Is flowchart imports with its lanes, shapes and connectors', async () => {
  const g = await parseDrawio(drawioXml);
  assert.deepEqual(g.lanes.map(l => l.name), ['Vendor', 'AP Clerk', 'AP Team Lead', 'SAP S/4HANA', 'Requester / Stores', 'Buyer (Procurement)', 'Cost Centre Owner / DoA approver']);
  assert.equal(g.nodes.length, 38);
  assert.equal(g.edges.length, 42);
  assert.deepEqual(g.warnings, []);
  assert.match(g.title ?? '', /^AP Invoice Processing - As-Is/);
  const kind = (id: string) => g.nodes.find(n => n.id === id)?.kind;
  assert.equal(kind('e-start'), 'start');
  assert.equal(kind('e-posted'), 'end');
  assert.equal(kind('g-paper'), 'gateway');
  assert.equal(kind('t-scan'), 'task');
  assert.equal(laneName(g, 't-scan'), 'AP Clerk');
  assert.equal(laneName(g, 't-gr'), 'Requester / Stores');
  assert.equal(laneName(g, 't-review'), 'AP Team Lead');
  const yes = g.edges.find(e => e.from === 'g-paper' && e.to === 't-scan');
  assert.equal(yes?.label, 'Yes');
});

test('every flowchart quote in the gold is the first line of the segment for its shape', async () => {
  const segs = graphToSegments(await parseDrawio(drawioXml), 'flow');
  const byShape = new Map(segs.map(s => [s.locator.shapeId, s]));
  const refs = [...gold.steps, ...gold.gateways, ...gold.events, ...gold.roles].flatMap(e => e.sources).filter(r => r.sourceId === 'flow');
  assert.ok(refs.length > 30);
  for (const r of refs) {
    const seg = byShape.get(r.locator.shapeId);
    assert.ok(seg, `no segment for ${r.locator.shapeId}`);
    assert.ok(seg.text.includes(r.excerpt), `${r.locator.shapeId}: "${r.excerpt}" not in "${seg.text}"`);
  }
  // Lanes are speakers, so a step's role can be cited from the flowchart.
  assert.equal(byShape.get('t-scan')?.locator.speaker, 'AP Clerk');
  assert.match(byShape.get('g-paper')!.text, /^Paper invoice\?\nDecision in lane AP Clerk\.\nNext: .*Yes → Scan paper invoice to mailbox/);
});

async function compress(model: string): Promise<string> {
  const stream = new Blob([encodeURIComponent(model)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return btoa(String.fromCharCode(...bytes));
}

test('a compressed draw.io page reads the same as the plain one', async () => {
  const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(drawioXml)![0];
  const packed = `<mxfile><diagram id="p1" name="Page-1">${await compress(model)}</diagram></mxfile>`;
  assert.deepEqual(graphSignature(await parseDrawio(packed)), graphSignature(await parseDrawio(drawioXml)));
});

test('draw.io HTML labels, UserObject cells, pools and dangling connectors', async () => {
  const xml = `<mxfile><diagram id="d"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="pool" value="Company" style="swimlane;html=1;" vertex="1" parent="1"/>
    <mxCell id="lane" value="&lt;b&gt;Clerk&lt;/b&gt;" style="swimlane;html=1;" vertex="1" parent="pool"/>
    <mxCell id="s" value="" style="ellipse;" vertex="1" parent="lane"/>
    <UserObject label="Check &lt;br&gt;invoice" id="t"><mxCell style="rounded=1;html=1;" vertex="1" parent="lane"/></UserObject>
    <mxCell id="e" value="Done" style="ellipse;" vertex="1" parent="lane"/>
    <mxCell id="a" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="s" target="t"/>
    <mxCell id="b" value="" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="t" target="e"/>
    <mxCell id="bl" value="ok" style="edgeLabel;" vertex="1" parent="b"/>
    <mxCell id="c" style="" edge="1" parent="1" source="t"/>
    <mxCell id="d2" style="" edge="1" parent="1" source="t" target="missing"/>
  </root></mxGraphModel></diagram></mxfile>`;
  const g = await parseDrawio(xml);
  assert.deepEqual(g.lanes.map(l => l.name), ['Clerk']);
  assert.deepEqual(g.nodes.map(n => [n.id, n.kind, n.label, n.laneId]), [['s', 'start', '', 'lane'], ['t', 'task', 'Check invoice', 'lane'], ['e', 'end', 'Done', 'lane']]);
  assert.deepEqual(g.edges.map(e => [e.from, e.to, e.label]), [['s', 't', undefined], ['t', 'e', 'ok']]);
  assert.equal(g.warnings.length, 1);
  // labelText takes the attribute as read, its XML escaping already undone once.
  assert.equal(labelText('A&nbsp;<i>b</i>'), 'A b');
});

// Round 2 of 10 to 11 December 2026, block 2: a label is unescaped once, so text a person typed between angle
// brackets stays; tags are taken out of HTML labels only. Fails if the reader undoes the escaping twice again.
test('draw.io labels: text between angle brackets is kept; tags go only from HTML labels; the sample reads as before', async () => {
  const xml = `<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
  <mxCell id="lane" value="Clerk &amp;amp; team" style="swimlane;html=1;" vertex="1" parent="1"><mxGeometry/></mxCell>
  <mxCell id="a" value="Check &amp;lt;b&amp;gt; first" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="lane"><mxGeometry/></mxCell>
  <mxCell id="b" value="Approve&lt;br&gt;the &lt;b&gt;invoice&lt;/b&gt;" style="rounded=1;html=1;" vertex="1" parent="lane"><mxGeometry/></mxCell>
  <mxCell id="c" value="Keep a &lt;b&gt; and 2 &lt; 3" style="rounded=1;" vertex="1" parent="lane"><mxGeometry/></mxCell>
  <UserObject label="Send &amp;lt;draft&amp;gt; to &amp;quot;AP&amp;quot;" tooltip="x" id="d"><mxCell style="rounded=1;html=1;" vertex="1" parent="lane"><mxGeometry/></mxCell></UserObject>
  <mxCell id="e1" value="Amount &amp;gt;= 5&amp;nbsp;000" style="edgeStyle=orthogonalEdgeStyle;html=1;" edge="1" parent="1" source="a" target="b"><mxGeometry/></mxCell>
  <mxCell id="e2" style="html=1;" edge="1" parent="1" source="b" target="c"><mxGeometry/></mxCell>
  <mxCell id="e2l" value="If &amp;lt;none&amp;gt;" style="edgeLabel;html=1;" vertex="1" connectable="0" parent="e2"><mxGeometry/></mxCell>
  </root></mxGraphModel></diagram></mxfile>`;
  const g = await parseDrawio(xml);
  assert.deepEqual(g.lanes.map(l => l.name), ['Clerk & team']);
  const label = (id: string) => g.nodes.find(n => n.id === id)?.label;
  assert.equal(label('a'), 'Check <b> first');
  assert.equal(label('b'), 'Approve the invoice', 'HTML labels lose their tags and line breaks');
  assert.equal(label('c'), 'Keep a <b> and 2 < 3', 'a label that is not HTML is plain text, kept as written');
  assert.equal(label('d'), 'Send <draft> to "AP"');
  assert.deepEqual(g.edges.map(e => e.label), ['Amount >= 5 000', 'If <none>']);
  // The sample's own flowchart reads exactly as before the fix: every label of it is HTML with no escaped bracket.
  const sample = await parseDrawio(readFileSync(new URL('../../eval/corpus/ap-invoice/sources/05-AP-Invoice-AsIs.drawio', import.meta.url), 'utf8'));
  assert.ok(sample.nodes.some(n => n.label === 'Amount >= INR 5,00,000?'));
});

test('a Process Model exports to BPMN and imports back to the same graph', () => {
  const xml = modelToBpmn(gold);
  assert.match(xml, /<bpmndi:BPMNDiagram/);
  // Pool, one lane per role, a lane for what has no role (steps without a role stay out of others' lanes), and the nodes.
  const g = modelToGraph(gold);
  assert.equal((xml.match(/<bpmndi:BPMNShape /g) ?? []).length, 1 + new Set(g.nodes.map(n => n.laneId).filter(Boolean)).size + (g.nodes.some(n => !n.laneId) ? 1 : 0) + gold.steps.length + gold.gateways.length + gold.events.length);
  assert.equal((xml.match(/<bpmndi:BPMNEdge /g) ?? []).length, gold.flows.length);
  const back = parseBpmn(xml);
  assert.deepEqual(graphSignature(back), graphSignature(modelToGraph(gold)));
  assert.deepEqual(back.warnings, []);
  // Task types survive.
  const scan = gold.steps.find(s => s.taskType === 'service');
  if (scan) assert.equal(back.nodes.find(n => n.label === scan.name)?.taskType, 'service');
});

test('the draw.io flowchart round-trips through BPMN', async () => {
  const g = await parseDrawio(drawioXml);
  assert.deepEqual(graphSignature(parseBpmn(graphToBpmn(g))), graphSignature(g));
});

test('BPMN import ignores prefixes and reads nested lanes, pools and boundary events', () => {
  const xml = `<?xml version="1.0"?><definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL">
    <collaboration><participant id="P1" name="Buyer" processRef="p1"/><participant id="P2" name="Supplier" processRef="p2"/>
      <messageFlow id="m1" sourceRef="send" targetRef="recv" name="Order"/></collaboration>
    <process id="p1"><laneSet><lane id="outer" name="Company"><flowNodeRef>s</flowNodeRef><flowNodeRef>send</flowNodeRef>
      <childLaneSet><lane id="inner" name="Purchasing"><flowNodeRef>s</flowNodeRef><flowNodeRef>send</flowNodeRef></lane></childLaneSet></lane></laneSet>
      <startEvent id="s" name="Need"/><sendTask id="send" name="Send order"/><sequenceFlow id="f1" sourceRef="s" targetRef="send"/>
      <boundaryEvent id="late" name="3 days" attachedToRef="send"/></process>
    <process id="p2"><receiveTask id="recv" name="Receive order"/><endEvent id="end"/><sequenceFlow id="f2" sourceRef="recv" targetRef="end"/></process>
  </definitions>`;
  const g = parseBpmn(xml);
  assert.deepEqual(g.lanes.map(l => l.name), ['Purchasing', 'Supplier']);
  assert.equal(laneName(g, 'send'), 'Purchasing');
  assert.equal(laneName(g, 'recv'), 'Supplier');
  assert.equal(g.nodes.find(n => n.id === 'send')?.taskType, 'send');
  assert.deepEqual(g.edges.map(e => `${e.from}>${e.to}`).sort(), ['recv>end', 's>send', 'send>late', 'send>recv'].sort());
  const prefixed = parseBpmn(xml.replace(/<(\/?)(?!\?)/g, '<$1semantic:').replace('<semantic:definitions xmlns=', '<semantic:definitions xmlns:semantic='));
  assert.deepEqual(graphSignature(prefixed), graphSignature(g));
  assert.deepEqual(parseBpmn('<html/>').warnings, ['Not a BPMN file.']);
});

test('a flowchart read from an image is a graph marked inferred', () => {
  const g = readingToGraph({
    title: 'AP',
    lanes: ['AP Clerk', 'ap clerk', 'SAP'],
    nodes: [
      { id: 'n1', kind: 'start', label: 'Invoice sent', lane: 'AP Clerk' },
      { id: 'n2', kind: 'task', label: ' Check  fields ', lane: 'AP CLERK' },
      { id: 'n3', kind: 'weird', label: 'Match', lane: 'Nowhere' },
    ],
    edges: [{ from: 'n1', to: 'n2', label: '' }, { from: 'n2', to: 'n3', label: 'ok' }, { from: 'n3', to: 'n9', label: '' }],
    unreadable: ['bottom right corner'],
  });
  assert.equal(g.inferred, true);
  assert.deepEqual(g.lanes.map(l => l.name), ['AP Clerk', 'SAP']);
  assert.deepEqual(g.nodes.map(n => [n.kind, n.label, n.laneId]), [['start', 'Invoice sent', 'lane-1'], ['task', 'Check fields', 'lane-1'], ['task', 'Match', undefined]]);
  assert.equal(g.edges.length, 2);
  assert.equal(g.warnings.length, 2);
  assert.equal(readFlowchart.input, 'image');
});

test('elements supported only by image sources are downgraded to inferred', () => {
  const m = structuredClone(gold);
  const step = m.steps[0];
  step.status = 'stated';
  step.sources = [{ sourceId: 'img', locator: {}, excerpt: 'x' }];
  const other = m.steps[1];
  other.status = 'stated';
  other.sources = [{ sourceId: 'img', locator: {}, excerpt: 'x' }, { sourceId: 'sop', locator: {}, excerpt: 'y' }];
  downgradeInferred(m, new Set(['img']));
  assert.equal(step.status, 'inferred');
  assert.equal(other.status, 'stated');
});

test('parseFile reads draw.io and BPMN files and routes images to the vision task', async () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const d = await parseFile({ name: 'as-is.drawio', bytes: enc(drawioXml), sourceId: 'flow' });
  assert.equal(d.status, 'ok');
  if (d.status === 'ok') { assert.equal(d.format, 'drawio'); assert.equal(d.segments.length, 1 + 7 + 38); }
  const b = await parseFile({ name: 'export.xml', bytes: enc(modelToBpmn(gold)), sourceId: 'bpmn' });
  assert.equal(b.status, 'ok');
  if (b.status === 'ok') assert.equal(b.format, 'bpmn');
  const png = new Uint8Array(readFileSync(new URL('sources/06-AP-Invoice-AsIs.png', corpusDir)));
  assert.equal((await parseFile({ name: 'flow.png', bytes: png, sourceId: 'img' })).status, 'needs_vision');
});

test('the gateway accepts an image only for image tasks', () => {
  const ws = '00000000-0000-4000-8000-000000000000';
  const img = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(validateRequest({ workspaceId: ws, task: 'readFlowchart', image: img }, TASKS).ok, true);
  assert.equal(validateRequest({ workspaceId: ws, task: 'readFlowchart', image: 'http://x/y.png' }, TASKS).code, 'INVALID_REQUEST');
  assert.equal(validateRequest({ workspaceId: ws, task: 'readFlowchart', image: `data:image/png;base64,${'A'.repeat(10_000_001)}` }, TASKS).code, 'TOO_LARGE');
  assert.equal(validateRequest({ workspaceId: ws, task: 'participants', image: img }, TASKS).code, 'INVALID_REQUEST');
});

// Found by the third chat's read-back of the maps (#478, 12 December 2026): a decision drawn with draw.io's BPMN
// gateway (its BPMN library's diamond) was read as a step. The file is made up: a refund with an exclusive gateway,
// a parallel split and join, and the older BPMN gateway shape.
test('draw.io\'s BPMN gateway is read as a decision, a parallel one as parallel, as the BPMN reader reads them', async () => {
  const file = readFileSync(new URL('./fixtures/bpmn-gateways.drawio', import.meta.url), 'utf8');
  const g = await parseDrawio(file);
  const node = (id: string) => g.nodes.find(n => n.id === id)!;
  assert.deepEqual([node('decide').kind, node('decide').gatewayType], ['gateway', 'exclusive']);
  assert.deepEqual([node('split').kind, node('split').gatewayType], ['gateway', 'parallel']);
  assert.deepEqual([node('join').kind, node('join').gatewayType], ['gateway', 'parallel']);
  assert.deepEqual([node('older').kind, node('older').gatewayType], ['gateway', 'exclusive']);
  for (const id of ['check', 'pay', 'tell', 'plain']) assert.deepEqual([node(id).kind, node(id).gatewayType], ['task', undefined], id);
  assert.deepEqual([node('start').kind, node('end').kind], ['start', 'end']);
  // The decision's passage says so, with its two ways out, as a rhombus's does.
  const seg = graphToSegments(g, 'flow-1').find(s => s.locator?.shapeId === 'decide')!;
  // Its "Yes" leads to the parallel split, which has no name of its own: "Decision" until 16 December 2026.
  assert.equal(seg.text, 'Within 30 days?\nDecision.\nNext: Yes → Parallel paths; No → Made-up: refuse the refund.');
  assert.equal(seg.kind, 'heading');
  // A parallel gateway decides nothing, so its passage, and its name where another passage leads to it, do not say so
  // (found on 13 December 2026, fixed on the 16th; rule 24). Only a split says that every way out is taken.
  const said = (id: string, graph = g) => graphToSegments(graph, 'flow-1').find(s => s.locator?.shapeId === id)!.text;
  for (const id of ['split', 'join']) assert.doesNotMatch(said(id), /Decision/, id);
  assert.equal(said('split'), 'Parallel paths\nParallel paths. Every way out is taken, with no decision.\nNext: Made-up: pay the refund; Made-up: tell the customer.');
  assert.equal(said('join'), 'Parallel paths\nParallel paths.\nNext: Done.');
  // A plain rhombus keeps no gateway type, as before.
  const rhombus = await parseDrawio(file.replace('shape=mxgraph.bpmn.gateway2;gwType=exclusive;', 'rhombus;'));
  assert.deepEqual([rhombus.nodes.find(n => n.id === 'decide')!.kind, rhombus.nodes.find(n => n.id === 'decide')!.gatewayType], ['gateway', undefined]);
});

test('a parallel gateway in a BPMN file: its passage says the paths are parallel, its lane does not count it as a decision, and an exclusive one reads as before', () => {
  const xml = `<?xml version="1.0"?><definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="p">
    <laneSet><lane id="l1" name="Made-up stores clerk"><flowNodeRef>s</flowNodeRef><flowNodeRef>split</flowNodeRef><flowNodeRef>a</flowNodeRef><flowNodeRef>b</flowNodeRef><flowNodeRef>x</flowNodeRef></lane></laneSet>
    <startEvent id="s" name="Goods arrive"/><parallelGateway id="split" name="Check both"/><task id="a" name="Count the boxes"/><task id="b" name="Read the delivery note"/><exclusiveGateway id="x" name="All there?"/>
    <sequenceFlow id="f1" sourceRef="s" targetRef="split"/><sequenceFlow id="f2" sourceRef="split" targetRef="a"/><sequenceFlow id="f3" sourceRef="split" targetRef="b"/><sequenceFlow id="f4" sourceRef="a" targetRef="x"/>
  </process></definitions>`;
  const segs = graphToSegments(parseBpmn(xml), 'flow-1');
  const text = (id: string) => segs.find(s => s.locator?.shapeId === id)!.text;
  assert.equal(text('split'), 'Check both\nParallel paths in lane Made-up stores clerk. Every way out is taken, with no decision.\nNext: Count the boxes; Read the delivery note.');
  assert.equal(text('x'), 'All there?\nDecision in lane Made-up stores clerk.');
  assert.equal(text('l1'), 'Made-up stores clerk\nSwimlane with 3 tasks and decisions.');
});
