// From an answer to the documents (overnight plan of 12 to 13 December 2026, second chat, block 2). Every kind of
// question Closing the gaps, Ask Avala's Questions tab and Discovery ask (the triage's kinds: who does a step or handles
// an exception, which application a step uses, a figure, the objective and the owner, an application's interfaces and
// its ways in, a step's facts for an approach already decided, and questions answered in words), answered each way a
// person can: typed, chosen, "Not known, ask someone", and several from notes (the notes' findings stood in for, as the
// AI would return them). Each answer must land where the assessment reads it (the field, the triage the first list and
// the assessment's questions are built from) and where each document reads it (BRD, PDD, FRD, SDD and the evidence
// pack). The same buildAnswer, deferQuestion and proposalsFrom the screens use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { decideApproach, deferQuestion } from '../processModel/patch.ts';
import { stepTrait } from '../processModel/selectors.ts';
import { assessProcess } from '../assess/process.ts';
import { triage, type TriageItem } from './triage.ts';
import { buildAnswer, SOMEONE_ELSE, type AnswerInput } from './answer.ts';
import { notesSegments, proposalsFrom, type NoteFinding } from './notes.ts';
import { WAYS } from './ways.ts';
import { keepInputFrom } from '../docs/approving.ts';
import { buildKeptDocuments } from '../docs/keep.ts';
import { buildEvidence } from '../docs/evidence.ts';
import { toMarkdown } from '../docs/markdown.ts';
import { emptyDecisions } from '../assess/decisions.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

/** The sample, with what makes each kind of question come up. */
const VARIANTS: Record<string, () => ProcessModel> = {
  'the sample': gold,
  'the sample with no objective, no owner, an exception nobody handles and a count asked for': () => {
    const m = gold();
    m.meta.objective = { value: null, status: 'unknown', sources: [] };
    m.meta.owner = { value: null, status: 'unknown', sources: [] };
    delete m.exceptions.find(x => x.id === 'x-gstin')!.routedToRoleId;
    // A figure the sources do not give (the sample gives the volume as a range, which counts as known).
    const volume = m.meta.metrics.find(x => x.id === 'm-volume')!;
    Object.assign(volume, { value: null, status: 'unknown', sources: [] });
    delete volume.range;
    m.openQuestions.push({ id: 'q-made-up-volume', target: { kind: 'metric', id: 'm-volume', field: 'value' }, question: 'Made-up: how many invoices arrive in a month?', whyItMatters: '', owner: null, status: 'open' });
    return m;
  },
  'the sample with its approach already decided': () => decideApproach(gold(), { approach: 'rpa', reason: 'Made-up: one RPA platform for every process', by: null, at: '2026-12-13T00:00:00.000Z' }).model,
};

