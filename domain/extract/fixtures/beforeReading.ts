// Everything a person can say about a process before its first reading survives that reading (second pass of
// 12 December 2026, after #467 found an approach "already decided" was dropped by it).
//
// The list is shared by the domain walk (`domain/extract/beforeFirstReading.test.ts`) and the browser walk
// (`tests/e2e/before-first-reading.spec.ts`).
//
// The Sources stage ("Start the process from this" under the review) and Discovery ("Start the process from this" on its
// first card) both apply a reading with `applyChanges` on the working draft: the Sources stage with what is ticked (all,
// on a first reading), Discovery with what is ticked by default. Both are walked here, for each field alone and for all
// of them together.
//
// What a person can set before a reading, and where:
// - the name (adding the process);
// - what is wanted from it: assess it, document it as it is, or an approach already decided with its reason (adding it,
//   or The brief);
// - the brief's lines: what this is, whether the work is done today, what kind of thing, what the team has in mind, the
//   documents wanted, and what is being built (The brief, "Tell us in your own words");
// - the applications typed in "Tell us in your own words";
// - what is wanted in future, kept in a discovery session;
// - the process as a whole: expected change to the process and to its applications, and the answers for a typical step
//   (the assessment's inputs);
// - the process's figures: cases handled, hands-on time, people and cases off the standard path;
// - its objective and its owner (Discovery, The brief);
// - a question added about the process as a whole.
// Not in the list: the map's shape, chosen on Flows, which a process with no step does not show, and kept apart from the
// model; and the workspace's settings, which are not the process's.
import type { ProcessModel } from '../../processModel/types.ts';
import {
  addQuestion, addSystem, decideApproach, keepWanted, setBriefFact, setProcessMetric, setProfileFact, setPurpose, setTypicalTrait, updateFact,
  type OpResult,
} from '../../processModel/patch.ts';
import { ownWordsEdits } from '../../plan/start.ts';

/** A process with nothing in it yet, on the shape of a read model (`gold`). */
export const emptyLike = (gold: ProcessModel, name: string): ProcessModel => ({
  ...structuredClone(gold), meta: { name, objective: { value: null, status: 'unknown', sources: [] }, owner: { value: null, status: 'unknown', sources: [] }, scopeIn: [], scopeOut: [], metrics: [] },
  roles: [], systems: [], events: [], steps: [], gateways: [], flows: [], rules: [], exceptions: [], dataObjects: [], painPoints: [], controls: [], risks: [], openQuestions: [], conflicts: [],
});
const AT = '2026-12-12T13:00:00.000Z';
const by = 'u-made-up';

export type Edit = (m: ProcessModel) => OpResult;
export interface Field {
  name: string;
  edits: Edit[];
  /** What must read the same after the reading as before it. */
  kept: (m: ProcessModel) => unknown;
}

