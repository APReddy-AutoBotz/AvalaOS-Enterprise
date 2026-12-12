// Editing a map, swept (night plan 2 of 13 December 2026, third chat, task 3). Every edit the As-Is editor allows, one at
// a time, on the drawing the editor loads (`modelToBpmnVertical`, read back as the canvas saves it): a step added,
// moved, renamed, taken out; a decision added and changed; a path added with its label, relabelled and taken out; a lane
// renamed and a new lane; the start and an end renamed. Each is checked where a person meets it: the change listed in
// words, the process (a valid model), the process document, and both downloads (BPMN, and draw.io's As-Is and To-Be
// pages), each read back. Undo: drawing the map as it was before brings the process back, by name. The To-Be map has
// no editor of its own: it follows the As-Is flow, so it is checked through the draw.io file's To-Be page. Made-up edits
// on the invoice sample.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { validateModel } from '../processModel/validate.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { buildPdd } from '../docs/pdd.ts';
import { toMarkdown } from '../docs/markdown.ts';
import { modelToBpmnVertical } from './svg.ts';
import { modelToBpmn, parseBpmn } from './bpmn.ts';
import { modelToDrawio, drawioPages } from './drawioOut.ts';
import { parseDrawio } from './drawio.ts';
import { modeFromScore } from './svg.ts';
import { applyFlowPlan, planFlowEdits } from './edit.ts';
import type { FlowGraph } from './graph.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
/** The drawing as the editor loads it and saves it back. */
const drawn = (m: ProcessModel): FlowGraph => parseBpmn(modelToBpmnVertical(m));
const pdd = (m: ProcessModel) => toMarkdown(buildPdd({ model: m, assessment: assessProcess(m), decisions: emptyDecisions(), sources: [], revision: { label: 'r', state: 'working', date: 'd' } } as never));

interface Read { labels: Set<string>; lanes: Set<string>; edges: Set<string>; /** Each named shape's lane, by name. */ where: Map<string, string> }
const readOf = (g: FlowGraph): Read => {
  const label = (id: string) => g.nodes.find(n => n.id === id)?.label.trim() ?? id;
  return {
    labels: new Set(g.nodes.map(n => n.label.trim()).filter(Boolean)),
    lanes: new Set(g.lanes.map(l => l.name.trim()).filter(Boolean)),
    edges: new Set(g.edges.filter(e => !e.id.endsWith('__attached')).map(e => `${label(e.from)} > ${label(e.to)}${e.label ? ` [${e.label}]` : ''}`)),
    where: new Map(g.nodes.filter(n => n.label.trim() && n.laneId).map(n => [n.label.trim(), g.lanes.find(l => l.id === n.laneId)?.name.trim() ?? ''])),
  };
};
/** Both downloads, read back: the BPMN file, and draw.io's As-Is and To-Be pages. */
async function downloads(m: ProcessModel): Promise<{ bpmn: Read; asIs: Read; toBe: Read }> {
  const a = assessProcess(m, { decisions: emptyDecisions() });
  const modes = new Map(a.steps.map(s => [s.stepId, modeFromScore(s.winner, s.alreadyAutomated, s.human)]));
  const pages = drawioPages(modelToDrawio(m, [{ name: 'As-Is map' }, { name: 'To-Be map', modes }]));
  return { bpmn: readOf(parseBpmn(modelToBpmn(m))), asIs: readOf(await parseDrawio(pages[0]!.file)), toBe: readOf(await parseDrawio(pages[1]!.file)) };
}
/** The process's own flow, by name: what every map is drawn from. */
const flowByName = (m: ProcessModel) => {
  const nameOf = (id: string) => m.steps.find(s => s.id === id)?.name ?? m.gateways.find(g => g.id === id)?.question ?? m.events.find(e => e.id === id)?.name ?? id;
  return {
    steps: m.steps.map(s => `${s.name} @ ${m.roles.find(r => r.id === s.roleIds[0])?.name ?? 'no role'}`).sort(),
    gateways: m.gateways.map(g => g.question).sort(),
    events: m.events.map(e => `${e.kind}: ${e.name}`).sort(),
    flows: m.flows.map(f => `${nameOf(f.from)} > ${nameOf(f.to)}${f.label ? ` [${f.label}]` : ''}`).sort(),
  };
};

