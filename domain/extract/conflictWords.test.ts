// Conflicts as a person reads them: the walk of the twenty-fourth release (19 December 2026), findings 2 and 3, on its
// two made-up sources (eval/walk-24/), and the stored checks of the made-up sample (domain/extract/fixtures/
// stored-questions.json, the sample's two real disagreements as eval/corpus/ap-invoice/expected.model.json has them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assembleModel, type MergeFactsOutput, type MergeFlowOutput } from './assemble.ts';
import type { Candidate, CandidateSet } from './candidates.ts';
import { conflictAsking, notOneWayIn, plainStatusWords, wayInValue } from './conflictWords.ts';
import { CONFLICTS_LINE } from './tasks.ts';
import { questionsFound } from '../../eval/scorer.ts';
import type { ElementTarget, ProcessModel, SourceRef } from '../processModel/types.ts';

const read = (path: string) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8'));
const WALK: Record<string, URL> = {
  'made-up-refunds-sop.md': new URL('../../eval/walk-24/made-up-refunds-sop.md', import.meta.url),
  'made-up-refunds-call.txt': new URL('../../eval/walk-24/made-up-refunds-call.txt', import.meta.url),
};
const text = (name: string) => fs.readFileSync(WALK[name]!, 'utf8');
const ref = (sourceId: string, excerpt: string): SourceRef => ({ sourceId, locator: {}, excerpt });
const STORED_WORDS = /confirmed_absent|confirmed absent|\breported\b|\bconfirmed\b/i;

/** Every passage quoted below is a line of the walk's made-up sources, word for word. */
const quote = (name: string, words: string) => { assert.ok(text(name).includes(words), words); return words; };

function walk(extra: Partial<MergeFactsOutput> = {}, extraItems: Candidate[] = []) {
  const c = (id: string, kind: Candidate['kind'], sourceId: string, excerpt: string, data: Record<string, unknown>): Candidate =>
    ({ id, kind, sourceId, order: 0, ref: ref(sourceId, quote(sourceId === 'sop' ? 'made-up-refunds-sop.md' : 'made-up-refunds-call.txt', excerpt)), data });
  const items: Candidate[] = [
    c('Y1', 'system', 'sop', 'The finance assistant records the refund in NetSuite as a credit memo, through NetSuite\'s own screens.', { name: 'NetSuite' }),
    c('Y2', 'system', 'call', 'NetSuite has a REST API for credit memos, but it is not switched on for us.', { name: 'NetSuite' }),
    c('I1', 'interface', 'sop', 'The finance assistant records the refund in NetSuite as a credit memo, through NetSuite\'s own screens.', { system: 'NetSuite', method: 'ui', name: '', operations: ['create credit memo'], access: 'confirmed' }),
    c('I2', 'interface', 'call', 'NetSuite has a REST API for credit memos, but it is not switched on for us.', { system: 'NetSuite', method: 'api', name: 'NetSuite REST API', operations: ['create credit memo'], access: 'confirmed_absent' }),
    c('I3', 'interface', 'call', 'So the credit memo is still typed into NetSuite\'s screens by the finance assistant.', { system: 'NetSuite', method: 'ui', name: '', operations: ['create credit memo'], access: 'confirmed' }),
    c('B1', 'rule', 'sop', 'Refunds above 500 EUR are approved by the Customer Service Manager', { name: 'Approval threshold', condition: 'refund above 500 EUR', action: 'approved by the Customer Service Manager' }),
    c('B2', 'rule', 'call', 'Approval is needed above 300 EUR now, not 500.', { name: 'Approval threshold', condition: 'refund above 300 EUR', action: 'approved' }),
    c('M1', 'metric', 'sop', 'About 250 refunds a month.', { kind: 'volume', label: 'Refunds a month', value: 250, low: null, high: null, unit: 'refunds', period: 'per month' }),
    c('M2', 'metric', 'call', 'We see about 400 refunds a month', { kind: 'volume', label: 'Refunds a month', value: 400, low: null, high: null, unit: 'refunds', period: 'per month' }),
    ...extraItems,
  ];
  const set: CandidateSet = { sources: [{ sourceId: 'sop', title: 'made-up-refunds-sop.md', kind: 'sop' }, { sourceId: 'call', title: 'made-up-refunds-call.txt', kind: 'transcript' }], items };
  const flow: MergeFlowOutput = { roles: [], systems: [{ key: 'ns', name: 'NetSuite', kind: 'erp', members: ['Y1', 'Y2'] }], steps: [], gateways: [], events: [{ key: 'a', kind: 'start', name: 'Start', members: [] }, { key: 'b', kind: 'end', name: 'End', members: [] }], flows: [{ from: 'a', to: 'b', label: '' }] };
  const facts: MergeFactsOutput = {
    rules: [{ name: 'Approval threshold', condition: 'refund above 500 EUR', action: 'approved by the Customer Service Manager', members: ['B1', 'B2'] }],
    exceptions: [],
    interfaces: [
      { system: 'NetSuite', method: 'ui', name: '', operations: ['create credit memo'], access: 'confirmed', members: ['I1', 'I3'] },
      { system: 'NetSuite', method: 'api', name: 'NetSuite REST API', operations: ['create credit memo'], access: 'confirmed_absent', members: ['I2'] },
    ],
    metrics: [{ label: 'Refunds a month', chosen: 'M1', members: ['M1', 'M2'] }],
    // The walk's three conflicts, the first as the reading wrote it (finding 2).
    conflicts: [
      { summary: 'NetSuite integration is described as a confirmed UI process in one source, while a NetSuite REST API for credit memos is confirmed_absent in another.', about: 'interface', members: ['I1', 'I2'] },
      { summary: 'The refund approval threshold is 500 EUR in the SOP but 300 EUR in the call notes.', about: 'rule', members: ['B1', 'B2'] },
      { summary: 'Monthly refund volume is about 250 in the SOP but about 400 in the call notes.', about: 'metric', members: ['M1', 'M2'] },
    ],
    // The walk's questions beside them (finding 3): the first asks the threshold's disagreement again.
    questions: [
      { question: 'What is the current refund approval threshold?', whyItMatters: 'Approval routing depends on it.', members: ['B2'] },
      { question: 'When may store credit be given instead of money, and who decides?', whyItMatters: 'It is not written down anywhere.', members: [] },
      { question: 'Who approves refunds above the threshold when the Customer Service Manager is away?', whyItMatters: 'Approval routing depends on it.', members: [] },
    ],
    ...extra,
  };
  return assembleModel('Customer refunds (made up)', set, flow, facts);
}

