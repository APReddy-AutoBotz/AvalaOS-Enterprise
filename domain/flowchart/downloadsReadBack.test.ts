// The maps' downloads read back (the review of the evening of 12 December 2026, "Next blocks", third chat, block 2).
// For every made-up process the repository holds, the files Flows downloads (the BPMN file and the draw.io file, with
// its As-Is and To-Be pages) and the BPMN the flow editor opens are read by our own readers, the ones the Sources stage
// uses for an uploaded map, and compared with what the process itself holds, not with the graph the writers start
// from: every step by name in its role's lane, every role that does a step, every decision point with its question
// and kind, the start and end, and every path between them with its label. A difference the downloads have on
// purpose is named in `NAMED`, with why; anything else fails. The map's shape (swimlanes or a simple flow) changes
// the picture on Flows only: neither writer takes it, so each file is the same whichever shape a person chose.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { bigModel } from '../docs/bigModel.ts';
import { largeModel } from '../docs/largeModel.ts';
import { hrModel } from '../../eval/ask/hr/model.ts';
import { assessProcess } from '../assess/process.ts';
import { modelToBpmn, parseBpmn } from './bpmn.ts';
import { parseDrawio } from './drawio.ts';
import { drawioPages, modelToDrawio } from './drawioOut.ts';
import type { FlowGraph } from './graph.ts';
import { modeFromScore, modelToBpmnVertical } from './svg.ts';