/** One edit on the drawing: planned, listed, applied, then checked everywhere it shows, and undone. */
async function edit(name: string, change: (g: FlowGraph) => void, expect: {
  listed: string[];
  check: (m: ProcessModel) => void;
  /** Words the process document must hold, and must not. */
  doc?: { has?: string[]; not?: string[] };
  /** Names, lanes and paths every download must hold, and must not. */
  maps?: { labels?: string[]; noLabels?: string[]; lanes?: string[]; noLanes?: string[]; edges?: string[]; noEdges?: string[]; /** A shape and the lane it must sit in. */ inLane?: [string, string][] };
}) {
  const g = drawn(gold);
  change(g);
  const plan = planFlowEdits(gold, g);
  for (const l of expect.listed) assert.ok(plan.changes.includes(l), `${name}: "${l}" not listed in ${JSON.stringify(plan.changes)}`);
  assert.deepEqual(plan.warnings, [], `${name}: warnings`);
  const m = applyFlowPlan(gold, plan).model;
  const v = validateModel(m);
  assert.ok(v.valid, `${name}: the process is not valid: ${JSON.stringify(v)}`);
  expect.check(m);
  const doc = pdd(m);
  for (const w of expect.doc?.has ?? []) assert.ok(doc.includes(w), `${name}: the process document lacks "${w}"`);
  for (const w of expect.doc?.not ?? []) assert.ok(!doc.includes(w), `${name}: the process document still says "${w}"`);
  const d = await downloads(m);
  for (const [file, r] of Object.entries(d)) {
    for (const l of expect.maps?.labels ?? []) assert.ok(r.labels.has(l), `${name}: ${file} lacks "${l}"`);
    for (const l of expect.maps?.noLabels ?? []) assert.ok(!r.labels.has(l), `${name}: ${file} still has "${l}"`);
    for (const l of expect.maps?.edges ?? []) assert.ok(r.edges.has(l), `${name}: ${file} lacks the path ${l}`);
    for (const l of expect.maps?.noEdges ?? []) assert.ok(!r.edges.has(l), `${name}: ${file} still has the path ${l}`);
    if (file === 'toBe') continue; // the To-Be page draws no lanes of roles
    for (const l of expect.maps?.lanes ?? []) assert.ok(r.lanes.has(l), `${name}: ${file} lacks the lane "${l}"`);
    for (const l of expect.maps?.noLanes ?? []) assert.ok(!r.lanes.has(l), `${name}: ${file} still has the lane "${l}"`);
    for (const [shape, lane] of expect.maps?.inLane ?? []) assert.equal(r.where.get(shape), lane, `${name}: ${file} draws "${shape}" in the wrong lane`);
  }
  // Undo: the map drawn as it was before the edit brings the process's flow back, by name.
  const back = applyFlowPlan(m, planFlowEdits(m, drawn(gold))).model;
  assert.ok(validateModel(back).valid, `${name}: undone, the process is not valid`);
  assert.deepEqual(flowByName(back), flowByName(gold), `${name}: undone, the flow differs`);
  return m;
}

const step = (n: string) => gold.steps.find(s => s.name === n)!;
const node = (g: FlowGraph, id: string) => g.nodes.find(n => n.id === id)!;
const LOG = step('Log invoice'), VALIDATE = step('Validate vendor');
const between = (g: FlowGraph, from: string, to: string) => g.edges.find(e => e.from === from && e.to === to)!;

