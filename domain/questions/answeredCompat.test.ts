// Tranche 2, item 3.1 (owner, 7 December 2026): an answered question carries `answeredBy`, `answeredAt` and
// `answeredHow`. This file uses only what the released site has, and was run against `main` at `de9016a` (the
// eighteenth release) with a throwaway worktree on 7 December 2026: a draft holding the three keys is opened,
// checked and edited by the released code, every edit keeps them, a reading again keeps them, and nothing the
// site builds from a model changes because of them. Kept here so the code that follows keeps it true.
// Since block 2 of 10 December 2026 a question left with someone keeps how it was left too (`answeredHow: 'call'`);
// this file was run again against `main` at `df8b2cf` (the twentieth release) with that key on the deferred question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { validateModel } from '../processModel/validate.ts';
import { applyPatch } from '../processModel/jsonPatch.ts';
import {
  addQuestion, addStep, answerQuestion, closeQuestions, deferQuestion, removeStep, setBriefFact, setProcessMetric, setStepTrait, setSystemApi, updateFact, type OpResult,
} from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from './triage.ts';
import { planQuestions } from './firstList.ts';
import { firstListCounts } from './counts.ts';
import { buildAnswer } from './answer.ts';
import { buildPacks, packDocument } from './packs.ts';
import { digestFacts } from '../work/digest.ts';
import { askFacts } from '../assistant/ask.ts';
import { buildPdd } from '../docs/pdd.ts';
import { buildBrd } from '../docs/brd.ts';
import { buildEvidence } from '../docs/evidence.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { effortOf } from '../work/effort.ts';
import { applyChanges, proposeChanges } from '../extract/rebase.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const AT = '2026-12-07T06:00:00.000Z';
const USER = '6f1c2a9e-0000-4000-8000-000000000001';

/** The sample with one question answered and one left with someone, each carrying the record, set by hand as the new code writes it. */
function withRecord(): ProcessModel {
  const m: ProcessModel = JSON.parse(JSON.stringify(closeQuestions(gold, { questionIds: ['q-gl-coding'], answer: 'From the vendor category.' }).model));
  Object.assign(m.openQuestions.find(q => q.id === 'q-gl-coding')!, { answeredBy: USER, answeredAt: AT, answeredHow: 'notes' });
  const open = m.openQuestions.find(q => q.status === 'open')!;
  const d: ProcessModel = JSON.parse(JSON.stringify(deferQuestion(m, { questionIds: [open.id], owner: 'Priya' }).model));
  Object.assign(d.openQuestions.find(q => q.id === open.id)!, { answeredBy: USER, answeredAt: AT, answeredHow: 'call' });
  return d;
}
const deferredId = (m: ProcessModel) => m.openQuestions.find(q => q.owner === 'Priya' && q.status === 'deferred')!.id;
const strip = (m: ProcessModel): ProcessModel => {
  const c: ProcessModel = JSON.parse(JSON.stringify(m));
  for (const q of c.openQuestions) { delete q.answeredBy; delete q.answeredAt; delete q.answeredHow; }
  return c;
};
const kept = (m: ProcessModel, name: string) => {
  const a = m.openQuestions.find(q => q.id === 'q-gl-coding')!;
  assert.deepEqual([a.answeredBy, a.answeredAt, a.answeredHow], [USER, AT, 'notes'], name);
  const d = m.openQuestions.find(q => q.owner === 'Priya')!;
  assert.deepEqual([d.answeredBy, d.answeredAt, d.answeredHow], [USER, AT, 'call'], name);
};

test('it validates as the sample does', () => {
  const m = withRecord();
  const v = validateModel(m);
  assert.ok(v.valid);
  assert.deepEqual(v.issues.map(i => i.code), validateModel(strip(m)).issues.map(i => i.code));
});

