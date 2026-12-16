// Everything a person said or confirmed survives a later reading (second chat, block 3 of the evening of 12 December
// 2026, after #475's walk of what is said before the first). The process here has had its first reading (the sample),
// then a person's work on it, each through the edit operations the screens use:
// - the Process stage by hand: a step renamed, its description changed, a step added, a step taken out, a role added,
//   an application taken out ("We don't use it"), a step's facts, an application's ways in and whether robots may use
//   its screens, an exception routed to a role, a question added;
// - Closing the gaps, the Questions tab, Discovery and the call's review: a question answered in words or with a value,
//   one left with a named person, one closed as not needed, who answered and when, a conflict resolved, a difference
//   raised against a confirmed value, what is wanted in future;
// - The brief: its lines, confirmed; the objective and the owner; what is wanted from the process, an approach decided;
// - the Assessment stage's inputs: figures, the change expected, a typical step's answers, an API's coverage of a step.
// Kept apart from the model, and checked on the screens (tests/e2e/after-a-later-reading.spec.ts): the people's
// choices of approach for a step, the map's shape, and the approved version.
import type { ProcessModel } from '../../processModel/types.ts';
import {
  addQuestion, addRole, addStep, addWayIn, answerApiCoverage, answerQuestion, closeQuestions, confirmBrief, decideApproach, deferQuestion, keepWanted,
  markAnswered, raiseConflict, removeElement, removeStep, resolveConflict, routeException, setBriefFact, setProcessMetric, setProfileFact, setPurpose,
  setStepTrait, setSystemApi, setSystemRemote, setSystemUiAllowed, setSystemUiStable, setTypicalTrait, updateFact, type OpResult,
} from '../../processModel/patch.ts';

export type Edit = (m: ProcessModel) => OpResult;
export interface LaterField {
  name: string; edits: Edit[]; kept: (m: ProcessModel) => unknown;
  /** Not kept today, and not fixed here because it needs a decision (the report's words): the test marks it to do. */
  decision?: string;
}

/** A step or an application a person took out comes back, ticked, while the sources still name it: the model keeps no
 *  record of what a person took out. Advice and words for the owner in claude/long-day-second-chat-13-dec.md. */
export const TAKEN_OUT = 'Decision for the owner: a later reading offers again, ticked, what a person took out, since nothing records it.';

const AT = '2026-12-12T15:00:00.000Z';
const by = 'u-made-up';
const step = (m: ProcessModel, id: string) => m.steps.find(s => s.id === id);
const stepNamed = (m: ProcessModel, name: string) => m.steps.find(s => s.name === name);
const sys = (m: ProcessModel, id: string) => m.systems.find(s => s.id === id);
const question = (m: ProcessModel, id: string) => m.openQuestions.find(q => q.id === id);
const pick = <T extends object>(x: T | undefined, keys: (keyof T)[]) => (x ? Object.fromEntries(keys.map(k => [k, x[k]])) : undefined);