test('the instruction: different ways in are not a conflict, and a way in\'s state in plain words', () => {
  assert.match(CONFLICTS_LINE, /Different ways in of one application \(for example its screens, and an API that is not switched on\) are not a conflict/);
  assert.match(CONFLICTS_LINE, /never a stored word such as confirmed_absent\.$/);
});

test('the walk: NetSuite\'s screens and its API not switched on are not a conflict; the two real disagreements stay', () => {
  const { model, report } = walk();
  assert.deepEqual(model.conflicts.map(k => k.target.kind), ['rule', 'metric']);
  assert.equal(report.waysIn!.length, 1);
  assert.match(report.waysIn![0]!, /^NetSuite integration/);
  assert.ok(report.dropped.some(d => d.includes('different ways in of one application')));
  // Both ways in are still on the application, as facts.
  assert.deepEqual(model.systems.find(s => s.name === 'NetSuite')!.access.map(a => a.method), ['ui', 'api']);
});

test('the walk: no stored status word in any conflict\'s summary or values', () => {
  const { model } = walk();
  for (const k of model.conflicts) for (const t of [k.summary, ...k.values.map(v => v.value)]) assert.doesNotMatch(t, STORED_WORDS, t);
});

test('the walk: the threshold is not asked again as a question; the other questions stay', () => {
  const { model, report } = walk();
  const asked = model.openQuestions.map(q => q.question);
  assert.ok(!asked.includes('What is the current refund approval threshold?'));
  assert.ok(asked.includes('When may store credit be given instead of money, and who decides?'));
  // Asks something more than the disagreement (who, when away): kept.
  assert.ok(asked.includes('Who approves refunds above the threshold when the Customer Service Manager is away?'));
  assert.deepEqual(report.askedAsConflict, [{ question: 'What is the current refund approval threshold?', conflict: 'The refund approval threshold is 500 EUR in the SOP but 300 EUR in the call notes.' }]);
});

test('a real disagreement about one way in stays, in the product\'s words', () => {
  const extra: Candidate[] = [{ id: 'I4', kind: 'interface', sourceId: 'sop', order: 0, ref: ref('sop', 'made up'), data: { system: 'NetSuite', method: 'api', name: 'NetSuite REST API', operations: ['create credit memo'], access: 'reported' } }];
  const { model, report } = walk({
    conflicts: [{ summary: 'One source says the NetSuite REST API is "reported"; another says it is confirmed_absent.', about: 'interface', members: ['I1', 'I2', 'I4'] }],
    questions: [],
  }, extra);
  assert.equal(report.waysIn!.length, 0);
  const k = model.conflicts[0]!;
  // The screens are not part of the disagreement: only the API's two states are kept.
  assert.deepEqual(k.values.map(v => v.value).sort(), ['NetSuite REST API: exists, not confirmed for use', 'NetSuite REST API: not available']);
  assert.equal(k.summary, 'One source says the NetSuite REST API is exists, not confirmed for use; another says it is not available.');
  assert.doesNotMatch(k.summary, /confirmed_absent|"reported"/);
});