test('eleven kinds of edit a released tab makes keep the record; no patch touches it, and each replays to the same model', () => {
  const m = withRecord();
  const step = m.steps[0]!;
  const edits: [string, (x: ProcessModel) => OpResult][] = [
    ['updateFact', x => updateFact(x, { target: { kind: 'meta', field: 'objective' }, value: 'Pay suppliers on time.' })],
    ['setBriefFact', x => setBriefFact(x, { fact: 'doneToday', value: 'yes' })],
    ['addStep', x => addStep(x, { step: { name: 'File the invoice', taskType: 'manual' } })],
    ['removeStep', x => removeStep(x, { stepId: step.id })],
    ['setStepTrait', x => setStepTrait(x, { stepId: step.id, trait: 'judgment', value: true })],
    ['setSystemApi', x => setSystemApi(x, { systemId: 'sys-servicenow', access: 'confirmed' })],
    ['setProcessMetric', x => setProcessMetric(x, { kind: 'volume', value: 1200, period: 'month' })],
    ['addQuestion', x => addQuestion(x, { target: { kind: 'meta', field: 'owner' }, question: 'Who owns the process?' })],
    ['closeQuestions (another)', x => closeQuestions(x, { questionIds: [x.openQuestions.find(q => q.status === 'open')!.id], answer: 'Done by hand.' })],
    ['answerQuestion (another)', x => answerQuestion(x, { questionId: x.openQuestions.find(q => q.status === 'open')!.id, answer: 'Yes.' })],
    ['deferQuestion (another)', x => deferQuestion(x, { questionIds: [x.openQuestions.find(q => q.status === 'open')!.id], owner: 'AP lead' })],
  ];
  for (const [name, edit] of edits) {
    const r = edit(m);
    kept(r.model, name);
    assert.ok(!r.patch.some(p => /\/answered(By|At|How)/.test(p.path)), `${name} sends no change to the record`);
    assert.deepEqual(applyPatch(m, r.patch), r.model, name);
  }
});

test('an answer through Closing the gaps on another question keeps the record', () => {
  const m = withRecord();
  const item = triage(m, assessProcess(m)).items.find(i => i.questionIds.length && i.kind === 'free')!;
  kept(buildAnswer(item, m, { text: 'Recorded in the ERP.' })!.op(m).model, 'buildAnswer');
});

test('a reading again keeps the record', () => {
  const m = withRecord();
  kept(applyChanges(m, gold, new Set(proposeChanges(m, gold).changes.filter(c => c.defaultSelected).map(c => c.id))), 'applyChanges');
});

test('nothing the site builds from a model changes because of it', () => {
  const m = withRecord(), bare = strip(m);
  const a = assessProcess(m), b = assessProcess(bare);
  assert.deepEqual(a, b);
  assert.deepEqual(triage(m, a), triage(bare, b));
  assert.deepEqual(planQuestions(triage(m, a), m), planQuestions(triage(bare, b), bare));
  assert.deepEqual(firstListCounts(m), firstListCounts(bare));
  const row = { status: 'draft' as const, openQuestions: 3, proposalsWaiting: 0, analystId: null, architectId: null, approverId: null };
  assert.deepEqual(digestFacts({ ...row, model: m } as never), digestFacts({ ...row, model: bare } as never));
  const packs = (x: ProcessModel, y: typeof a) => buildPacks(triage(x, y), x).map(p => packDocument(p, x.meta.name, '7 Dec 2026'));
  assert.deepEqual(packs(m, a), packs(bare, b));
  assert.deepEqual(askFacts('Who codes the invoices?', { model: m, assessment: a }), askFacts('Who codes the invoices?', { model: bare, assessment: b }));
  const input = (x: ProcessModel, y: typeof a) => ({ model: x, assessment: y, decisions: emptyDecisions(), sources: [], revision: { label: 'r', state: 'working' as const, date: 'd' } });
  assert.deepEqual(buildPdd(input(m, a)), buildPdd(input(bare, b)));
  assert.deepEqual(buildBrd(input(m, a)), buildBrd(input(bare, b)));
  const ev = (x: ProcessModel, y: typeof a) => buildEvidence({ ...input(x, y), requirements: [], revisions: [], revNo: 1, allSources: [], proposals: [], boardStatus: {}, testEdits: [], comments: [], names: { [USER]: 'Priya Nair' } } as never);
  // The pack's "Questions answered" (item 3.2) reads the record; everything else in it is the same.
  const notAnswered = (d: ReturnType<typeof ev>) => d.sections.filter(x => x.title !== 'Questions answered');
  assert.deepEqual(notAnswered(ev(m, a)), notAnswered(ev(bare, b)));
  const eff = (x: ProcessModel) => effortOf({ sources: [], edits: [], firstRevisionAt: AT, model: x, documents: [] });
  assert.deepEqual(eff(m), eff(bare));
  assert.equal(deferredId(m), deferredId(bare));
});
