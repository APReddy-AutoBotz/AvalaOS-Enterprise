// A step dragged into another role's column is done by that role (night plan 2 of 13 December 2026, third chat: found by
// the sweep of map edits). The editor lists "Move "Validate vendor" to AP Team Lead", but the step kept the AP Clerk as
// well, so the process document's table said "AP Team Lead, AP Clerk". The column is the step's first role: a move
// replaces it, as a step dragged out of every column already loses it. Other roles of the step stay. Made-up edits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { modelToBpmnVertical } from './svg.ts';
import { parseBpmn } from './bpmn.ts';
import { applyFlowPlan, planFlowEdits } from './edit.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const moved = (m: ProcessModel, stepId: string, lane: string) => {
  const g = parseBpmn(modelToBpmnVertical(m));
  g.nodes.find(n => n.id === stepId)!.laneId = lane;
  const plan = planFlowEdits(m, g);
  return { plan, after: applyFlowPlan(m, plan).model.steps.find(s => s.id === stepId)! };
};

test('a step moved to another lane is done by that role, not by both', () => {
  const v = gold.steps.find(s => s.name === 'Validate vendor')!;
  assert.deepEqual(v.roleIds, ['r-clerk']);
  const { plan, after } = moved(gold, v.id, 'r-lead');
  assert.ok(plan.changes.includes('Move "Validate vendor" to AP Team Lead'));
  assert.deepEqual(after.roleIds, ['r-lead']);
});

test('a step with a second role keeps it when moved; moved onto its second role, that role leads alone', () => {
  const m: ProcessModel = JSON.parse(JSON.stringify(gold));
  const v = m.steps.find(s => s.name === 'Validate vendor')!;
  v.roleIds = ['r-clerk', 'r-buyer'];
  assert.deepEqual(moved(m, v.id, 'r-lead').after.roleIds, ['r-lead', 'r-buyer']);
  assert.deepEqual(moved(m, v.id, 'r-buyer').after.roleIds, ['r-buyer']);
});
