// Every Process Model operation (night 2, item 7): the change it reports, applied to the model before, gives the
// model after; the model before is left as it was; the model after is valid. The random test in
// processModel.test.ts covers seven operations; this one covers each operation patch.ts exports, and fails when a
// new one is added without a case here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from './types.ts';
import { validateModel } from './validate.ts';
import { applyPatch, deepEqual } from './jsonPatch.ts';
import { canonicalJson } from './hash.ts';
import { emptyModel } from './empty.ts';
import * as ops from './patch.ts';
import { AP_INVOICE } from '../reference/apInvoice.ts';
import { typicalElements } from '../reference/typical.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const typical = (): ProcessModel => ops.startFromTypical(emptyModel('Typical start'), { elements: typicalElements(AP_INVOICE), from: AP_INVOICE.id }).model;
const AT = '2026-12-10T00:00:00.000Z';

type Case = [name: string, before: () => ProcessModel, run: (m: ProcessModel) => ops.OpResult];

const firstOpen = (m: ProcessModel) => m.openQuestions.find(q => q.status === 'open')!.id;
const answered = () => { const m = gold(); return ops.closeQuestions(m, { questionIds: [firstOpen(m)], answer: 'Checked with the owner.' }).model; };
const firstAnswered = (m: ProcessModel) => m.openQuestions.find(x => x.status === 'answered')!.id;
const SOURCE = { sourceId: 'call-1', locator: { timestamp: '00:01:08' }, excerpt: 'around nine to ten thousand invoices a month' };
const withWish = () => ops.keepWanted(gold(), { statement: 'A wish' }).model;
const withDecided = () => ops.decideApproach(gold(), { approach: 'api', reason: 'The APIs are confirmed.', by: 'u-1', at: AT }).model;
const READ_BRIEF = { summary: { value: 'Pays supplier invoices.', status: 'stated' as const, sources: [SOURCE] } };
const withBriefRead = () => ops.adoptBrief(gold(), READ_BRIEF).model;
/** A figure read from the sources for one step, which a person then marks for the whole process. */
const withReadFigure = () => { const m = gold(); m.meta.metrics.push({ id: 'm-read', kind: 'volume', label: 'Invoices a month', value: 9500, unit: 'invoices/month', appliesTo: 'Invoices a month', status: 'stated', sources: [SOURCE] }); return m; };
/** The typical start with every step, rule and exception confirmed: the rest is left to confirm. */
const typicalConfirmed = () => { let m = typical(); for (const k of ['step', 'rule', 'exception'] as const) for (const x of ({ step: m.steps, rule: m.rules, exception: m.exceptions })[k].filter(y => y.status === 'typical')) m = ops.confirmTypical(m, { kind: k, id: x.id }).model; return m; };