test('a step added between two steps, in a lane', async () => {
  const into = gold.flows.find(f => f.from === LOG.id)!;
  const to = gold.steps.find(s => s.id === into.to) ?? gold.gateways.find(x => x.id === into.to)!;
  const toName = 'name' in to ? to.name : to.question;
  await edit('add a step', g => {
    g.nodes.push({ id: 'Activity_new', kind: 'task', label: 'Made-up: stamp the invoice', laneId: 'r-clerk' });
    g.edges = g.edges.filter(e => !(e.from === LOG.id && e.to === into.to));
    g.edges.push({ id: 'Flow_n1', from: LOG.id, to: 'Activity_new' }, { id: 'Flow_n2', from: 'Activity_new', to: into.to });
  }, {
    listed: ['Add the step "Made-up: stamp the invoice" for AP Clerk', `Connect "Log invoice" to "Made-up: stamp the invoice"`, `Connect "Made-up: stamp the invoice" to "${toName}"`, `Disconnect "Log invoice" from "${toName}"`],
    check: m => {
      const s = m.steps.find(x => x.name === 'Made-up: stamp the invoice')!;
      assert.equal(m.roles.find(r => r.id === s.roleIds[0])?.name, 'AP Clerk');
      assert.equal(m.steps.length, gold.steps.length + 1);
    },
    doc: { has: ['Made-up: stamp the invoice'] },
    maps: { labels: ['Made-up: stamp the invoice'], inLane: [['Made-up: stamp the invoice', 'AP Clerk']], edges: ['Log invoice > Made-up: stamp the invoice', `Made-up: stamp the invoice > ${toName}`], noEdges: [`Log invoice > ${toName}`] },
  });
});

test('a step moved to another lane', async () => {
  await edit('move a step', g => { node(g, VALIDATE.id).laneId = 'r-lead'; }, {
    listed: ['Move "Validate vendor" to AP Team Lead'],
    // Done by the new role alone (#513: it kept the old one as well).
    check: m => assert.deepEqual(m.steps.find(s => s.id === VALIDATE.id)!.roleIds, ['r-lead']),
    doc: { has: ['| Validate vendor | Confirm in SAP that the vendor exists, is not blocked and the GSTIN matches; compare bank details with the vendor master. | AP Team Lead | SAP S/4HANA |'] },
    maps: { labels: ['Validate vendor'], inLane: [['Validate vendor', 'AP Team Lead']] },
  });
});

test('a step renamed', async () => {
  await edit('rename a step', g => { node(g, LOG.id).label = 'Made-up: log the invoice in the tracker'; }, {
    listed: ['Rename the step "Log invoice" to "Made-up: log the invoice in the tracker"'],
    check: m => assert.equal(m.steps.find(s => s.id === LOG.id)!.name, 'Made-up: log the invoice in the tracker'),
    doc: { has: ['Made-up: log the invoice in the tracker'] },
    maps: { labels: ['Made-up: log the invoice in the tracker'], noLabels: ['Log invoice'] },
  });
});

test('a step taken out, its neighbours joined', async () => {
  const ins = gold.flows.filter(f => f.to === VALIDATE.id), outs = gold.flows.filter(f => f.from === VALIDATE.id);
  await edit('take a step out', g => {
    g.nodes = g.nodes.filter(n => n.id !== VALIDATE.id);
    g.edges = g.edges.filter(e => e.from !== VALIDATE.id && e.to !== VALIDATE.id);
    for (const i of ins) for (const o of outs) g.edges.push({ id: `Flow_j_${i.id}_${o.id}`, from: i.from, to: o.to, ...(o.label ? { label: o.label } : {}) });
  }, {
    listed: ['Remove the step "Validate vendor"'],
    check: m => {
      assert.equal(m.steps.some(s => s.id === VALIDATE.id), false);
      assert.equal(m.flows.some(f => f.from === VALIDATE.id || f.to === VALIDATE.id), false);
      // Nothing else of the process points at it.
      assert.ok(!JSON.stringify({ e: m.exceptions, c: m.openQuestions.map(q => q.target), r: m.rules }).includes(`"${VALIDATE.id}"`));
    },
    doc: { not: ['Validate vendor'] },
    maps: { noLabels: ['Validate vendor'] },
  });
});