export const LATER_FIELDS: LaterField[] = [
  // The Process stage, by hand.
  { name: 'a step renamed', edits: [m => updateFact(m, { target: { kind: 'step', id: 's-log', field: 'name' }, value: 'Made-up: log the invoice in the tracker' })], kept: m => step(m, 's-log')?.name },
  { name: 'a step\'s description changed', edits: [m => updateFact(m, { target: { kind: 'step', id: 's-check', field: 'description' }, value: 'Made-up: the clerk checks the seven fields our SOP names.' })], kept: m => step(m, 's-check')?.description },
  {
    name: 'a step added by hand',
    edits: [m => addStep(m, { step: { name: 'Made-up: stamp the invoice received', taskType: 'manual' }, after: 's-log' })],
    kept: m => pick(stepNamed(m, 'Made-up: stamp the invoice received'), ['name', 'status']),
  },
  { name: 'a step taken out by hand', edits: [m => removeStep(m, { stepId: 's-scan' })], kept: m => m.steps.filter(s => s.name === 'Scan paper invoice').length, decision: TAKEN_OUT },
  { name: 'a role added by hand', edits: [m => addRole(m, { name: 'Made-up Internal Auditor', kind: 'person_role' })], kept: m => m.roles.filter(r => r.name === 'Made-up Internal Auditor').length },
  { name: 'an application taken out ("We don\'t use it")', edits: [m => removeElement(m, { kind: 'system', id: 'sys-workday' })], kept: m => m.systems.filter(s => s.name === 'Workday Financials').length, decision: TAKEN_OUT },
  {
    name: 'a step\'s facts',
    edits: [m => setStepTrait(m, { stepId: 's-check', trait: 'judgment', value: false }), m => setStepTrait(m, { stepId: 's-check', trait: 'rulesComplete', value: true })],
    kept: m => pick(step(m, 's-check')?.traits, ['judgment', 'rulesComplete']),
  },
  { name: 'an application\'s API confirmed', edits: [m => setSystemApi(m, { systemId: 'sys-servicenow', access: 'confirmed' })], kept: m => sys(m, 'sys-servicenow')?.access?.filter(a => a.method === 'api').map(a => a.status) },
  { name: 'a way in added', edits: [m => addWayIn(m, { systemId: 'sys-tracker', method: 'ui', access: 'confirmed' })], kept: m => sys(m, 'sys-tracker')?.access?.map(a => [a.method, a.status]) },
  {
    name: 'an application\'s screens: stable, over remote desktop, robots allowed',
    edits: [m => setSystemUiStable(m, { systemId: 'sys-sap', value: true }), m => setSystemRemote(m, { systemId: 'sys-sap', value: false }), m => setSystemUiAllowed(m, { systemId: 'sys-sap', value: true })],
    kept: m => pick(sys(m, 'sys-sap'), ['uiStable', 'remoteDesktop', 'uiAllowed'] as never[]),
  },
  { name: 'an API\'s coverage of a step', edits: [m => answerApiCoverage(m, { systemId: 'sys-sap', covers: ['s-post'], notCovers: ['s-gr'] })], kept: m => JSON.stringify(sys(m, 'sys-sap')) },
  { name: 'an exception routed to a role', edits: [m => routeException(m, { exceptionId: 'x-gstin', roleId: 'r-lead' })], kept: m => JSON.stringify(m.exceptions.find(x => x.id === 'x-gstin')) },
  { name: 'a question added by hand', edits: [m => addQuestion(m, { target: { kind: 'step', id: 's-match', field: 'description' }, question: 'Made-up: who checks a three-way match the system rejects?' })], kept: m => m.openQuestions.filter(q => q.question.startsWith('Made-up: who checks')).map(q => q.status) },
  // Closing the gaps, the Questions tab, Discovery and the call's review.
  {
    name: 'a question answered in words, with who and when',
    edits: [m => answerQuestion(m, { questionId: 'q-aht-nonpo', answer: 'Made-up: about twelve minutes' }), m => markAnswered(m, { marks: [{ questionId: 'q-aht-nonpo', by, at: AT, how: 'typed' as never }] })],
    kept: m => pick(question(m, 'q-aht-nonpo'), ['status', 'answer', 'answered' as never]),
  },
  {
    name: 'a question answered with a value',
    edits: [m => answerQuestion(m, { questionId: 'q-paper-count', answer: 'Made-up: 15 percent', value: 15 })],
    kept: m => [question(m, 'q-paper-count')?.status, m.meta.metrics.find(x => x.id === 'm-paper-share')?.value],
  },
  { name: 'a question left with a named person', edits: [m => deferQuestion(m, { questionIds: ['q-gr-api'], owner: 'Made-up SAP Basis lead' })], kept: m => pick(question(m, 'q-gr-api'), ['status', 'owner']) },
  { name: 'a question closed as not needed', edits: [m => closeQuestions(m, { questionIds: ['q-attach-api'], answer: 'Made-up: not needed, the PDF stays in SharePoint', status: 'deferred' })], kept: m => pick(question(m, 'q-attach-api'), ['status', 'answer']) },
  { name: 'a conflict resolved', edits: [m => resolveConflict(m, { conflictId: 'k-01', chosen: 'Made-up: 2 percent', by: 'Made-up AP Manager', reason: 'The policy of 2026 says so.' })], kept: m => m.conflicts.find(k => k.id === 'k-01')?.resolution },
  {
    name: 'a difference raised against a confirmed value',
    edits: [m => raiseConflict(m, { target: { kind: 'step', id: 's-match', field: 'name' }, summary: 'Made-up: the match step is named two ways', values: [{ value: 'Three-way match', sources: m.steps.find(s => s.id === 's-match')!.sources.slice(0, 1) }, { value: 'Made-up: match', sources: m.steps.find(s => s.id === 's-gr')!.sources.slice(0, 1) }] })],
    kept: m => m.conflicts.filter(k => k.summary.startsWith('Made-up: the match step')).length,
  },
  { name: 'what is wanted in future', edits: [m => keepWanted(m, { statement: 'Made-up: suppliers see where their invoice stands.' })], kept: m => m.meta.wanted?.map(w => w.statement) },
  // The brief, the objective, the owner, what is wanted from the process.
  { name: 'the brief\'s lines, set and confirmed', edits: [m => setBriefFact(m, { fact: 'doneToday', value: 'yes' }), m => setBriefFact(m, { fact: 'inMind', value: ['rpa'] }), m => confirmBrief(m)], kept: m => m.meta.brief },
  { name: 'the objective', edits: [m => updateFact(m, { target: { kind: 'meta', field: 'objective' }, value: 'Made-up: pay every supplier on time.' })], kept: m => m.meta.objective.value },
  { name: 'the owner', edits: [m => updateFact(m, { target: { kind: 'meta', field: 'owner' }, value: 'Made-up Head of Payables' })], kept: m => m.meta.owner.value },
  { name: 'documented as it is', edits: [m => setPurpose(m, { value: 'as_is', by, at: AT })], kept: m => m.meta.purpose },
  { name: 'an approach decided', edits: [m => decideApproach(m, { approach: 'rpa', reason: 'Made-up: one RPA platform', by, at: AT })], kept: m => [m.meta.purpose, m.meta.decidedApproach] },
  // The Assessment stage's inputs.
  {
    name: 'the figures',
    edits: [m => setProcessMetric(m, { kind: 'volume', value: 4200, period: 'month' }), m => setProcessMetric(m, { kind: 'handling_time', value: 6, unit: 'minutes' })],
    kept: m => m.meta.metrics.filter(x => x.status === 'user-confirmed').map(x => [x.kind, x.value, x.period, x.unit]).sort(),
  },
  { name: 'the change expected', edits: [m => setProfileFact(m, { fact: 'processChange', value: 'minor' }), m => setProfileFact(m, { fact: 'systemChange', value: 'major' })], kept: m => pick(m.meta.profile, ['processChange', 'systemChange']) },
  { name: 'the answers for a typical step', edits: [m => setTypicalTrait(m, { trait: 'physical', value: false })], kept: m => m.meta.profile?.typical },
];

/** The read process with the edits made, in order. */
export const withLaterEdits = (read: ProcessModel, edits: Edit[]) => edits.reduce((m, e) => e(m).model, structuredClone(read));