const CASES: Case[] = [
  ['addStep', gold, m => ops.addStep(m, { step: { name: 'Archive the invoice', taskType: 'user', roleIds: ['r-clerk'] }, after: 's-scan' })],
  ['removeStep', gold, m => ops.removeStep(m, { stepId: 's-vendor' })],
  ['moveStep', gold, m => ops.moveStep(m, { stepId: 's-log', after: 's-check' })],
  ['addFlow', gold, m => ops.addFlow(m, { from: 's-scan', to: 's-check', label: 'Clear scan' })],
  ['removeFlow', gold, m => ops.removeFlow(m, { flowId: 'f-01' })],
  ['updateFact', gold, m => ops.updateFact(m, { target: { kind: 'meta', field: 'owner' }, value: 'The AP lead' })],
  ['answerQuestion', gold, m => ops.answerQuestion(m, { questionId: firstOpen(m), answer: 'About 25 minutes.' })],
  ['resolveConflict', gold, m => ops.resolveConflict(m, { conflictId: 'k-01', chosen: m.conflicts[0]!.values[0]!.value, by: 'Reviewer', reason: 'The policy wins.' })],
  ['addRole', gold, m => ops.addRole(m, { name: 'Tax analyst', kind: 'person_role' })],
  ['addSystem', gold, m => ops.addSystem(m, { name: 'Tax portal', kind: 'portal' })],
  ['addRule', gold, m => ops.addRule(m, { name: 'Late fee', condition: 'Paid after the due date', action: 'Charge the fee to the department' })],
  ['removeElement', gold, m => ops.removeElement(m, { kind: 'rule', id: 'br-qty' })],
  ['takeOut', gold, m => ops.takeOut(m, { kind: 'step', id: 's-scan', byId: 'u-made-up', at: '2026-12-12T16:00:00.000Z' })],
  ['addQuestion', gold, m => ops.addQuestion(m, { target: { kind: 'meta' }, question: 'Who reviews the tolerance each year?' })],
  ['keepWanted', gold, m => ops.keepWanted(m, { statement: 'Invoices should be matched without anyone opening them.' })],
  ['dropWanted', withWish, m => ops.dropWanted(m, { id: m.meta.wanted![0]!.id })],
  ['raiseConflict', gold, m => ops.raiseConflict(m, { target: { kind: 'meta', field: 'owner' }, summary: 'Two owners named', values: [{ value: 'The AP lead', sources: [SOURCE] }, { value: 'The controller', sources: [SOURCE] }] })],
  ['setStepTrait', gold, m => ops.setStepTrait(m, { stepId: 's-check', trait: 'judgment', value: false })],
  ['setSystemUiStable', gold, m => ops.setSystemUiStable(m, { systemId: 'sys-sap', value: true })],
  ['setSystemRemote', gold, m => ops.setSystemRemote(m, { systemId: 'sys-sap', value: false })],
  ['answerApiCoverage', gold, m => ops.answerApiCoverage(m, { systemId: 'sys-sap', covers: ['s-check'], notCovers: [] })],
  ['setSystemApi', gold, m => ops.setSystemApi(m, { systemId: 'sys-servicenow', access: 'confirmed' })],
  ['addWayIn', gold, m => ops.addWayIn(m, { systemId: 'sys-tracker', method: 'file', access: 'reported' })],
  ['setProfileFact', gold, m => ops.setProfileFact(m, { fact: 'processChange', value: 'minor' })],
  ['setPurpose', gold, m => ops.setPurpose(m, { value: 'as_is', by: 'u-1', at: AT })],
  ['decideApproach', gold, m => ops.decideApproach(m, { approach: 'rpa', reason: 'The board chose robots for this year.', by: 'u-1', at: AT })],
  ['removeDecidedApproach', withDecided, m => ops.removeDecidedApproach(m, { by: 'u-1', at: AT })],
  ['setBriefFact', gold, m => ops.setBriefFact(m, { fact: 'doneToday', value: 'yes' })],
  ['confirmBrief', withBriefRead, m => ops.confirmBrief(m)],
  ['adoptBrief', gold, m => ops.adoptBrief(m, READ_BRIEF)],
  ['startFromTypical', () => emptyModel('Typical start'), m => ops.startFromTypical(m, { elements: typicalElements(AP_INVOICE), from: AP_INVOICE.id })],
  ['confirmTypical', typical, m => ops.confirmTypical(m, { kind: 'step', id: m.steps[0]!.id })],
  ['confirmTypicalRest', typicalConfirmed, m => ops.confirmTypicalRest(m, { names: Object.fromEntries(m.systems.filter(x => /^Your /.test(x.name)).map(x => [x.id, x.name.replace(/^Your /, 'Our own ')])) })],
  ['dropTypical', typical, m => ops.dropTypical(m, { kind: 'step', id: m.steps[1]!.id })],
  ['addTypicalStep', typical, m => { const s = AP_INVOICE.steps.find(x => !m.steps.some(y => y.id === x.id)) ?? { ...AP_INVOICE.steps[0]!, id: 'ts-extra' }; return ops.addTypicalStep(m, { step: { id: s.id, name: s.name, description: s.description, taskType: s.taskType } }); }],
  ['setProcessMetric', gold, m => ops.setProcessMetric(m, { kind: 'volume', value: 9500, period: 'month' })],
  ['adoptProcessMetric', withReadFigure, m => ops.adoptProcessMetric(m, { metricId: 'm-read' })],
  ['assumeEvenEffort', gold, m => ops.assumeEvenEffort(m, { minutesPerCase: 20 })],
  ['setTypicalTrait', gold, m => ops.setTypicalTrait(m, { trait: 'physical', value: false })],
  ['setSystemUiAllowed', gold, m => ops.setSystemUiAllowed(m, { systemId: 'sys-sap', value: false })],
  ['adoptApplication', gold, m => ops.adoptApplication(m, { systemId: 'sys-servicenow', app: { id: 'app-1', name: 'ServiceNow', aliases: [], kind: 'workflow', access: [{ method: 'api', operations: ['create request'], access: 'confirmed' }], uiAllowed: null, remote: false, notes: '' } })],
  ['closeQuestions', gold, m => ops.closeQuestions(m, { questionIds: [firstOpen(m)], answer: 'Checked with the owner.' })],
  ['deferQuestion', gold, m => ops.deferQuestion(m, { questionIds: [firstOpen(m)], owner: 'The AP lead' })],
  ['markAnswered', answered, m => ops.markAnswered(m, { marks: [{ questionId: firstAnswered(m), by: 'u-1', at: AT, how: 'typed' }] })],
  ['reopenQuestions', answered, m => ops.reopenQuestions(m, { questionIds: [firstAnswered(m)] })],
  ['setAccessStatus', gold, m => ops.setAccessStatus(m, { systemId: 'sys-sap', index: 0, access: 'reported' })],
  ['routeException', gold, m => ops.routeException(m, { exceptionId: 'x-missing-field', roleId: 'r-lead' })],
  ['setFlowStructure', () => emptyModel('Drawn by hand'), m => ops.setFlowStructure(m, {
    roles: [{ ref: 'r1', name: 'Clerk' }],
    nodes: [{ ref: 'a', kind: 'start', name: 'Start' }, { ref: 'b', kind: 'task', name: 'Key the invoice', roleRef: 'r1' }, { ref: 'c', kind: 'end', name: 'End' }],
    flows: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
  })],
];

/** The operations: every function patch.ts exports that takes a model and gives a model and its change. */
const NOT_OPERATIONS = new Set(['newId', 'ModelOpError', 'metricNumber']); // an id, an error, a selector passed on
const exported = Object.entries(ops).filter(([k, v]) => typeof v === 'function' && !NOT_OPERATIONS.has(k) && /^[a-z]/.test(k)).map(([k]) => k).sort();

test('every operation patch.ts exports has a case here', () => {
  assert.deepEqual([...new Set(CASES.map(c => c[0]))].sort(), exported);
});

for (const [name, before, run] of CASES) {
  test(`${name}: its change applied to the model before gives the model after; the model before is unchanged`, () => {
    const m = before();
    const was = canonicalJson(m);
    const r = run(m);
    assert.ok(r.patch.length > 0, `${name} reports a change`);
    assert.ok(!deepEqual(r.model, m), `${name} changes the model`);
    assert.ok(deepEqual(applyPatch(m, JSON.parse(JSON.stringify(r.patch))), r.model), `${name}: the reported change does not give the model after`);
    assert.equal(canonicalJson(m), was, `${name} changed its input`);
    const v = validateModel(r.model);
    assert.ok(v.valid, `${name}: ${JSON.stringify(v.issues.filter(i => i.severity === 'error'))}`);
  });
}