/** One item of each kind and target, from every variant. */
function kinds(): { variant: string; model: ProcessModel; item: TriageItem }[] {
  const seen = new Set<string>();
  const out: { variant: string; model: ProcessModel; item: TriageItem }[] = [];
  for (const [variant, make] of Object.entries(VARIANTS)) {
    const model = make();
    for (const item of triage(model, assessProcess(model)).items) {
      const sig = `${item.kind}/${item.target.kind}/${item.kind === 'choice' || item.kind === 'text' ? item.target.field : ''}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push({ variant, model, item });
    }
  }
  return out;
}

/** Every document the process offers, as a person reads it. */
function documents(m: ProcessModel): Record<string, string> {
  const input = keepInputFrom({ model: m, decisions: emptyDecisions(), stored: [], sources: [{ key: 'call-1', title: 'Made-up call' }], names: {}, edits: [], testEdits: [], layouts: {} }, { label: 'Revision 1', state: 'working', date: '13 December 2026' });
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(buildKeptDocuments(input).documents)) if (v) out[k] = toMarkdown(v);
  out.evidence = toMarkdown(buildEvidence({ ...input, revisions: [{ revNo: 1, state: 'working', createdAt: '2026-12-13T00:00:00Z', approvedAt: null, approvedBy: null }], revNo: 1, allSources: [], proposals: [], boardStatus: {}, testEdits: [], comments: [], names: {} }));
  return out;
}

const TYPED = { text: 'Made-up: pay every supplier on time', number: '1234', free: 'Made-up: the team lead decides it' };
const NEW_NAME = { role: 'Made-up Matching Clerk', system: 'Made-up Checker' };

type Way = 'typed' | 'chosen' | 'ask someone' | 'several from notes';
/** The answer a way gives, for a kind; null where the kind is not answered that way on screen. */
function answerFor(way: Exclude<Way, 'ask someone' | 'several from notes'>, item: TriageItem, m: ProcessModel): AnswerInput | null {
  if (way === 'typed') {
    if (item.kind === 'role' || item.kind === 'system') return { pick: SOMEONE_ELSE, named: { name: NEW_NAME[item.kind], kind: 'person_role' } };
    if (item.kind === 'text' || item.kind === 'number' || item.kind === 'free') return { text: TYPED[item.kind] };
    return null;
  }
  if (item.kind === 'role') return { pick: m.roles.find(r => r.id === 'r-lead')!.id };
  if (item.kind === 'system') return { pick: m.systems.find(s => s.id === 'sys-sap')!.id };
  if (item.kind === 'access') return { statuses: Object.fromEntries((item.interfaces ?? []).map(x => [x.index, 'confirmed'])) };
  if (item.kind === 'ways') return { statuses: Object.fromEntries((item.interfaces ?? []).filter(x => WAYS.find(w => x.label.startsWith(w.label))?.method === 'ui').map(x => [x.index, 'confirmed'])) };
  if (item.kind === 'choice') return { pick: item.choices![0]![0] };
  return null;
}

/** What the AI would return for the question from notes that answer it, in the task's own shape. */
function findingsFor(item: TriageItem, m: ProcessModel, qid: string): NoteFinding[] {
  const base = { questionId: qid, interface: '', certainty: 'stated' as const, segmentId: 'n:1', excerpt: 'Made-up notes' };
  if (item.kind === 'role') return [{ ...base, value: 'AP Team Lead' }];
  if (item.kind === 'system') return [{ ...base, value: 'SAP S/4HANA' }];
  if (item.kind === 'access' || item.kind === 'ways') return (item.interfaces ?? []).filter(x => item.kind === 'access' || /^Screens/.test(x.label)).map(x => ({ ...base, interface: String(x.index), value: 'confirmed' }));
  if (item.kind === 'choice') return [{ ...base, value: item.choices![0]![1] }];
  return [{ ...base, value: item.kind === 'number' ? '1234' : TYPED[item.kind as 'text' | 'free'] }];
}

/** Where the answer lands in the process: the field the assessment and the documents read. */
function landed(item: TriageItem, before: ProcessModel, after: ProcessModel, way: Way): void {
  const t = item.target;
  if (way === 'ask someone') {
    const q = after.openQuestions.find(x => x.question === item.question || item.questionIds.includes(x.id));
    assert.equal(q?.status, 'deferred');
    assert.equal(q?.owner, 'Made-up SAP Basis lead');
    return;
  }
  switch (item.kind) {
    case 'role': {
      const id = t.kind === 'exception' ? after.exceptions.find(x => x.id === t.id)?.routedToRoleId : after.steps.find(s => s.id === t.id)?.roleIds[0];
      const name = after.roles.find(r => r.id === id)?.name;
      assert.equal(name, way === 'typed' ? NEW_NAME.role : 'AP Team Lead');
      break;
    }
    case 'system': {
      const names = after.steps.find(s => s.id === t.id)!.systemIds.map(id => after.systems.find(s => s.id === id)?.name);
      assert.ok(names.includes(way === 'typed' ? NEW_NAME.system : 'SAP S/4HANA'), names.join(', '));
      break;
    }
    case 'number': assert.equal(after.meta.metrics.find(x => x.id === t.id)?.value, 1234); break;
    case 'text': assert.equal((after.meta as unknown as Record<string, { value: unknown }>)[t.field!]!.value, TYPED.text); break;
    case 'access': case 'ways': {
      const sys = after.systems.find(s => s.id === t.id)!;
      const was = before.systems.find(s => s.id === t.id)!;
      assert.notDeepEqual(sys.access, was.access);
      break;
    }
    case 'choice': {
      const trait = t.field!.replace(/^traits\./, '');
      assert.notEqual(stepTrait(after, after.steps.find(s => s.id === t.id)!, trait as never)?.value, undefined);
      assert.equal(stepTrait(after, after.steps.find(s => s.id === t.id)!, trait as never)?.status, 'user-confirmed');
      break;
    }
    case 'free': {
      const q = after.openQuestions.find(x => item.questionIds.includes(x.id));
      assert.equal(q?.status, 'answered');
      assert.match(q?.answer ?? '', /Made-up: the team lead decides it/);
      break;
    }
  }
}

const WAYS_ALL: Way[] = ['typed', 'chosen', 'ask someone', 'several from notes'];
for (const { variant, model, item } of kinds()) {
  for (const way of WAYS_ALL) {
    const input = way === 'typed' || way === 'chosen' ? answerFor(way, item, model) : null;
    if ((way === 'typed' || way === 'chosen') && !input) continue;
    test(`${item.kind} (${item.target.kind}${item.target.field ? `.${item.target.field}` : ''}), ${way}: ${item.question.slice(0, 60)} [${variant}]`, () => {
      let after: ProcessModel;
      if (way === 'ask someone') {
        after = deferQuestion(model, { questionIds: item.questionIds, owner: 'Made-up SAP Basis lead', ...(item.questionIds.length ? {} : { gap: { target: item.target, question: item.question } }) }).model;
      } else if (way === 'several from notes') {
        const { ids } = notesSegments(model, [item], 'Made-up notes');
        const proposals = proposalsFrom(model, [item], ids, findingsFor(item, model, `q:${[...ids.keys()][0]}`));
        assert.equal(proposals.length, 1, 'the notes give one proposal for the question');
        const built = buildAnswer(item, model, proposals[0]!.answer, 'from ans-1: "Made-up notes"');
        assert.ok(built, `the proposal shown for "${item.question}" is saved when ticked`);
        after = built.op(model).model;
      } else {
        const built = buildAnswer(item, model, input!);
        assert.ok(built);
        after = built.op(model).model;
      }
      // 1. Where the assessment and the documents read it.
      landed(item, model, after, way);
      // 2. The triage the first list, the Questions tab and the assessment's questions are built from: answered, it is
      //    asked no more; left with someone, it is theirs.
      const again = triage(after, assessProcess(after)).items.find(i => i.key === item.key);
      if (way === 'ask someone') assert.ok(!again || again.deferred || again.assignedTo === 'Made-up SAP Basis lead', 'left with someone');
      else assert.equal(again, undefined, 'still asked after it was answered');
      // 3. The documents: answered, the question leaves their open questions; its answer is in the evidence pack.
      const docs = documents(after);
      if (way !== 'ask someone') {
        for (const k of ['brd', 'pdd', 'frd', 'sdd']) assert.ok(!docs[k]?.includes(`| ${item.question} |`), `${k} still lists "${item.question}" as open`);
        if (way === 'typed' && (item.kind === 'role' || item.kind === 'system')) assert.ok(docs.pdd!.includes(NEW_NAME[item.kind]), 'the new name is in the PDD');
        if (item.kind === 'number') assert.ok(/\b1,?234\b/.test(docs.brd! + docs.pdd!), 'the figure is in the BRD or the PDD');
        if (item.kind === 'free') assert.ok(docs.evidence!.includes(TYPED.free), 'the evidence pack has the answer in words');
        if (way === 'typed' && item.kind === 'text') assert.ok(docs.brd!.includes(TYPED.text) || docs.pdd!.includes(TYPED.text), 'the answer is in the BRD or the PDD');
      } else {
        assert.ok(docs.evidence!.includes('Made-up SAP Basis lead'), 'the evidence pack names who it is left with');
      }
    });
  }
}

test('the walk reaches every kind of question the screens ask', () => {
  const found = new Set(kinds().map(k => k.item.kind));
  for (const kind of ['role', 'system', 'number', 'text', 'access', 'ways', 'free', 'choice'] as const) assert.ok(found.has(kind), `no ${kind} question in the walk`);
});
