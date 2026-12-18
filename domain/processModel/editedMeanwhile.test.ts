// Two people change the same thing at once (the review of the evening of 12 December 2026, third chat, block 3), on
// the made-up invoice sample: different things never stop the second edit; the same thing changed differently does,
// and says what and how it reads now.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from './types.ts';
import { addRole, addStep, moveStep, removeStep, setStepTrait, updateFact } from './patch.ts';
import { editedMeanwhile, editedMeanwhileLine } from './editedMeanwhile.ts';

const gold: ProcessModel = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const [s1, s2, s3] = gold.steps;
const rename = (id: string, name: string) => (m: ProcessModel) => updateFact(m, { target: { kind: 'step', id, field: 'name' }, value: name });

test('different things: the second edit goes on', () => {
  const theirs = rename(s1!.id, 'Their made-up name')(gold).model;
  assert.deepEqual(editedMeanwhile(gold, theirs, rename(s2!.id, 'My made-up name')), [], 'two steps renamed');
  assert.deepEqual(editedMeanwhile(gold, theirs, m => updateFact(m, { target: { kind: 'step', id: s1!.id, field: 'description' }, value: 'Made up: my description.' })), [], 'one step, two fields');
  assert.deepEqual(editedMeanwhile(gold, theirs, m => addStep(m, { step: { name: 'My made-up step', taskType: 'user' } as never, after: s3!.id })), [], 'a step added');
  const added = addStep(gold, { step: { name: 'Their made-up step', taskType: 'user' } as never, after: s3!.id }).model;
  assert.deepEqual(editedMeanwhile(gold, added, m => addStep(m, { step: { name: 'My made-up step', taskType: 'user' } as never, after: s3!.id })), [], 'both added a step: both are kept');
  assert.deepEqual(editedMeanwhile(gold, added, m => addRole(m, { name: 'Made-up reviewer', kind: 'human' } as never)), [], 'a role added');
  assert.deepEqual(editedMeanwhile(gold, theirs, m => moveStep(m, { stepId: s3!.id, before: s2!.id })), [], 'a step moved');
  assert.deepEqual(editedMeanwhile(gold, theirs, m => setStepTrait(m, { stepId: s2!.id, trait: 'minutes' as never, value: 4 })), [], 'a fact of another step');
});

test('the same thing, changed differently: the second is stopped, and told what it reads now', () => {
  const theirs = rename(s1!.id, 'Their made-up name')(gold).model;
  const found = editedMeanwhile(gold, theirs, rename(s1!.id, 'My made-up name'));
  assert.deepEqual(found.map(f => f.at), [`.steps[${s1!.id}].name`]);
  assert.equal(found[0]!.what, `the name of step "${s1!.name}"`);
  assert.equal(found[0]!.now, 'Their made-up name');
  assert.equal(editedMeanwhileLine(found), `Someone else changed the name of step "${s1!.name}" a moment ago, in another window or by someone else: it now reads "Their made-up name". Your change was not saved, so theirs stands and is shown here. Make your change again if it should still stand.`);
  // The same change made by both is no conflict.
  assert.deepEqual(editedMeanwhile(gold, theirs, rename(s1!.id, 'Their made-up name')), []);
  // A step removed meanwhile, which I renamed: told too.
  const gone = removeStep(gold, { stepId: s2!.id }).model;
  const removed = editedMeanwhile(gold, gone, rename(s2!.id, 'My made-up name'));
  assert.deepEqual(removed.map(f => [f.what, f.gone]), [[`step "${s2!.name}"`, true]]);
  assert.match(editedMeanwhileLine(removed), new RegExp(`^Someone else removed step "${s2!.name}" a moment ago, in another window or by someone else\\. Your change was not saved`));
  // The objective, set by both.
  const obj = (v: string) => (m: ProcessModel) => updateFact(m, { target: { kind: 'meta', field: 'objective' }, value: v });
  assert.deepEqual(editedMeanwhile(gold, obj('Made up: theirs.')(gold).model, obj('Made up: mine.')).map(f => f.what), ['the objective']);
});

test('an edit that cannot be applied to what the person saw finds nothing (the editor says why itself)', () => {
  assert.deepEqual(editedMeanwhile(gold, gold, rename('no-such-step', 'x')), []);
});