const systemNamed = (m: ProcessModel, name: string) => m.systems.find(s => s.name === name);
export const FIELDS: Field[] = [
  { name: 'the name', edits: [], kept: m => m.meta.name },
  { name: 'documented as it is', edits: [m => setPurpose(m, { value: 'as_is', by, at: AT })], kept: m => m.meta.purpose },
  {
    name: 'an approach already decided, with its reason',
    edits: [m => decideApproach(m, { approach: 'api', reason: 'Made-up reason: the ERP vendor ships the API', by, at: AT })],
    kept: m => [m.meta.purpose, m.meta.decidedApproach],
  },
  { name: 'what this is, in two lines', edits: [m => setBriefFact(m, { fact: 'summary', value: 'Made-up: invoices from suppliers, checked and paid.' })], kept: m => m.meta.brief?.summary },
  { name: 'whether the work is done today', edits: [m => setBriefFact(m, { fact: 'doneToday', value: 'partly' })], kept: m => m.meta.brief?.doneToday },
  { name: 'what kind of thing', edits: [m => setBriefFact(m, { fact: 'kind', value: 'existing_process' })], kept: m => m.meta.brief?.kind },
  { name: 'what the team has in mind', edits: [m => setBriefFact(m, { fact: 'inMind', value: ['rpa', 'ai'] })], kept: m => m.meta.brief?.inMind },
  { name: 'the documents wanted', edits: [m => setBriefFact(m, { fact: 'documents', value: ['pdd', 'sdd'] })], kept: m => m.meta.brief?.documents },
  {
    name: '"Tell us in your own words": done today, in mind and the applications typed',
    edits: ownWordsEdits({ doneToday: 'yes', inMind: ['api'], apps: ['Made-up Ledger', 'SAP S/4HANA'] }),
    kept: m => [m.meta.brief?.doneToday, m.meta.brief?.inMind, systemNamed(m, 'Made-up Ledger')?.name, m.systems.filter(s => s.name.toLowerCase() === 'sap s/4hana').length],
  },
  {
    name: 'what is being built',
    edits: [m => addSystem(m, { name: 'Made-up badge tool', kind: 'other' }), m => setBriefFact(m, { fact: 'building', value: systemNamed(m, 'Made-up badge tool')!.id })],
    kept: m => systemNamed(m, m.systems.find(s => s.id === m.meta.brief?.building?.value)?.name ?? '')?.name,
  },
  { name: 'what is wanted in future', edits: [m => keepWanted(m, { statement: 'Made-up: suppliers see where their invoice stands.' })], kept: m => m.meta.wanted?.map(w => w.statement) },
  { name: 'expected change to the process', edits: [m => setProfileFact(m, { fact: 'processChange', value: 'minor' })], kept: m => m.meta.profile?.processChange },
  { name: 'expected change to its applications', edits: [m => setProfileFact(m, { fact: 'systemChange', value: 'major' })], kept: m => m.meta.profile?.systemChange },
  {
    name: 'the answers for a typical step',
    edits: [m => setTypicalTrait(m, { trait: 'judgment', value: false }), m => setTypicalTrait(m, { trait: 'rulesComplete', value: true })],
    kept: m => m.meta.profile?.typical,
  },
  {
    name: 'the process\'s figures',
    edits: [
      m => setProcessMetric(m, { kind: 'volume', value: 4200, period: 'month' }),
      m => setProcessMetric(m, { kind: 'handling_time', value: 6, unit: 'minutes' }),
      m => setProcessMetric(m, { kind: 'fte', value: 3 }),
    ],
    kept: m => m.meta.metrics.filter(x => x.status === 'user-confirmed').map(x => [x.kind, x.value, x.period, x.unit]).sort(),
  },
  { name: 'the objective', edits: [m => updateFact(m, { target: { kind: 'meta', field: 'objective' }, value: 'Made-up: pay on time, every time.' })], kept: m => m.meta.objective.value },
  { name: 'the owner', edits: [m => updateFact(m, { target: { kind: 'meta', field: 'owner' }, value: 'Made-up Head of Payables' })], kept: m => m.meta.owner.value },
  {
    name: 'a question about the process as a whole',
    edits: [m => addQuestion(m, { target: { kind: 'meta', field: 'objective' }, question: 'Made-up: who signs off a supplier paid twice?' })],
    kept: m => m.openQuestions.filter(q => q.question === 'Made-up: who signs off a supplier paid twice?').map(q => q.question),
  },
];


/** Fields that leave the process empty, so the reading is a first reading ("Start the process from this" on both screens). */
export const STAYS_EMPTY = ['the name', 'documented as it is', 'an approach already decided, with its reason', 'what this is, in two lines', 'whether the work is done today', 'what kind of thing',
  'what the team has in mind', 'the documents wanted', 'what is wanted in future', 'expected change to the process', 'expected change to its applications', 'the answers for a typical step'];

/** The process with the edits made, in order. */
export const withEdits = (gold: ProcessModel, edits: Edit[], name = 'Made-up invoices') => edits.reduce((m, e) => e(m).model, emptyLike(gold, name));
