import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checksWhole, isOwnerOrObjective, speaksOfProcess } from './wholeProcess.ts';

// Moved unchanged from domain/meeting/review.ts (plan `claude/whole-process-check-plan-1-dec.md`, 1 December 2026).
test('speaksOfProcess: the word "process", or the name; not "processing" alone', () => {
  assert.equal(speaksOfProcess('Priya owns the onboarding process end to end', 'Employee onboarding'), true);
  assert.equal(speaksOfProcess('She owns all our processes.', 'Employee onboarding'), true);
  assert.equal(speaksOfProcess('Priya owns employee onboarding.', 'Employee onboarding (made-up)'), true);
  assert.equal(speaksOfProcess('The HR coordinator owns scheduling the orientation meetings', 'Employee onboarding'), false);
  assert.equal(speaksOfProcess('She runs the processing team.', 'Employee onboarding'), false);
});

test('checksWhole: only the owner or the objective, from a quote that does not speak of the process', () => {
  const owner = { kind: 'meta' as const, field: 'owner' }, objective = { kind: 'meta' as const, field: 'objective' };
  const TASK = 'The HR coordinator owns scheduling the orientation meetings';
  assert.equal(checksWhole(owner, TASK, 'Employee onboarding'), true);
  assert.equal(checksWhole(objective, 'The goal of the match is to stop paying twice.', 'Vendor invoice processing'), true);
  assert.equal(checksWhole(owner, 'Priya owns the onboarding process end to end.', 'Employee onboarding'), false);
  assert.equal(checksWhole({ kind: 'step' as const, id: 's-1', field: 'roleIds' }, TASK, 'Employee onboarding'), false, 'any other question is unchanged');
  assert.equal(checksWhole(undefined, TASK, 'Employee onboarding'), false);
  assert.deepEqual([isOwnerOrObjective(owner), isOwnerOrObjective(objective), isOwnerOrObjective({ kind: 'meta' as const, field: 'flow' })], [true, true, false]);
});
