// Two paths drawn between the same two shapes are saved as one (night plan 2 of 13 December 2026, third chat: found by
// the canvas sweep of map edits). Deleting a step on the canvas joins its neighbours, as the editor does for a step
// with one path in and one out; where its neighbours were already joined, two paths then run between them. Save was
// refused with "There is already a flow from g-paper to s-log", naming the process's inner ids, and nothing could be
// saved until the person found the second arrow. Now the path already in the process is kept, the other is left
// out, and the review says so in words. Made-up edits on the invoice sample.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { validateModel } from '../processModel/validate.ts';
import { modelToBpmnVertical } from './svg.ts';
import { parseBpmn } from './bpmn.ts';
import { applyFlowPlan, planFlowEdits } from './edit.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

test('a step deleted on the canvas, its neighbours joined where they already were: one path kept, said in words, saved', () => {
  const g = parseBpmn(modelToBpmnVertical(gold));
  // As the editor deletes "Scan paper invoice": its path in ("Yes") is carried on to where its path out went.
  g.nodes = g.nodes.filter(n => n.id !== 's-scan');
  g.edges = g.edges.filter(e => e.from !== 's-scan');
  g.edges.find(e => e.id === 'f-03')!.to = 's-log';
  g.edges.find(e => e.id === 'f-02')!.label = 'Made-up: on paper or not';
  const plan = planFlowEdits(gold, g);
  assert.ok(plan.warnings.includes('Two paths are drawn from "Paper invoice?" to "Log invoice": they are saved as one, labelled "Made-up: on paper or not".'), JSON.stringify(plan.warnings));
  const m = applyFlowPlan(gold, plan).model;
  assert.ok(validateModel(m).valid);
  assert.deepEqual(m.flows.filter(f => f.from === 'g-paper' && f.to === 's-log').map(f => [f.id, f.label]), [['f-02', 'Made-up: on paper or not']]);
  assert.equal(m.steps.some(s => s.id === 's-scan'), false);
});

test('two new paths between two new shapes: one kept', () => {
  const g = parseBpmn(modelToBpmnVertical(gold));
  g.nodes.push({ id: 'Activity_a', kind: 'task', label: 'Made-up: A', laneId: 'r-clerk' }, { id: 'Activity_b', kind: 'task', label: 'Made-up: B', laneId: 'r-clerk' });
  g.edges.push({ id: 'Flow_1', from: 's-log', to: 'Activity_a' }, { id: 'Flow_2', from: 'Activity_a', to: 'Activity_b' }, { id: 'Flow_3', from: 'Activity_a', to: 'Activity_b', label: 'Made-up: again' }, { id: 'Flow_4', from: 'Activity_b', to: 'e-returned' });
  const plan = planFlowEdits(gold, g);
  assert.equal(plan.changes.filter(c => c.startsWith('Connect "Made-up: A" to "Made-up: B"')).length, 1);
  const m = applyFlowPlan(gold, plan).model;
  assert.ok(validateModel(m).valid);
  const a = m.steps.find(s => s.name === 'Made-up: A')!.id, b = m.steps.find(s => s.name === 'Made-up: B')!.id;
  assert.equal(m.flows.filter(f => f.from === a && f.to === b).length, 1);
});
