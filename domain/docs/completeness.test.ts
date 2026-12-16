// Nothing a person confirmed is missing from the documents (overnight plan of 12 to 13 December 2026, second chat,
// block 3). For each made-up process, every fact the process holds (`factsOf`) appears in the words of the BRD, PDD,
// FRD, SDD or evidence pack the process offers, or is on one of two named lists:
// - LEFT_OUT: left out on purpose, each with its reason;
// - GAPS: found by this walk and not fixed yet, each with why and the advice (in the pull request and the report).
// A fact that is on neither list fails, and so does a gap that is no longer one, so both lists stay true.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { decideApproach, setPurpose } from '../processModel/patch.ts';
import { asksQuestion } from '../plan/purpose.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { keepInputFrom } from './approving.ts';
import { buildKeptDocuments } from './keep.ts';
import { buildEvidence } from './evidence.ts';
import { toMarkdown } from './markdown.ts';
import { bigModel, bigSources } from './bigModel.ts';
import { factsOf, missingFrom, type HeldFact } from './completeness.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const goldSources = () => [...new Set(gold().steps.flatMap(s => s.sources.map(x => x.sourceId)))].map(key => ({ key, title: `Made-up ${key}` }));
const AT = '2026-12-13T00:00:00.000Z';

const PROCESSES: { name: string; model: () => ProcessModel; sources: () => { key: string; title: string }[] }[] = [
  { name: 'the sample, assessed', model: gold, sources: goldSources },
  { name: 'the sample with its approach decided', model: () => decideApproach(gold(), { approach: 'rpa', reason: 'Made-up: one RPA platform for every process', by: null, at: AT }).model, sources: goldSources },
  { name: 'the sample documented as it is', model: () => setPurpose(gold(), { value: 'as_is', by: null, at: AT }).model, sources: goldSources },
  {
    name: 'the sample as work not done today', sources: goldSources,
    model: () => { const m = gold(); m.meta.brief = { doneToday: { value: 'no', status: 'user-confirmed', sources: [] }, kind: { value: 'tool', status: 'user-confirmed', sources: [] } }; return m; },
  },
  { name: 'the big made-up process', model: bigModel, sources: bigSources },
];

/** The documents the process offers, as a person reads them, and the evidence pack. */
function documents(m: ProcessModel, sources: { key: string; title: string }[]): Record<string, string> {
  const input = keepInputFrom({ model: m, decisions: emptyDecisions(), stored: [], sources, names: {}, edits: [], testEdits: [], layouts: {} }, { label: 'Revision 1', state: 'working', date: '13 December 2026' });
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(buildKeptDocuments(input).documents)) if (v && k !== 'tests' && k !== 'agent') out[k] = toMarkdown(v);
  out.evidence = toMarkdown(buildEvidence({
    ...input, revisions: [{ revNo: 1, state: 'working', createdAt: AT, approvedAt: null, approvedBy: null }], revNo: 1,
    allSources: sources.map(s => ({ ...s, kind: 'Word document', createdAt: AT, passages: 1, archived: false })), proposals: [], boardStatus: {}, testEdits: [], comments: [], names: {},
  }));
  return out;
}

type Rule = { kinds: string[]; when: (m: ProcessModel, f: HeldFact) => boolean; why: string };
const asIs = (m: ProcessModel) => m.meta.purpose?.value === 'as_is';

/** Left out on purpose. */
const LEFT_OUT: Rule[] = [
  {
    kinds: ['way in name', 'way in operation', 'way in note'], when: asIs,
    why: 'How software can reach an application serves an assessment. A process documented as it is lists its applications and the steps that use them, and asks nothing about ways in (package 8).',
  },
  {
    kinds: ['open question'], when: (m, f) => asIs(m) && !asksQuestion(m, m.openQuestions.find(q => f.path.startsWith(`openQuestions[${q.id}]`))!),
    why: 'A question that serves an assessment is not listed for a process documented as it is; it stays on the record (package 8).',
  },
  {
    kinds: ['figure label'], when: (m, f) => asIs(m) && /m-volume|m-exception-rate|m-aht|m-fte/.test(f.path),
    why: 'The as-is overview shows the volume, the time per case, the people and the share leaving the standard path under its own labels ("Cases handled" …); the value and its source are there.',
  },
];

/** Found by the walk and not fixed: each changes the demo's approved version 1, so each is the owner's call (see the pull request). */
const GAPS: Rule[] = [
  {
    kinds: ['conflict'], when: m => m.conflicts.some(c => !c.resolution),
    why: 'Where the sources disagree and no person has chosen, no document says so: the PDD and the BRD show one of the values as if the sources agreed.',
  },
  {
    kinds: ['way in note'], when: m => !asIs(m),
    why: 'A way in\'s note (what enabling it needs, for example) is in no document: the interfaces tables have no column for it.',
  },
];

const on = (rules: Rule[], m: ProcessModel, f: HeldFact) => rules.find(r => r.kinds.includes(f.kind) && r.when(m, f));

for (const p of PROCESSES) {
  test(`every fact of ${p.name} is in a document, or left out on purpose, or a named gap`, () => {
    const m = p.model();
    const docs = documents(m, p.sources());
    const facts = factsOf(m);
    assert.ok(facts.length > 50, 'the walk reads the process');
    const missing = missingFrom(facts, Object.values(docs));
    const unexplained = missing.filter(f => !on(LEFT_OUT, m, f) && !on(GAPS, m, f));
    assert.deepEqual(unexplained.map(f => `${f.path} (${f.kind}): ${f.text}`), [], `in no document of ${Object.keys(docs).join(', ')}`);
    // A gap on the list must still be one, so the list says what is true.
    for (const g of GAPS) {
      const expected = facts.some(f => g.kinds.includes(f.kind) && g.when(m, f));
      if (expected) assert.ok(missing.some(f => g.kinds.includes(f.kind) && g.when(m, f)), `fixed, so take it off GAPS: ${g.why}`);
    }
  });
}

test('the walk reads every part of the Process Model, so a new part cannot be left out unnoticed', () => {
  const WALKED = ['meta', 'roles', 'systems', 'events', 'steps', 'gateways', 'flows', 'rules', 'exceptions', 'dataObjects', 'painPoints', 'controls', 'risks', 'openQuestions', 'conflicts'];
  const NOT_FACTS = ['schemaVersion'];
  for (const p of PROCESSES) assert.deepEqual(Object.keys(p.model()).filter(k => !WALKED.includes(k) && !NOT_FACTS.includes(k)), [], p.name);
});

