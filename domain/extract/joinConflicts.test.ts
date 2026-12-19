// Each disagreement once (owner, night of 18 to 19 December 2026). The extraction check of 18 December listed 17
// conflicts on the made-up sample, against 7 to 13 in the 15 stored checks before, with the same candidates,
// instructions and model, and every expected conflict found: the same disagreement listed again. Two parts:
// - the instruction's line, word for word (tasks.ts, CONFLICTS_LINE);
// - the backstop in assembly, with no AI call (assemble.ts, joinSameDisagreements): conflicts on the same target that
//   share a value become one, keeping every value and every source.
// The stored checks' conflicts themselves are not in the repository (eval/facts-replay/stored.json keeps their counts
// only), so the counts below are theirs and the conflicts are built in the reading's own shape on the sample's two
// real disagreements (eval/corpus/ap-invoice/expected.model.json: the price tolerance and the monthly volume).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assembleModel, joinSameDisagreements, type MergeFactsOutput, type MergeFlowOutput } from './assemble.ts';
import type { Candidate, CandidateSet } from './candidates.ts';
import { CONFLICTS_LINE, FACTS_TASKS } from './tasks.ts';
import { score } from '../../eval/scorer.ts';
import type { Conflict, ProcessModel, SourceRef } from '../processModel/types.ts';

const read = (path: string) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8'));
const STORED: { run: string; conflicts: number }[] = read('../../eval/facts-replay/stored.json').runs;
const GOLD: ProcessModel = read('../../eval/corpus/ap-invoice/expected.model.json');
/** The extraction check of 18 December 2026 (run 50307878047): conflicts listed by the facts merge. */
const TONIGHT = 17;

const ref = (sourceId: string, excerpt: string): SourceRef => ({ sourceId, locator: {}, excerpt });
const conflict = (summary: string, target: Conflict['target'], values: [string, SourceRef[]][], resolution: Conflict['resolution'] = null): Conflict =>
  ({ id: `k-${summary.length}`, target, summary, values: values.map(([value, sources]) => ({ value, sources })), resolution });
const RULE = { kind: 'rule' as const, id: 'br-1', field: 'condition' };

test('the instruction: each disagreement once, word for word, wherever the conflicts are asked', () => {
  assert.equal(CONFLICTS_LINE.split('. Each disagreement once')[1].split(' Different ways in')[0],
    ': candidates from different sources that disagree about the same thing are one conflict, with all their ids in "members".');
  for (const part of ['conflicts-questions', 'conflicts'] as const) {
    assert.ok(FACTS_TASKS[part].instructions.split('\n').includes(CONFLICTS_LINE), part);
  }
  // #583's rule stays: no candidate id in the summary.
  assert.match(CONFLICTS_LINE, /The candidate ids that disagree go in "members", never in the summary\. Do not pick a winner\. Each disagreement once:/);
  // The other parts of the merge are not told about conflicts.
  for (const part of ['rules-exceptions', 'interfaces-metrics'] as const) assert.doesNotMatch(FACTS_TASKS[part].instructions, /disagreement/);
});

test('the same disagreement listed twice is one conflict, with every value and every source', () => {
  const { conflicts, joined } = joinSameDisagreements([
    conflict('Price tolerance: 2% in the SOP, 5% in SAP.', RULE, [['2%', [ref('sop', 'no more than 2%')]], ['5%', [ref('call-3', 'five percent')]]]),
    conflict('Tolerance differs between the call and SAP.', RULE, [['2%', [ref('call-1', 'Two percent on price.')]], ['5% ', [ref('call-3', 'five percent')]]]),
  ]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]!.summary, 'Price tolerance: 2% in the SOP, 5% in SAP.');
  assert.deepEqual(conflicts[0]!.values.map(v => [v.value, v.sources.map(s => s.sourceId)]), [['2%', ['sop', 'call-1']], ['5%', ['call-3']]]);
  assert.deepEqual(joined, [{ summary: 'Tolerance differs between the call and SAP.', keptAs: 'Price tolerance: 2% in the SOP, 5% in SAP.' }]);
});

