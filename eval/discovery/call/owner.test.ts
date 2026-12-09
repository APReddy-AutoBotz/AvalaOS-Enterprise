import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { CompareResult, Outcome } from './compare.ts';
import { OWNER_SET, ownerReadout, renderOwner } from './owner.ts';

const result = (id: string, alone: Outcome, together: Outcome): CompareResult => ({
  id, questions: 1, notRead: 0, byKey: { [OWNER_SET.key]: { alone, together } },
  alone: { right: { stated: 0, inferred: 0 }, wrong: { stated: 0, inferred: 0 }, missed: 0, rightlyEmpty: 0, tokens: 0, calls: 0, failures: 0 },
  together: { right: { stated: 0, inferred: 0 }, wrong: { stated: 0, inferred: 0 }, missed: 0, rightlyEmpty: 0, tokens: 0, calls: 0, failures: 0 },
});

test('met: the task\'s owner never offered, the process\'s owner found in every read that says it', () => {
  const r = ownerReadout([result('O1', 'rightlyEmpty', 'rightlyEmpty'), result('O2', 'right', 'right'), result('O3', 'right', 'right')]);
  assert.deepEqual(r, { taskTaken: 0, processFound: 4, processReads: 4, failed: 0, missingCases: [], passed: true });
  assert.match(renderOwner(r), /Target met\./);
});

test('not met: the walk\'s fault (O1 offers the coordinator), a miss where the owner is said, a failed read, a case not read', () => {
  assert.equal(ownerReadout([result('O1', 'wrong', 'rightlyEmpty'), result('O2', 'right', 'right'), result('O3', 'right', 'right')]).taskTaken, 1);
  assert.equal(ownerReadout([result('O1', 'rightlyEmpty', 'rightlyEmpty'), result('O2', 'missed', 'right'), result('O3', 'right', 'right')]).passed, false);
  // In O3 both are said: offering the task's owner is wrong, and counts once for each way of reading.
  const both = ownerReadout([result('O1', 'rightlyEmpty', 'rightlyEmpty'), result('O2', 'right', 'right'), result('O3', 'wrong', 'wrong')]);
  assert.deepEqual([both.taskTaken, both.processFound, both.passed], [2, 2, false]);
  assert.equal(ownerReadout([result('O1', 'failed', 'rightlyEmpty'), result('O2', 'right', 'right'), result('O3', 'right', 'right')]).passed, false);
  const missing = ownerReadout([result('O2', 'right', 'right'), result('O3', 'right', 'right')]);
  assert.deepEqual([missing.missingCases, missing.passed], [['O1'], false]);
  assert.match(renderOwner(missing), /Target NOT MET\.[\s\S]*|cases not read: O1/);
});

test('the hand-written answers agree with the cases: O1 says no process owner; O2 and O3 name Ruth, Head of People', () => {
  const answers = JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8')).cases as { id: string; draft: string; expected: Record<string, unknown> }[];
  const of = (id: string) => answers.find(a => a.id === id)!;
  for (const id of OWNER_SET.cases) assert.equal(of(id).draft, 'D3', id);
  assert.equal(of('O1').expected[OWNER_SET.key], null);
  for (const id of OWNER_SET.processSaid) assert.deepEqual(of(id).expected[OWNER_SET.key], ['ruth', 'head of people']);
  // O1 and O3 name the task's owner in their notes; only O3 and O2 name the process's.
  const notes = (id: string) => readFileSync(new URL(`./${id.toLowerCase()}-notes.txt`, import.meta.url), 'utf8');
  for (const id of OWNER_SET.taskSaid) assert.match(notes(id), /owns scheduling the orientation meetings/);
  assert.doesNotMatch(notes('O1'), /Head of People/);
});

test('the report holds numbers and the made-up cases\' ids only', () => {
  const text = renderOwner(ownerReadout([result('O1', 'wrong', 'rightlyEmpty'), result('O2', 'right', 'right'), result('O3', 'right', 'missed')]));
  assert.doesNotMatch(text, /Ruth|Priya|coordinator|orientation/i);
});

test('an owner answer that names the task\'s owner is wrong, even beside the process\'s (review chat, 9 December 2026)', async () => {
  const { scoreAnswer } = await import('./compare.ts');
  const { rightAnswer } = await import('./replay.ts');
  const answers = JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8')).cases as import('./replay.ts').CallAnswers[];
  const tally = () => ({ right: { stated: 0, inferred: 0 }, wrong: { stated: 0, inferred: 0 }, missed: 0, rightlyEmpty: 0, tokens: 0, calls: 0, failures: 0 });
  for (const id of OWNER_SET.cases) {
    const a = answers.find(x => x.id === id)!;
    assert.deepEqual(a.wrongIf?.[OWNER_SET.key], ['priya', 'coordinator'], id);
  }
  const o3 = answers.find(x => x.id === 'O3')!;
  const score = (display: string) => scoreAnswer(tally(), o3.expected[OWNER_SET.key]!, { display, certainty: 'stated' }, o3.wrongIf?.[OWNER_SET.key]);
  // The review chat's case: both people named. The task's owner beside the process's is still the fault.
  assert.equal(score('Priya and Ruth'), 'wrong');
  assert.equal(score('Ruth, Head of People; Priya the HR coordinator runs orientation'), 'wrong');
  assert.equal(score('The HR coordinator'), 'wrong');
  assert.equal(score('Ruth Okafor, Head of People'), 'right');
  // The replay's own judging (its measures and its dry-run log) uses the same rule.
  assert.equal(rightAnswer(o3, OWNER_SET.key, 'Priya and Ruth'), false);
  assert.equal(rightAnswer(o3, OWNER_SET.key, 'Ruth, Head of People'), true);
  // So the owner readout fails a run that offers both people in O3.
  const both = ownerReadout([result('O1', 'rightlyEmpty', 'rightlyEmpty'), result('O2', 'right', 'right'), result('O3', score('Priya and Ruth'), 'right')]);
  assert.deepEqual([both.taskTaken, both.passed], [1, false]);
});