const read = (p: string): ProcessModel => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const MODELS: [string, ProcessModel][] = [
  ['big (made up, 150 steps)', bigModel()], ['large (made up)', largeModel()],
  ...['ap-invoice', 'badge-tool', 'onboarding', 'refunds'].map((c): [string, ProcessModel] => [`${c} (made up)`, read(`eval/corpus/${c}/expected.model.json`)]),
  ['the demo\'s sample', (JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8')) as { revisions: { model: ProcessModel }[] }).revisions[0]!.model],
  ['onboarding for Ask Avala (made up)', hrModel()],
];

/** What the process holds, in the words a map shows. */
export function held(m: ProcessModel, typed = false) {
  const role = new Map(m.roles.map(r => [r.id, r.name.trim()]));
  const name = new Map<string, string>([
    ...m.events.map(e => [e.id, `${e.kind}:${e.name.trim()}`] as [string, string]),
    ...m.steps.map(s => [s.id, `step:${s.name.trim()}`] as [string, string]),
    ...m.gateways.map(g => [g.id, `decision:${g.question.trim()}`] as [string, string]),
  ]);
  return {
    steps: m.steps.map(s => `${s.name.trim()} @ ${s.roleIds[0] ? role.get(s.roleIds[0]) : '(no role)'}${typed ? ` <${s.taskType}>` : ''}`).sort(),
    roles: [...new Set(m.steps.flatMap(s => s.roleIds).map(r => role.get(r)!))].sort(),
    decisions: m.gateways.map(g => `${g.question.trim()} (${g.type})`).sort(),
    events: m.events.map(e => `${e.kind}:${e.name.trim()}`).sort(),
    paths: m.flows.map(f => `${name.get(f.from)} -> ${name.get(f.to)}${f.label?.trim() ? ` [${f.label.trim()}]` : ''}`).sort(),
  };
}

/** What a file read back shows, in the same words. `typed`: the reader keeps a decision's kind (BPMN does). */
export function shown(g: FlowGraph, typed: boolean) {
  const lane = new Map(g.lanes.map(l => [l.id, l.name.trim()]));
  const kindOf = (k: string) => (k === 'task' || k === 'subprocess' ? 'step' : k === 'gateway' ? 'decision' : k);
  const name = new Map(g.nodes.map(n => [n.id, `${kindOf(n.kind)}:${n.label.trim()}`]));
  const tasks = g.nodes.filter(n => n.kind === 'task' || n.kind === 'subprocess');
  return {
    steps: tasks.map(n => `${n.label.trim()} @ ${n.laneId ? lane.get(n.laneId) : '(no role)'}${typed ? ` <${n.taskType ?? '?'}>` : ''}`).sort(),
    roles: [...new Set(tasks.flatMap(n => (n.laneId ? [lane.get(n.laneId)!] : [])))].sort(),
    decisions: g.nodes.filter(n => n.kind === 'gateway').map(n => `${n.label.trim()} (${typed ? n.gatewayType ?? '?' : 'exclusive'})`).sort(),
    events: g.nodes.filter(n => n.kind === 'start' || n.kind === 'end').map(n => `${n.kind}:${n.label.trim()}`).sort(),
    paths: g.edges.map(e => `${name.get(e.from)} -> ${name.get(e.to)}${e.label?.trim() ? ` [${e.label.trim()}]` : ''}`).sort(),
  };
}

/** Each part's items the process holds and the file does not show, and the other way round. */
export function differences(h: ReturnType<typeof held>, s: ReturnType<typeof shown>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(h) as (keyof typeof h)[]) {
    const left = [...h[k]], right = [...s[k]];
    for (const x of h[k]) { const i = right.indexOf(x); if (i >= 0) { right.splice(i, 1); left.splice(left.indexOf(x), 1); } }
    for (const x of left) out.push(`${k}: held, not shown: ${x}`);
    for (const x of right) out.push(`${k}: shown, not held: ${x}`);
  }
  return out;
}

/** The files a person gets for a process, each read back by the reader the Sources stage uses. */
async function readBack(m: ProcessModel): Promise<[string, FlowGraph, boolean][]> {
  const modes = new Map(assessProcess(m).steps.map(s => [s.stepId, modeFromScore(s.winner, s.alreadyAutomated, s.human)]));
  const pages = drawioPages(modelToDrawio(m, [{ name: 'As-Is map' }, { name: 'To-Be map', modes }]));
  return [
    ['the BPMN download', parseBpmn(modelToBpmn(m)), true],
    ['the flow editor\'s BPMN', parseBpmn(modelToBpmnVertical(m)), true],
    ...await Promise.all(pages.map(async (p): Promise<[string, FlowGraph, boolean]> => [`draw.io, ${p.name}`, await parseDrawio(p.file), false])),
  ];
}

test('every made-up process: each download read back shows what the process holds', async () => {
  const found: string[] = [];
  for (const [name, m] of MODELS) {
    for (const [file, g, typed] of await readBack(m)) {
      for (const d of differences(held(m, typed), shown(g, typed))) found.push(`${name}, ${file}: ${d}`);
      for (const w of g.warnings) found.push(`${name}, ${file}: warning: ${w}`);
    }
  }
  assert.deepEqual(found, []);
});

/** The invoice sample with what the made-up processes do not have: a parallel decision, a step two roles do (the
 * second a role that does nothing else), names and a path label with characters a file escapes, and an exception
 * path. */
function awkward(): ProcessModel {
  const m: ProcessModel = structuredClone(MODELS.find(([n]) => n.startsWith('ap-invoice'))![1]);
  m.gateways[0]!.type = 'parallel';
  const idle = m.roles.find(r => !m.steps.some(s => s.roleIds.includes(r.id)))!;
  m.steps[0]!.roleIds.push(idle.id);
  m.steps[1]!.name = 'Check < 5% & "match" before posting';
  m.gateways[1]!.question = "Supplier's VAT number valid? (>= 2 checks)";
  m.flows.find(f => f.label)!.label = 'Yes, & within <5 days>';
  return m;
}

test('the awkward cases: each download shows them, with two differences named (a second role, and a parallel decision in draw.io)', async () => {
  const m = awkward();
  const found: string[] = [];
  for (const [file, g, typed] of await readBack(m)) {
    for (const d of differences(held(m, typed), shown(g, typed))) found.push(`${file}: ${d}`);
    for (const w of g.warnings) found.push(`${file}: warning: ${w}`);
  }
  const parallel = `${m.gateways[0]!.question.trim()}`;
  const second = m.roles.find(r => r.id === m.steps[0]!.roleIds[1])!.name;
  assert.deepEqual(found, [
    // 1. A step's lane is its first role. A role that does a step only as its second role is in no file, as on the
    //    map on Flows (a role that does no step is not held as doing one, so it is not counted here).
    `the BPMN download: roles: held, not shown: ${second}`,
    `the flow editor's BPMN: roles: held, not shown: ${second}`,
    // 2. draw.io has no mark for a parallel decision in the shape we write (a rhombus), so the page shows it as any
    //    decision; the map on Flows draws a plus. The BPMN files keep it (parallelGateway).
    `draw.io, As-Is map: roles: held, not shown: ${second}`,
    `draw.io, As-Is map: decisions: held, not shown: ${parallel} (parallel)`,
    `draw.io, As-Is map: decisions: shown, not held: ${parallel} (exclusive)`,
    `draw.io, To-Be map: roles: held, not shown: ${second}`,
    `draw.io, To-Be map: decisions: held, not shown: ${parallel} (parallel)`,
    `draw.io, To-Be map: decisions: shown, not held: ${parallel} (exclusive)`,
  ]);
});

test('a line break in a name reads back as a space in every file (names typed on the screens hold none)', async () => {
  const m: ProcessModel = structuredClone(MODELS.find(([n]) => n.startsWith('ap-invoice'))![1]);
  m.steps[2]!.name = 'Enter the invoice\nin the ERP';
  for (const [file, g] of await readBack(m)) assert.ok(g.nodes.some(n => n.label === 'Enter the invoice in the ERP'), file);
});

test('draw.io: an exception path is dashed, as the map on Flows draws it; the others are not', () => {
  for (const [name, m] of MODELS) {
    const exception = new Set(m.flows.filter(f => f.isException).map(f => `c-${f.id}`.replace(/[^\w.:-]/g, '_')));
    for (const p of drawioPages(modelToDrawio(m, [{ name: 'As-Is map' }]))) {
      const edges = [...p.file.matchAll(/<mxCell id="([^"]+)"[^>]*style="([^"]*)"[^>]*edge="1"/g)];
      assert.equal(edges.length, m.flows.length, name);
      for (const [, id, style] of edges) assert.equal(/(^|;)dashed=1(;|$)/.test(style!), exception.has(id!), `${name}: ${id}`);
    }
  }
});
