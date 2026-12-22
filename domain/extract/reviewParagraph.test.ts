// A step that alone holds a paragraph of the procedure is not removed as an "outcome" (owner's yes, 22 December 2026;
// claude/second-chat-22-dec.md, part 3). The refunds check of 22 December read "Pass the request to the seller" from
// the SOP's exceptions, the merge kept it, and the review took it out: "ends this case path". Two earlier checks, given
// the same step, kept it. Replayed on every stored review (domain/extract/fixtures/stored-reviews.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyReview, onlyStepOnParagraph, type ReviewOutput } from './review.ts';
import type { CandidateSet } from './candidates.ts';
import type { MergeFlowOutput } from './assemble.ts';
import type { SourceLocator } from '../processModel/types.ts';
import { parseFile } from '../ingest/parsers/index.ts';
import { FORMAT_LABEL } from '../workspace/sources.ts';
import { CASES } from '../../eval/corpus/cases.ts';
import { matchByName } from '../../eval/scorer.ts';

interface Stored {
  run: string; case: string; date: string; candidates: [string, string, string][];
  steps: { key: string; name: string; systems: string[]; members: string[] }[]; events: { key: string; kind: 'start' | 'end'; name: string }[];
  flows: [string, string][]; merges: { step: string; into: string }[]; removals: ReviewOutput['removals'];
}
const RUNS: Stored[] = JSON.parse(fs.readFileSync(new URL('./fixtures/stored-reviews.json', import.meta.url), 'utf8')).runs;

/** Each written document's passages, by id, from the cases' own files. */
const PLACES = new Map<string, SourceLocator>();
for (const id of new Set(RUNS.map(r => r.case))) {
  for (const s of CASES[id]!.sources.filter(x => /\.(docx|md)$/.test(x.file))) {
    const r = await parseFile({ name: s.file, bytes: new Uint8Array(fs.readFileSync(new URL(`../../eval/corpus/${CASES[id]!.dir}/${s.file}`, import.meta.url))), sourceId: s.sourceId });
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') for (const g of r.segments) PLACES.set(`${id}/${g.id}`, g.locator);
  }
}
/** What a person's upload of the same file is called on the Sources stage. */
const uploaded = (file: string, kind: string) => (/\.docx$/.test(file) ? FORMAT_LABEL.docx : /\.md$/.test(file) ? FORMAT_LABEL.md : kind);
const flowOf = (r: Stored): MergeFlowOutput => ({
  roles: [], systems: [], gateways: [], events: r.events.map(e => ({ ...e, members: [] })), flows: r.flows.map(([from, to]) => ({ from, to, label: '' })),
  steps: r.steps.map(s => ({ ...s, description: '', taskType: 'user', roles: [] })),
});
const setOf = (r: Stored, kindOf: (file: string, kind: string) => string = (_, kind) => kind): CandidateSet => ({
  sources: CASES[r.case]!.sources.map(s => ({ sourceId: s.sourceId, title: s.title, kind: kindOf(s.file, s.kind) })),
  items: r.candidates.map(([id, sourceId, passage], order) => ({ id, kind: 'step', sourceId, order, ref: { sourceId, locator: PLACES.get(`${r.case}/${passage}`) ?? {}, excerpt: '' }, data: {} })),
});
const reviewOf = (r: Stored): ReviewOutput => ({ merges: r.merges.map(m => ({ ...m, reason: '' })), removals: r.removals });
/** The rule alone switched off: no source is a written document. Every other rule reads the places or the flowchart. */
const withoutRule = (_: string, kind: string) => (/flowchart/i.test(kind) ? kind : 'notes');

for (const [labels, kindOf] of [['the check\'s own labels', undefined], ['the labels a person\'s uploads carry', uploaded]] as const) {
  test(`the 39 stored reviews, with ${labels}: the rule keeps "Pass request to seller" in 2b7beb86 and changes nothing else`, () => {
    assert.equal(RUNS.length, 39);
    const changed: string[] = [];
    let removed = 0;
    for (const r of RUNS) {
      const before = applyReview(flowOf(r), reviewOf(r), setOf(r, withoutRule));
      const now = applyReview(flowOf(r), reviewOf(r), setOf(r, kindOf));
      removed += before.applied.filter(a => a.startsWith('removed')).length;
      if (r.run !== '2b7beb86') { assert.deepEqual(now, before, r.run); continue; }
      changed.push(r.run);
      const kept = now.flow.steps.filter(s => !before.flow.steps.some(b => b.key === s.key));
      assert.deepEqual(kept.map(s => s.name), ['Pass request to seller']);
      assert.deepEqual(now.skipped.filter(s => !before.skipped.includes(s)), ['remove s3: it is the only step for a paragraph of the procedure (sop, section 5, line 33)']);
      // Its way in and its way out stay as the merge drew them, and the weekly report is still outside the scope.
      assert.deepEqual(now.flow.flows.filter(f => f.from === 's3' || f.to === 's3').map(f => [f.from, f.to]), [['g1', 's3'], ['s3', 'e2']]);
      assert.ok(now.applied.some(a => a.startsWith('removed "Review refunds report" (outside_scope)')));
    }
    assert.deepEqual(changed, ['2b7beb86']);
    assert.ok(removed > 100, `${removed} removals replayed`);
  });
}

test('2b7beb86 against the gold: every step found, and 11 of its 12 steps correct', () => {
  const r = RUNS.find(x => x.run === '2b7beb86')!;
  const gold = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/refunds/expected.model.json', import.meta.url), 'utf8'));
  const found = (kindOf?: typeof uploaded) => { const { steps } = applyReview(flowOf(r), reviewOf(r), setOf(r, kindOf)).flow; return [matchByName(gold.steps, steps.map(s => ({ id: s.key, name: s.name }))).size, gold.steps.length, steps.length]; };
  assert.deepEqual(found(withoutRule), [10, 11, 11]);
  assert.deepEqual(found(), [11, 11, 12]);
});

