// The lists write the hours a year as the Assessment page's Value does (overnight plan of 13 December 2026, third chat,
// block 4): a calculated range whole, an upper bound as "Up to". Made-up figures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyModel } from '../processModel/empty.ts';
import { addStep, setProcessMetric, setStepTrait, setTypicalTrait } from '../processModel/patch.ts';
import { assessProcess } from './process.ts';
import { buildPortfolio, hoursFigure, processCard } from './portfolio.ts';

test('a calculated range is written whole on the card and in the Portfolio, as on the Assessment page', () => {
  let m = addStep(emptyModel('Made-up claims'), { step: { name: 'Made-up check', taskType: 'user' } }).model;
  for (const [trait, value] of [['rulesComplete', true], ['input', 'structured'], ['judgment', false], ['physical', false]] as const) m = setTypicalTrait(m, { trait, value }).model;
  m = setProcessMetric(m, { kind: 'volume', value: 5000, period: 'month' }).model;
  m.meta.metrics[0]!.range = [4000, 5000];
  m = setStepTrait(m, { stepId: m.steps[0]!.id, trait: 'effortMinutes', value: 6 }).model;
  m = setStepTrait(m, { stepId: m.steps[0]!.id, trait: 'sharePercent', value: 100 }).model;
  const a = assessProcess(m);
  assert.deepEqual(a.priority.value.value!.hours, [4800, 6000]);
  assert.equal(hoursFigure(processCard(a)!), '4,800–6,000');
  assert.equal(hoursFigure(buildPortfolio([{ id: 'x', name: 'x', assessment: a }]).rows[0]!), '4,800–6,000');
});

test('an upper bound says "Up to"; one figure stays one; not known is null', () => {
  assert.equal(hoursFigure({ hours: 13760, low: 0, exact: false }), 'Up to 13,760');
  assert.equal(hoursFigure({ hours: 6000, low: 6000, exact: true }), '6,000');
  assert.equal(hoursFigure({ hours: 40, low: 12.5, exact: true }), '12.5–40.0');
  assert.equal(hoursFigure({ hours: null, exact: false }), null);
});
