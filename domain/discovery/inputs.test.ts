// Package B, pull request 1: input cards ask the inputs the assessment lists, with the Inputs view's
// fields and operations; a period said in words is read by a rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { processMetric } from '../processModel/selectors.ts';
import { setPurpose } from '../processModel/patch.ts';
import { inputCards, inputEdit, periodFrom, type InputCard } from './inputs.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const cardOf = (m: ProcessModel, id: string) => inputCards(m, assessProcess(m)).find(c => c.inputId === id) as InputCard | undefined;

test('the sample: one card per input the assessment lists, in its order, each with a gap and a target', () => {
  const a = assessProcess(gold);
  const cards = inputCards(gold, a);
  assert.deepEqual(cards.map(c => c.inputId), a.priority.nextInputs.map(n => n.id).filter(id => cards.some(c => c.inputId === id)));
  assert.deepEqual(cards.map(c => c.inputId), ['time', 'change', 'api', 'fact']);
  assert.ok(cards.every(c => c.question.length <= 200));
  for (const c of cards) {
    assert.equal(c.group, 'input');
    assert.equal(c.answer, 'field');
    assert.equal(c.origin.kind, 'gap');
    assert.match(c.origin.kind === 'gap' ? c.origin.gap : '', /^Not recorded yet: /);
  }
});

test('each field writes with the Inputs view\'s operation; an incomplete answer writes nothing', () => {
  const a = assessProcess(gold);
  for (const c of inputCards(gold, a)) {
    const f = c.field;
    if (f.kind === 'figure') {
      assert.equal(inputEdit(c, {}), null);
      if (f.period) assert.equal(inputEdit(c, { number: 500 }), null, 'a volume needs its period');
      const m = inputEdit(c, { number: 500, period: 'month', unit: 'minutes' })!(gold).model;
      assert.equal(processMetric(m, f.metric)!.value, 500);
    } else if (f.kind === 'change') {
      assert.equal(inputEdit(c, {}), null);
      assert.equal(inputEdit(c, { level: 'minor' })!(gold).model.meta.profile!.processChange!.value, 'minor');
    } else if (f.kind === 'api') {
      assert.equal(inputEdit(c, { covers: [] }), null);
      const m = inputEdit(c, { covers: [f.stepIds[0]!] })!(gold).model;
      assert.notDeepEqual(m.systems.find(s => s.id === f.systemId)!.access, gold.systems.find(s => s.id === f.systemId)!.access);
    } else if (f.kind === 'fact') {
      assert.equal(inputEdit(c, { pick: 'nonsense' }), null);
      const m = inputEdit(c, { pick: f.choices[0]![0] })!(gold).model;
      assert.notDeepEqual(m, gold);
    } else if (f.kind === 'per_step') {
      const m = inputEdit(c, { perStep: { [f.stepIds[0]!]: 4 } })!(gold).model;
      assert.equal(m.steps.find(s => s.id === f.stepIds[0])!.traits![f.trait]!.value, 4);
    }
  }
});

test('a volume said in words: the period from the words, or asked with the field', () => {
  const c = cardOf(gold, 'volume');
  if (c) {
    const said = 'We get about 1,200 invoices a month.';
    const m = inputEdit(c, { number: 1200, period: periodFrom(said)! })!(gold).model;
    assert.equal(processMetric(m, 'volume')!.unit, 'cases/month');
  }
  assert.equal(periodFrom('about 500 a month'), 'month');
  assert.equal(periodFrom('roughly 40 per week'), 'week');
  assert.equal(periodFrom('12,000 annually'), 'year');
  assert.equal(periodFrom('every day around 60'), 'day');
  assert.equal(periodFrom('quarterly, 3,000'), 'quarter');
  assert.equal(periodFrom('about 500'), null, 'no period: the field asks');
  assert.equal(periodFrom('40 a week, so about 160 a month'), null, 'two periods: the field asks');
  assert.equal(periodFrom('the monthly close'), 'month');
});

test('a process documented as it is gets no input card', () => {
  const m = setPurpose(gold, { value: 'as_is', by: 'u1', at: '2026-11-23T10:00:00.000Z' }).model;
  assert.deepEqual(inputCards(m, assessProcess(m)), []);
});