// A made-up procedure: two steps drawn from one paragraph, and one alone on the next.
const DUPLICATE = { section: '4', heading: '4 Checks', lineStart: 10, lineEnd: 10 }, SELLER = { section: '5', heading: '5 Exceptions', lineStart: 14, lineEnd: 14 };
function madeUp(over: { kind?: string; seller?: SourceLocator; sellerTo?: string } = {}) {
  const item = (id: string, sourceId: string, locator: SourceLocator) => ({ id, kind: 'step' as const, sourceId, order: 0, ref: { sourceId, locator, excerpt: '' }, data: {} });
  const set: CandidateSet = {
    sources: [{ sourceId: 'doc-1', title: 'Made-up procedure', kind: over.kind ?? 'Word document' }, { sourceId: 'call-1', title: 'Made-up call', kind: 'Meeting transcript' }],
    items: [item('S1', 'doc-1', DUPLICATE), item('S2', 'doc-1', { ...DUPLICATE }), item('S3', 'doc-1', over.seller ?? SELLER), item('S4', 'call-1', { timestamp: '00:01:00' }), item('S5', 'doc-1', { section: '6', heading: '6 Pay', lineStart: 18, lineEnd: 18 })],
  };
  const step = (key: string, name: string, members: string[]) => ({ key, name, description: '', taskType: 'user' as const, roles: [] as string[], systems: [] as string[], members });
  const flow: MergeFlowOutput = {
    roles: [], systems: [], gateways: [],
    steps: [step('check', 'Check for duplicates', ['S1']), step('reject', 'Reject duplicate', ['S2', 'S4']), step('seller', 'Pass request to seller', ['S3']), step('pay', 'Pay', ['S5'])],
    events: [{ key: 'x', kind: 'end', name: 'Rejected', members: [] }, { key: 'y', kind: 'end', name: 'With the seller', members: [] }, { key: 'z', kind: 'end', name: 'Paid', members: [] }],
    flows: [['check', 'reject'], ['reject', 'x'], ['check', 'seller'], ['seller', over.sellerTo ?? 'y'], ['check', 'pay'], ['pay', 'z']].map(([from, to]) => ({ from: from!, to: to!, label: '' })),
  };
  return { set, flow };
}
const remove = (m: ReturnType<typeof madeUp>, step: string, kind: ReviewOutput['removals'][number]['kind'] = 'outcome') => applyReview(m.flow, { merges: [], removals: [{ step, kind, reason: 'made up' }] }, m.set);
const has = (r: ReturnType<typeof remove>, key: string) => r.flow.steps.some(s => s.key === key);

test('two steps on one paragraph: the one that ends the case is still removed', () => {
  const r = remove(madeUp(), 'reject');
  assert.ok(!has(r, 'reject'));
  assert.deepEqual(r.skipped, []);
});

test('alone on its paragraph: kept, with the reason in words', () => {
  const r = remove(madeUp(), 'seller');
  assert.ok(has(r, 'seller'));
  assert.deepEqual(r.skipped, ['remove seller: it is the only step for a paragraph of the procedure (doc-1, section 5, line 14)']);
  assert.deepEqual(r.applied, []);
});

test('alone, but outside the scope, not an activity, or not the end of the case: the review decides', () => {
  assert.ok(!has(remove(madeUp(), 'seller', 'outside_scope'), 'seller'));
  assert.ok(!has(remove(madeUp(), 'seller', 'not_an_activity'), 'seller'));
  assert.ok(!has(remove(madeUp({ sellerTo: 'pay' }), 'seller'), 'seller'));
});

test('what counts as a procedure paragraph: a written document, under a heading or a numbered section', () => {
  for (const kind of [FORMAT_LABEL.docx, FORMAT_LABEL.pdf, FORMAT_LABEL.md, FORMAT_LABEL.txt, 'standard operating procedure', 'policy']) assert.ok(has(remove(madeUp({ kind }), 'seller'), 'seller'), kind);
  for (const kind of [FORMAT_LABEL.vtt, FORMAT_LABEL.eml, FORMAT_LABEL.pptx, FORMAT_LABEL.xlsx, 'Description', 'Discovery answers', 'Answers session', 'notes']) assert.ok(!has(remove(madeUp({ kind }), 'seller'), 'seller'), kind);
  // A heading is enough; notes typed with neither a heading nor a number are not a procedure.
  assert.ok(has(remove(madeUp({ seller: { heading: 'Exceptions', lineStart: 14 } }), 'seller'), 'seller'));
  assert.ok(!has(remove(madeUp({ seller: { lineStart: 14 } }), 'seller'), 'seller'));
});

test('once the other step on the paragraph has gone, the one left is kept', () => {
  const m = madeUp();
  m.flow.steps[0]!.members = [];
  assert.equal(onlyStepOnParagraph('reject', m.flow.steps, m.set)?.id, 'S2');
  const both = madeUp();
  both.flow.flows = both.flow.flows.filter(f => f.from !== 'check').concat({ from: 'check', to: 'x', label: '' });
  const r = applyReview(both.flow, { merges: [], removals: [{ step: 'reject', kind: 'outcome', reason: '' }, { step: 'check', kind: 'outcome', reason: '' }] }, both.set);
  assert.deepEqual([has(r, 'reject'), has(r, 'check')], [false, true]);
});