test('notOneWayIn: only ways in of one application, grouped by method', () => {
  const w = (application: string | null, method: string, access: string) => ({ application, method, access });
  assert.deepEqual(notOneWayIn([w('ns', 'ui', 'confirmed'), w('ns', 'api', 'confirmed_absent')]), []);
  assert.deepEqual(notOneWayIn([w('ns', 'api', 'reported'), w('ns', 'api', 'confirmed_absent')]), [0, 1]);
  assert.deepEqual(notOneWayIn([w('ns', 'ui', 'confirmed'), w('ns', 'api', 'reported'), w('ns', 'api', 'confirmed_absent')]), [1, 2]);
  // Two applications, a member that is not a way in, or an application not known: left as it is.
  assert.deepEqual(notOneWayIn([w('ns', 'ui', 'confirmed'), w('stripe', 'api', 'confirmed')]), [0, 1]);
  assert.deepEqual(notOneWayIn([w('ns', 'ui', 'confirmed'), null]), [0, 1]);
  assert.deepEqual(notOneWayIn([w(null, 'ui', 'confirmed'), w(null, 'api', 'reported')]), [0, 1]);
});

test('plainStatusWords: the stored words where they stand as stored values, ordinary words left alone', () => {
  assert.equal(plainStatusWords('The API is confirmed_absent.'), 'The API is not available.');
  assert.equal(plainStatusWords('The API is Confirmed-Absent.'), 'The API is not available.');
  assert.equal(plainStatusWords('access: reported; the screens (confirmed)'), 'access: exists, not confirmed for use; the screens (can be used)');
  assert.equal(plainStatusWords('It is `unknown` in one source.'), 'It is not known in one source.');
  assert.equal(plainStatusWords('The volume was reported by finance and confirmed by the SOP.'), 'The volume was reported by finance and confirmed by the SOP.');
  assert.equal(wayInValue({ method: 'api', access: 'confirmed_absent' }), 'api: not available');
  assert.equal(wayInValue({ name: 'REST API', method: 'api', access: 'odd' }), 'REST API: not known');
});

test('conflictAsking: by target, and by the conflict\'s own words only when the question asks nothing more', () => {
  const k = { id: 'k1', target: { kind: 'rule', id: 'br-1', field: 'condition' } as ElementTarget, summary: 'The refund approval threshold is 500 EUR in the SOP but 300 EUR in the call notes.', values: [{ value: 'refund above 500 EUR', sources: [] }, { value: 'refund above 300 EUR', sources: [] }], resolution: null };
  const meta: ElementTarget = { kind: 'meta' };
  assert.equal(conflictAsking('What is the current refund approval threshold?', meta, [k]), k);
  assert.equal(conflictAsking('Is the refund approval threshold 500 EUR or 300 EUR?', meta, [k]), k);
  assert.equal(conflictAsking('Anything about this rule?', { kind: 'rule', id: 'br-1' }, [k]), k);
  assert.equal(conflictAsking('What is the refund approval threshold for business customers?', meta, [k]), null);
  assert.equal(conflictAsking('Is the threshold 1,000 EUR for refunds?', meta, [k]), null);
  assert.equal(conflictAsking('Threshold?', meta, [k]), null);
  assert.equal(conflictAsking('What is the current refund approval threshold?', meta, [{ ...k, resolution: { chosen: '300', by: 'Made-up Priya', reason: 'policy' } }]), null);
});

// The stored checks of the made-up sample: 15 runs, 379 questions from the facts merge, against the sample's two real
// disagreements as the gold has them (no stored check kept its conflicts' text; their counts are in stored.json).
const GOLD: ProcessModel = read('../../eval/corpus/ap-invoice/expected.model.json');
const RUNS: { run: string; questions: string[] }[] = read('./fixtures/stored-questions.json').runs;
const goldWords = (t: ElementTarget) => t.kind === 'rule' ? GOLD.rules.find(r => r.id === t.id)?.condition ?? '' : t.kind === 'metric' ? GOLD.meta.metrics.find(m => m.id === t.id)?.label ?? '' : '';

test('the stored checks: one question of 379 asks a listed disagreement again, and no expected question is lost', () => {
  const left: string[] = [];
  const kept: { run: string; questions: string[] }[] = RUNS.map(r => ({ run: r.run, questions: r.questions.filter(q => !conflictAsking(q, { kind: 'meta' }, GOLD.conflicts, goldWords) || (left.push(q), false)) }));
  assert.equal(RUNS.flatMap(r => r.questions).length, 379);
  assert.deepEqual(left, ['Is SAP configured with the price tolerance policy of 2% or INR 5,000 whichever is lower?']);
  for (const [i, r] of RUNS.entries()) {
    const gold = GOLD.openQuestions.map(q => ({ id: q.id, question: q.question, matchKeywords: (q as { matchKeywords?: string[] }).matchKeywords }));
    const before = questionsFound(r.questions.map(question => ({ question })), gold).found;
    const after = questionsFound(kept[i]!.questions.map(question => ({ question })), gold).found;
    assert.deepEqual(after, before, r.run);
  }
});