// Review chat's walk, 29 November 2026: on a process with no application, "Do you expect the process to change …?" was
// asked again after it was answered, because the need waited on the applications' half too and the card asked only
// the process's. The card asks only the half or halves still to say; with no application recorded, never the applications'.
test('change expected: the card asks only the half still to say, the applications by name, and none about applications when none is recorded', async () => {
  const { setProfileFact } = await import('../processModel/patch.ts');
  const apps = [...new Set(gold.steps.flatMap(s => s.systemIds))];
  assert.ok(apps.length > 1, 'the sample\'s steps use applications');
  // Both halves unknown: one card, both halves, the applications named.
  const both = cardOf(gold, 'change')!;
  assert.equal(both.question, 'Do you expect the process, or the applications it uses, to change in the next six months?');
  assert.equal(both.field.kind === 'change' && both.field.process, true);
  const named = both.field.kind === 'change' ? both.field.systems : [];
  assert.ok(named.length > 0 && named.every(x => gold.systems.some(y => y.id === x.id && y.name === x.name)));
  assert.equal(both.origin.kind === 'gap' && both.origin.gap, 'Not recorded yet: change expected in the next six months.');
  // Both picked: both recorded. One picked: that half, and the card asks the other in its own words.
  const two = inputEdit(both, { level: 'minor', systemLevel: 'none' })!(gold).model;
  assert.deepEqual([two.meta.profile?.processChange?.value, two.meta.profile?.systemChange?.value], ['minor', 'none']);
  assert.equal(cardOf(two, 'change'), undefined);
  assert.equal(inputEdit(both, {}), null);
  const half = inputEdit(both, { level: 'minor' })!(gold).model;
  assert.equal(half.meta.profile?.systemChange?.value ?? null, null);
  const apps2 = cardOf(half, 'change')!;
  assert.match(apps2.question, /^Do you expect .+ to change in the next six months\?$/);
  assert.ok(!apps2.question.includes('the process'));
  assert.ok(named.slice(0, 2).every(x => apps2.question.includes(x.name)), apps2.question);
  assert.deepEqual(apps2.target, { kind: 'meta', field: 'profile.systemChange' });
  assert.equal(apps2.origin.kind === 'gap' && apps2.origin.gap, 'Not recorded yet: change expected in the applications in the next six months.');
  assert.equal(inputEdit(apps2, { level: 'major' }), null, 'the process half is not asked again');
  assert.equal(inputEdit(apps2, { systemLevel: 'major' })!(half).model.meta.profile?.systemChange?.value, 'major');
  // The applications' half known, the process's not: the process's question as before.
  const appsKnown = setProfileFact(gold, { fact: 'systemChange', value: 'none' }).model;
  const proc = cardOf(appsKnown, 'change')!;
  assert.equal(proc.question, 'Do you expect the process to change in the next six months?');
  assert.deepEqual(proc.target, { kind: 'meta', field: 'profile.processChange' });
  assert.equal(proc.origin.kind === 'gap' && proc.origin.gap, 'Not recorded yet: change expected in the process in the next six months.');
  // No application recorded on the steps (as on the walk's process): the process's half only, then no card.
  const none: ProcessModel = { ...gold, steps: gold.steps.map(s => ({ ...s, systemIds: [] })) };
  const only = cardOf(none, 'change')!;
  assert.equal(only.question, 'Do you expect the process to change in the next six months?');
  assert.deepEqual(only.field, { kind: 'change', process: true, systems: [] });
  const answered = inputEdit(only, { level: 'minor' })!(none).model;
  assert.equal(cardOf(answered, 'change'), undefined, 'not asked again');
});

test('applications by name in a question', async () => {
  const { appNames } = await import('./inputs.ts');
  assert.equal(appNames(['SAP']), 'SAP');
  assert.equal(appNames(['SAP', 'Coupa']), 'SAP or Coupa');
  assert.equal(appNames(['SAP', 'Coupa', 'Ariba']), 'SAP, Coupa or Ariba');
  assert.equal(appNames(['SAP', 'Coupa', 'Ariba', 'Outlook', 'Excel']), 'SAP, Coupa and 3 more');
});

// Guide chat's notes, 29 November 2026: "Missing: Not recorded yet: aPI of expenses portal, accounting system." and
// "Does accounting system have an API that covers …".
test('a label keeps an all-capitals first word; an application named in lower case reads "the …" in a question', async () => {
  const { lowerFirst } = await import('./inputs.ts');
  const { appInText } = await import('../processModel/selectors.ts');
  assert.equal(lowerFirst('API of expenses portal, accounting system'), 'API of expenses portal, accounting system');
  assert.equal(lowerFirst('Monthly volume'), 'monthly volume');
  assert.equal(lowerFirst('Change expected in the next six months'), 'change expected in the next six months');
  assert.equal(appInText('accounting system'), 'the accounting system');
  assert.equal(appInText('the accounting system'), 'the accounting system');
  assert.equal(appInText('expenses portal'), 'the expenses portal');
  // A single word stays as typed: it may be a product's own name written in lower case.
  for (const asTyped of ['SAP', 'Coupa', 'iPhone', 'SAP S/4HANA', 'salesforce', 'workday', 'jira']) assert.equal(appInText(asTyped), asTyped);
  // On the sample's card: "API of …" keeps its capitals, and a question-shaped label ends with its own mark.
  const cards = inputCards(gold, assessProcess(gold));
  const api0 = cards.find(c => c.key === 'input:api')!;
  assert.ok(api0.origin.kind === 'gap' && api0.origin.gap.startsWith('Not recorded yet: API of '), 'not "aPI"');
  for (const c of cards) assert.ok(c.origin.kind !== 'gap' || !/[?!.]\.$/.test(c.origin.gap), c.origin.kind === 'gap' ? c.origin.gap : '');
  // The application the card asks about, read in lower case: "the …".
  const sysId = api0.field.kind === 'api' ? api0.field.systemId : '';
  const m: ProcessModel = { ...gold, systems: gold.systems.map(s => (s.id === sysId ? { ...s, name: 'accounting system' } : s)) };
  const api = inputCards(m, assessProcess(m)).find(c => c.key === 'input:api')!;
  assert.match(api.question, /^Does the accounting system have an API that covers /);
});