test('a decision added, with two labelled paths', async () => {
  const out = gold.flows.find(f => f.from === LOG.id)!;
  const toName = gold.steps.find(s => s.id === out.to)?.name ?? gold.gateways.find(x => x.id === out.to)!.question;
  await edit('add a decision', g => {
    g.nodes.push({ id: 'Gateway_new', kind: 'gateway', label: 'Made-up: over the limit?', laneId: 'r-clerk', gatewayType: 'exclusive' });
    g.edges = g.edges.filter(e => !(e.from === LOG.id && e.to === out.to));
    g.edges.push({ id: 'Flow_g1', from: LOG.id, to: 'Gateway_new' }, { id: 'Flow_g2', from: 'Gateway_new', to: out.to, label: 'Made-up: no' }, { id: 'Flow_g3', from: 'Gateway_new', to: 'e-returned', label: 'Made-up: yes' });
  }, {
    listed: ['Add the decision "Made-up: over the limit?"', `Connect "Made-up: over the limit?" to "${toName}" (Made-up: no)`, 'Connect "Made-up: over the limit?" to "Invoice returned to vendor" (Made-up: yes)'],
    check: m => assert.ok(m.gateways.some(x => x.question === 'Made-up: over the limit?')),
    doc: { has: ['Made-up: over the limit?', 'Made-up: yes'] },
    maps: { labels: ['Made-up: over the limit?'], edges: [`Made-up: over the limit? > ${toName} [Made-up: no]`, 'Made-up: over the limit? > Invoice returned to vendor [Made-up: yes]'] },
  });
});

test('a decision changed', async () => {
  const gw = gold.gateways[0]!;
  await edit('change a decision', g => { node(g, gw.id).label = 'Made-up: is it on paper?'; }, {
    listed: [`Change the decision "${gw.question}" to "Made-up: is it on paper?"`],
    check: m => assert.equal(m.gateways.find(x => x.id === gw.id)!.question, 'Made-up: is it on paper?'),
    doc: { has: ['Made-up: is it on paper?'] },
    maps: { labels: ['Made-up: is it on paper?'], noLabels: [gw.question] },
  });
});

test('a path added with its label, between two steps already there', async () => {
  await edit('add a path', g => { g.edges.push({ id: 'Flow_p1', from: VALIDATE.id, to: 'e-returned', label: 'Made-up: vendor blocked' }); }, {
    listed: ['Connect "Validate vendor" to "Invoice returned to vendor" (Made-up: vendor blocked)'],
    check: m => assert.ok(m.flows.some(f => f.from === VALIDATE.id && f.to === 'e-returned' && f.label === 'Made-up: vendor blocked')),
    doc: { has: ['Made-up: vendor blocked'] },
    maps: { edges: ['Validate vendor > Invoice returned to vendor [Made-up: vendor blocked]'] },
  });
});

test('a path relabelled', async () => {
  const f = gold.flows.find(x => x.label)!;
  await edit('relabel a path', g => { g.edges.find(e => e.id === f.id)!.label = 'Made-up: on paper'; }, {
    listed: [`Label the flow from "${gold.gateways.find(x => x.id === f.from)?.question ?? f.from}" to "${gold.steps.find(s => s.id === f.to)?.name ?? f.to}" "Made-up: on paper"`],
    check: m => assert.equal(m.flows.find(x => x.id === f.id)!.label, 'Made-up: on paper'),
    doc: { has: ['Made-up: on paper'] },
    maps: { edges: [`${gold.gateways.find(x => x.id === f.from)!.question} > ${gold.steps.find(s => s.id === f.to)!.name} [Made-up: on paper]`] },
  });
});