test('a value said by a third source joins too, and is kept as a value of its own', () => {
  const { conflicts } = joinSameDisagreements([
    conflict('A', RULE, [['2%', [ref('sop', 'a')]], ['5%', [ref('call-3', 'b')]]]),
    conflict('B', RULE, [['5%.', [ref('call-3', 'b')]], ['3%', [ref('call-2', 'c')]]]),
  ]);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0]!.values.map(v => v.value), ['2%', '5%', '3%']);
});

test('kept apart: another target, no value in common, or one already resolved', () => {
  const metric = { kind: 'metric' as const, id: 'm-1', field: 'value' };
  const apart = [
    conflict('Tolerance', RULE, [['2%', [ref('sop', 'a')]], ['5%', [ref('call-3', 'b')]]]),
    conflict('A share of invoices', metric, [['2%', [ref('call-1', 'c')]], ['5%', [ref('sop', 'd')]]]),
    conflict('Another reading of the rule', RULE, [['3%', [ref('call-2', 'e')]], ['4%', [ref('call-1', 'f')]]]),
  ];
  assert.equal(joinSameDisagreements(apart).conflicts.length, 3);
  const resolved = conflict('Chosen', RULE, [['2%', [ref('sop', 'a')]], ['5%', [ref('call-3', 'b')]]], { chosen: '2%', by: 'Made-up Asha', reason: 'policy' });
  assert.equal(joinSameDisagreements([resolved, apart[0]!]).conflicts.length, 2);
  // Not pointed at an element: only a value in common joins them.
  const meta = { kind: 'meta' as const };
  assert.equal(joinSameDisagreements([
    conflict('Cut-off time', meta, [['5 pm', [ref('sop', 'g')]], ['6 pm', [ref('call-1', 'h')]]]),
    conflict('Approver for credit notes', meta, [['the AP lead', [ref('sop', 'i')]], ['the controller', [ref('call-2', 'j')]]]),
  ]).conflicts.length, 2);
});

test('a chain is one disagreement: A shares a value with B only once B has joined C', () => {
  const { conflicts, joined } = joinSameDisagreements([
    conflict('A', RULE, [['1%', [ref('sop', 'a')]], ['2%', [ref('call-1', 'b')]]]),
    conflict('B', RULE, [['3%', [ref('call-2', 'c')]], ['4%', [ref('call-3', 'd')]]]),
    conflict('C', RULE, [['2%', [ref('call-1', 'b')]], ['3%', [ref('call-2', 'c')]]]),
  ]);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0]!.values.map(v => v.value).sort(), ['1%', '2%', '3%', '4%']);
  assert.equal(joined.length, 2);
});

