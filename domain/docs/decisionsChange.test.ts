// The stored decisions saved from any screen (round 2 of 10 to 11 December 2026, block 1): what each person changed,
// in words, and mine put over theirs without taking back what they did and I did not touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDecisions, type Decisions } from '../assess/decisions.ts';
import { decisionsChanged, mineOverTheirs, stepNamer, DECISIONS_WORDS } from './decisionsChange.ts';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { orderedSteps } from '../processModel/selectors.ts';

const sampleModel = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

const step = (stepId: string, approach: string, rationale: string) => ({ stepId, approach: approach as never, rationale, by: 'Asha', at: '2026-12-11T00:00:00Z' });
const read: Decisions = { ...emptyDecisions(), overrides: { s1: step('s1', 'rpa', 'Stable screens') } };

test('mine over theirs: my change on top, theirs kept where I changed nothing', () => {
  const mine: Decisions = { ...read, overrides: { ...read.overrides, s2: step('s2', 'api', 'The API is live') } };
  const theirs: Decisions = { ...read, overrides: { ...read.overrides, s3: step('s3', 'human', 'Judgement') }, map: { shape: 'simple', by: 'Ravi', at: 'x' } };
  const out = mineOverTheirs(read, mine, theirs);
  assert.deepEqual(Object.keys(out.overrides).sort(), ['s1', 's2', 's3']);
  assert.equal(out.map?.shape, 'simple', 'their shape stays: I did not choose one');
  // Fails if mine is saved whole: their step 3 and their shape would be lost.
  assert.notDeepEqual(out, mine);
});

test('mine over theirs: a choice I took back goes, even when they kept it', () => {
  const mine: Decisions = { ...read, overrides: {} };
  const theirs: Decisions = { ...read, rate: { amount: 40, currency: 'EUR', enteredBy: 'Ravi' } };
  const out = mineOverTheirs(read, mine, theirs);
  assert.deepEqual(out.overrides, {});
  assert.equal(out.rate?.amount, 40);
});

test('mine over theirs: where we both changed the same thing, mine wins, since I chose to save over it', () => {
  const mine: Decisions = { ...read, overrides: { s1: step('s1', 'api', 'Mine') }, costs: { build: 1000, running: null, enteredBy: 'Asha' } };
  const theirs: Decisions = { ...read, overrides: { s1: step('s1', 'agent', 'Theirs') }, costs: { build: 5, running: 5, enteredBy: 'Ravi' } };
  const out = mineOverTheirs(read, mine, theirs);
  assert.equal(out.overrides.s1?.rationale, 'Mine');
  assert.equal(out.costs?.build, 1000);
});

test('what changed, in words, with steps named as the screens number them', () => {
  const m = sampleModel();
  const name = stepNamer(m);
  const first = orderedSteps(m)[0]!;
  const from: Decisions = emptyDecisions();
  const to: Decisions = { overrides: { [first.id]: step(first.id, 'rpa', 'Stable screens') }, rate: { amount: 1200, currency: 'INR', enteredBy: 'Asha' }, costs: null, map: { shape: 'simple', by: 'Asha', at: 'x' } };
  const lines = decisionsChanged(from, to, name);
  assert.equal(lines.length, 3);
  assert.match(lines[0]!, new RegExp(`^Step 1, ${first.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: `));
  assert.match(lines[0]!, /because "Stable screens"\.$/);
  assert.equal(lines[1], 'Cost of an hour: INR 1,200.');
  assert.equal(lines[2], 'Maps drawn as: Simple flow.');
  assert.deepEqual(decisionsChanged(to, from, name), [DECISIONS_WORDS.stepBack(name(first.id)), DECISIONS_WORDS.rateGone, DECISIONS_WORDS.mapGone]);
  assert.deepEqual(decisionsChanged(to, to, name), []);
  assert.equal(name('gone'), DECISIONS_WORDS.stepGone);
});