test('a path taken out', async () => {
  const f = gold.flows.find(x => x.from === LOG.id)!;
  const toName = gold.steps.find(s => s.id === f.to)?.name ?? gold.gateways.find(x => x.id === f.to)!.question;
  await edit('take a path out', g => { g.edges = g.edges.filter(e => e !== between(g, LOG.id, f.to)); }, {
    listed: [`Disconnect "Log invoice" from "${toName}"`],
    check: m => assert.equal(m.flows.some(x => x.from === LOG.id && x.to === f.to), false),
    maps: { noEdges: [`Log invoice > ${toName}`] },
  });
});

test('a lane renamed: the role is renamed, on every step in it', async () => {
  await edit('rename a lane', g => { g.lanes.find(l => l.id === 'r-buyer')!.name = 'Made-up: Purchasing'; }, {
    listed: ['Rename the role "Buyer (Procurement)" to "Made-up: Purchasing"'],
    check: m => {
      assert.equal(m.roles.find(r => r.id === 'r-buyer')!.name, 'Made-up: Purchasing');
      assert.deepEqual(m.steps.filter(s => s.roleIds[0] === 'r-buyer').map(s => s.id), gold.steps.filter(s => s.roleIds[0] === 'r-buyer').map(s => s.id));
    },
    doc: { has: ['Made-up: Purchasing'] },
    maps: { lanes: ['Made-up: Purchasing'], noLanes: ['Buyer (Procurement)'] },
  });
});

test('a new lane, with a step moved into it', async () => {
  await edit('a new lane', g => {
    g.lanes.push({ id: 'Lane_made_up', name: 'Made-up: Shared Services' });
    node(g, VALIDATE.id).laneId = 'Lane_made_up';
  }, {
    listed: ['Add the role "Made-up: Shared Services"', 'Move "Validate vendor" to Made-up: Shared Services'],
    check: m => {
      const r = m.roles.find(x => x.name === 'Made-up: Shared Services')!;
      assert.ok(r);
      assert.deepEqual(m.steps.find(s => s.id === VALIDATE.id)!.roleIds, [r.id]);
    },
    doc: { has: ['Made-up: Shared Services'] },
    maps: { lanes: ['Made-up: Shared Services'], inLane: [['Validate vendor', 'Made-up: Shared Services']] },
  });
});

test('the start and an end renamed', async () => {
  await edit('rename the events', g => { node(g, 'e-start').label = 'Made-up: invoice arrives'; node(g, 'e-posted').label = 'Made-up: invoice booked'; }, {
    listed: ['Rename the start "Invoice sent by vendor" to "Made-up: invoice arrives"', 'Rename the end "Invoice posted" to "Made-up: invoice booked"'],
    check: m => { assert.equal(m.events.find(e => e.id === 'e-start')!.name, 'Made-up: invoice arrives'); assert.equal(m.events.find(e => e.id === 'e-posted')!.name, 'Made-up: invoice booked'); },
    doc: { has: ['Made-up: invoice arrives'] },
    maps: { labels: ['Made-up: invoice arrives', 'Made-up: invoice booked'], noLabels: ['Invoice sent by vendor'] },
  });
});

test('nothing drawn differently, nothing changes; every edit at once is one valid edit', async () => {
  assert.deepEqual(planFlowEdits(gold, drawn(gold)).changes, []);
  const g = drawn(gold);
  node(g, LOG.id).label = 'Made-up: log';
  node(g, VALIDATE.id).laneId = 'r-lead';
  g.lanes.find(l => l.id === 'r-buyer')!.name = 'Made-up: Purchasing';
  g.nodes.push({ id: 'Activity_x', kind: 'task', label: 'Made-up: extra', laneId: 'r-clerk' });
  g.edges.push({ id: 'Flow_x', from: LOG.id, to: 'Activity_x' }, { id: 'Flow_y', from: 'Activity_x', to: 'e-returned', label: 'Made-up: done' });
  const m = applyFlowPlan(gold, planFlowEdits(gold, g)).model;
  assert.ok(validateModel(m).valid);
  assert.deepEqual(planFlowEdits(m, drawn(m)).changes, [], 'drawn again from the saved process, the editor shows no change');
});