// The real assembly on a merge answer in the reading's own shape: the sample's two real disagreements, each listed
// again with other members, and disagreements of their own on other things, which stay apart.
function assembleListing(listed: number, distinct = 7) {
  const c = (id: string, kind: Candidate['kind'], sourceId: string, excerpt: string, data: Record<string, unknown>, order = 0): Candidate => ({ id, kind, sourceId, order, ref: ref(sourceId, excerpt), data });
  const items: Candidate[] = [
    c('B1', 'rule', 'sop', 'by no more than 2% or INR 5,000 per invoice, whichever is lower', { name: 'Price tolerance', condition: 'price within 2% or INR 5,000, whichever is lower', action: 'post' }),
    c('B2', 'rule', 'call-1', 'Two percent on price.', { name: 'Price tolerance', condition: 'price within 2%', action: 'post' }),
    c('B3', 'rule', 'call-3', 'it\'s set to five percent upper and five percent lower', { name: 'Price tolerance', condition: 'price within 5% upper and lower, no amount limit', action: 'post' }),
    c('M1', 'metric', 'call-1', 'nine, ten thousand a month lately', { kind: 'volume', label: 'Monthly volume', value: null, low: 9000, high: 10000, unit: 'invoices', period: 'per month' }),
    c('M2', 'metric', 'sop', 'approximately 8,500 invoices per month', { kind: 'volume', label: 'Monthly volume', value: 8500, low: null, high: null, unit: 'invoices', period: 'per month' }),
  ];
  // Other things the sources disagree on, each its own: two passages each, made up.
  for (let i = 1; i <= distinct - 2; i++) {
    items.push(c(`X${i}a`, 'step', 'sop', `Made-up step ${i} is done by the AP Clerk`, { name: `Step ${i}` }, i));
    items.push(c(`X${i}b`, 'step', 'call-2', `Made-up step ${i} is done by the buyer`, { name: `Step ${i}` }, i));
  }
  const sources = [...new Set(items.map(x => x.sourceId))].map(sourceId => ({ sourceId, title: sourceId, kind: 'transcript' }));
  const set: CandidateSet = { sources, items };
  const flow: MergeFlowOutput = { roles: [], systems: [], steps: [], gateways: [], events: [{ key: 'a', kind: 'start', name: 'Start', members: [] }, { key: 'b', kind: 'end', name: 'End', members: [] }], flows: [{ from: 'a', to: 'b', label: '' }] };
  const real: MergeFactsOutput['conflicts'] = [
    { summary: 'Price tolerance: the SOP and the first call say 2%; SAP is set at 5% with no amount limit.', about: 'rule', members: ['B1', 'B2', 'B3'] },
    { summary: 'Monthly volume: about 9,000 to 10,000 per month lately against about 8,500 in the SOP.', about: 'metric', members: ['M1', 'M2'] },
  ];
  const own: MergeFactsOutput['conflicts'] = Array.from({ length: distinct - 2 }, (_, i) => ({ summary: `Who does made-up step ${i + 1}: the AP Clerk or the buyer.`, about: 'other' as const, members: [`X${i + 1}a`, `X${i + 1}b`] }));
  // The same two disagreements listed again, as the merge does: other wording, another pair of the same members.
  const again: MergeFactsOutput['conflicts'][number][] = [
    { summary: 'The tolerance in SAP (5%) is wider than the policy (2%).', about: 'rule', members: ['B3', 'B1'] },
    { summary: 'The call names a 2% tolerance; SAP allows 5%.', about: 'rule', members: ['B2', 'B3'] },
    { summary: 'Invoices a month: recent months against the SOP\'s average.', about: 'metric', members: ['M2', 'M1'] },
  ];
  const repeats = Array.from({ length: listed - distinct }, (_, i) => again[i % again.length]!);
  const facts: MergeFactsOutput = {
    rules: [{ name: 'Price tolerance', condition: 'price within 2% or INR 5,000, whichever is lower', action: 'post', members: ['B1', 'B2', 'B3'] }],
    exceptions: [], interfaces: [],
    metrics: [{ label: 'Monthly volume', chosen: 'M2', members: ['M1', 'M2'] }],
    conflicts: [...real, ...own, ...repeats], questions: [],
  };
  return assembleModel('Vendor invoice processing (made up)', set, flow, facts);
}

for (const { run, conflicts: listed } of [...STORED, { run: 'tonight', conflicts: TONIGHT }]) {
  test(`${run}: ${listed} conflicts listed, ${Math.min(listed, 7)} stored, each disagreement once, every expected conflict still found`, () => {
    const distinct = Math.min(listed, 7);
    const { model, report } = assembleListing(listed, distinct);
    assert.equal(model.conflicts.length, distinct);
    assert.equal(report.joined.length, listed - distinct);
    // Every value and every source of the listed conflicts is still there, in the conflict kept.
    const tolerance = model.conflicts.find(k => k.target.kind === 'rule')!;
    assert.deepEqual(tolerance.values.flatMap(v => v.sources.map(s => s.sourceId)).sort(), ['call-1', 'call-3', 'sop']);
    const volume = model.conflicts.find(k => k.target.kind === 'metric')!;
    assert.deepEqual(volume.values.flatMap(v => v.sources.map(s => s.sourceId)).sort(), ['call-1', 'sop']);
    // The check's own rule for "conflicts found" (eval/scorer.ts): still both of the sample's.
    assert.equal(score(GOLD, { ...GOLD, conflicts: model.conflicts }).conflictRecall, 1);
  });
}

test('the owner\'s conflict (#582) and the questions are untouched by the join', () => {
  const { model, report } = assembleListing(TONIGHT);
  assert.equal(model.conflicts.filter(k => k.target.kind === 'meta' && k.target.field === 'owner').length, 0);
  assert.equal(report.repeated.length, 0);
  assert.ok(report.joined.every(j => j.keptAs.length > 0));
});
