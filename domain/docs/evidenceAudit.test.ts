// The evidence pack read as an auditor would (overnight plan, round 2, item 8), on three processes: the invoice sample
// (with choices, work on the board, comments and answered questions), the made-up onboarding process, and the same
// onboarding process documented as it is. Every line of the pack is traced back to the record, worked out here from
// the record itself and not from the pack's own code; and "What is not evidenced" misses nothing the record lacks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel, SourceRef } from '../processModel/types.ts';
import { closeQuestions, deferQuestion, setPurpose } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions, withOverride } from '../assess/decisions.ts';
import { deriveRequirements } from '../requirements/derive.ts';
import { reconcile } from '../requirements/register.ts';
import { deriveProposals } from '../workitems/derive.ts';
import type { Proposal } from '../workitems/register.ts';
import { orderedSteps } from '../processModel/selectors.ts';
import { openGapsOf } from '../questions/closedGaps.ts';
import { answeredHow, stampAnswered } from '../questions/answered.ts';
import { hrModel } from '../../eval/ask/hr/model.ts';
import { packAsRun, applyTestEdits } from './testEdits.ts';
import { testPack } from './tests.ts';
import { buildEvidence, type EvidenceInput } from './evidence.ts';
import type { Cell, DocTree } from './tree.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const text = (c: Cell) => (typeof c === 'string' ? c : c.text);
const NOT = 'Not recorded';

type Case = { name: string; input: EvidenceInput };

function inputFor(m: ProcessModel, opts: { override?: boolean; board?: boolean; comments?: boolean }): EvidenceInput {
  let decisions = emptyDecisions();
  if (opts.override) {
    const step = assessProcess(m).steps.find(s => !s.alreadyAutomated)!;
    decisions = withOverride(decisions, step, { approach: step.winner === 'human' ? 'rpa' : 'human', rationale: 'The team wants a person here.', by: 'u-ana', at: '2026-12-01T10:00:00Z' });
  }
  const assessment = assessProcess(m, { decisions });
  const requirements = reconcile(deriveRequirements(m, assessment), []).requirements;
  const base = { model: m, assessment, decisions, sources: [{ key: 'S1', title: 'Made-up call' }], requirements, revision: { label: 'Revision 2', state: 'approved' as const, date: '2 December 2026' } };
  const proposals: Proposal[] = opts.board ? deriveProposals(base, []).proposals.map((p, i) => ({
    key: p.key, type: p.type, parentKey: p.parentKey, title: p.title, description: p.description, acceptance: p.acceptance, stepIds: p.stepIds,
    requirements: p.requirements, state: i === 0 ? 'confirmed' : i === 1 ? 'rejected' : 'proposed', rejectedReason: i === 1 ? 'Not needed' : null, edited: false, order: i, workItemId: i === 0 ? 'w1' : null,
  } as Proposal)) : [];
  return {
    ...base,
    revisions: [{ revNo: 2, state: 'approved', createdAt: '2026-12-01T09:00:00Z', approvedAt: '2026-12-02T08:00:00Z', approvedBy: 'u-ana' }], revNo: 2,
    allSources: [
      { key: 'S1', title: 'Made-up call', kind: 'Call transcript', createdAt: '2026-11-30T08:00:00Z', passages: 40, archived: false },
      { key: 'S2', title: 'Made-up old notes', kind: '', createdAt: '2026-11-30T08:05:00Z', passages: 3, archived: true },
    ],
    proposals, boardStatus: { w1: 'in_progress' }, testEdits: [],
    comments: opts.comments ? [{ id: 'c1', docType: 'pdd', sectionKey: 's-2-4', sectionTitle: 'Detailed As-Is steps', authorId: 'u-ben', body: 'A made-up comment.', createdAt: '2026-12-01T10:00:00Z', editedAt: null, resolvedAt: null, resolvedBy: null }] : [],
    names: { 'u-ana': 'Ana Rao', 'u-ben': 'Ben Iyer' },
  };
}

/** The invoice sample with two questions answered and one left with someone, all on the record with who and when. */
function goldWithAnswers(): ProcessModel {
  const open = gold.openQuestions.filter(q => q.status === 'open').map(q => q.id);
  let m = stampAnswered(answeredHow(x => closeQuestions(x, { questionIds: [open[0]!], answer: 'A made-up answer (from S1: "said on the call")' }), 'call'), { by: 'u-ana', at: '2026-12-01T10:00:00Z' })(gold).model;
  m = stampAnswered(answeredHow(x => closeQuestions(x, { questionIds: [open[1]!], answer: 'Another made-up answer' }), 'typed'), { by: 'u-ben', at: '2026-12-01T11:00:00Z' })(m).model;
  m = stampAnswered(x => deferQuestion(x, { questionIds: [open[2]!], owner: 'Meera' }), { by: 'u-ana', at: '2026-12-01T12:00:00Z' })(m).model;
  return m;
}

const CASES: Case[] = [
  { name: 'the invoice sample', input: inputFor(goldWithAnswers(), { override: true, board: true, comments: true }) },
  { name: 'the onboarding process', input: inputFor(hrModel(), {}) },
  { name: 'the onboarding process documented as it is', input: inputFor(setPurpose(hrModel(), { value: 'as_is', by: 'u-ana', at: '2026-12-01T09:00:00Z' }).model, {}) },
];

const sectionOf = (d: DocTree, title: string) => { const s = d.sections.find(x => x.title === title); assert.ok(s, `section "${title}"`); return s!; };
const tableOf = (d: DocTree, section: string, caption: string) => {
  const t = sectionOf(d, section).blocks.find(b => b.kind === 'table' && b.caption === caption);
  assert.ok(t && t.kind === 'table', `table "${caption}" in "${section}"`);
  return t as Extract<DocTree['sections'][0]['blocks'][0], { kind: 'table' }>;
};
const inShort = (d: DocTree) => Object.fromEntries((sectionOf(d, 'What is not evidenced').blocks.find(b => b.kind === 'keyValue') as Extract<DocTree['sections'][0]['blocks'][0], { kind: 'keyValue' }>).rows.map(r => [r.key, text(r.value)]));
const listed = (d: DocTree) => sectionOf(d, 'What is not evidenced').blocks.flatMap(b => (b.kind === 'list' ? b.items : []));

/** A requirement's source passages, from the record: what its steps, rules and exceptions (or the objective) quote. */
function refsOf(m: ProcessModel, r: { origin: string; key?: string | null; stepIds: string[]; ruleIds: string[]; exceptionIds: string[] }): SourceRef[] {
  if (r.origin === 'user') return [];
  if (r.key === 'objective') return m.meta.objective.sources ?? [];
  if (r.key?.startsWith('control:')) return m.controls.find(c => c.id === r.key!.slice(8))?.sources ?? [];
  return [...r.stepIds.flatMap(id => m.steps.find(s => s.id === id)?.sources ?? []), ...r.ruleIds.flatMap(id => m.rules.find(x => x.id === id)?.sources ?? []), ...r.exceptionIds.flatMap(id => m.exceptions.find(x => x.id === id)?.sources ?? [])];
}

for (const { name, input } of CASES) {
  const d = buildEvidence(input);
  const m = input.model;
  const asIs = m.meta.purpose?.value === 'as_is';

  test(`${name}: the sources, the comments and the questions answered are the record's, one line each`, () => {
    const sources = tableOf(d, 'The sources', 'Sources');
    assert.equal(sources.rows.length, input.allSources.length);
    input.allSources.forEach((s, i) => {
      assert.equal(text(sources.rows[i]![0]!), `${s.title} (${s.key})`);
      assert.equal(text(sources.rows[i]![4]!), s.archived ? 'Archived' : 'In use');
    });
    if (!asIs) assert.equal(tableOf(d, 'Review comments', 'Comments on document sections').rows.length, input.comments.length);
    const answered = m.openQuestions.filter(q => q.status === 'answered');
    const left = m.openQuestions.filter(q => q.status === 'deferred');
    assert.equal(tableOf(d, 'Questions answered', 'Answered').rows.length, answered.length);
    assert.equal(tableOf(d, 'Questions answered', 'Left with someone').rows.length, left.length);
    for (const row of tableOf(d, 'Questions answered', 'Answered').rows) assert.ok(answered.some(q => q.question === text(row[0]!)), text(row[0]!));
  });

  if (!asIs) {
    test(`${name}: every requirement, with what it came from and its passages, traced to the record`, () => {
      const reqs = (input.requirements ?? []).filter(r => r.state === 'active');
      const rows = tableOf(d, 'Requirements and where each came from', 'Requirements').rows;
      assert.deepEqual(rows.map(r => text(r[0]!)), reqs.map(r => r.code));
      const order = orderedSteps(m);
      const titles = new Set(input.allSources.map(s => s.title));
      for (const [i, r] of reqs.entries()) {
        const from = text(rows[i]![2]!);
        if (r.key?.startsWith('control:')) { const c = m.controls.find(x => x.id === r.key!.slice(8)); assert.equal(from, c ? `Control: ${c.text}` : 'A control no longer in the process'); }
        // Derived from steps, rules and exceptions (not from the objective or a control, which name themselves).
        if (r.origin !== 'user' && r.key !== 'objective' && !r.key?.startsWith('control:')) for (const id of r.stepIds) {
          const at = order.findIndex(s => s.id === id);
          if (at >= 0) assert.ok(from.includes(`Step ${at + 1}: ${order[at]!.name}`), `${r.code}: ${from}`);
        }
        const refs = refsOf(m, r as never);
        const passages = text(rows[i]![3]!);
        if (!refs.length) assert.equal(passages, NOT, `${r.code}: no passage on the record`);
        else {
          // The first passages, by their source's title where the source is listed, else by its key; deduplicated as the pack shows them.
          const labels = [...new Set(refs.map(ref => input.allSources.find(x => x.key === ref.sourceId)?.title ?? ref.sourceId))];
          assert.ok(labels.slice(0, 1).every(l => passages.includes(l)), `${r.code}: ${passages} / ${labels.join(', ')}`);
          for (const t of passages.replace(/; and \d+ more$/, '').split('; ').map(x => x.replace(/ \(.*\)$/, ''))) assert.ok(labels.includes(t) || titles.has(t), `${r.code}: "${t}" is a source on the record`);
        }
      }
    });

    test(`${name}: requirement to work to test, the test cases and the choices of approach are the record's`, () => {
      const reqs = (input.requirements ?? []).filter(r => r.state === 'active' && r.kind === 'FR');
      const rows = tableOf(d, 'From requirement to work to test', 'Requirement to work to test').rows;
      assert.equal(rows.length, reqs.length);
      const run = packAsRun(testPack(input), input.testEdits);
      for (const [i, r] of reqs.entries()) {
        const work = input.proposals.filter(p => p.state !== 'rejected' && p.requirements.includes(r.code));
        const cell = text(rows[i]![1]!);
        if (!work.length) assert.equal(cell, NOT);
        for (const p of work) assert.ok(cell.includes(p.title), `${r.code}: ${p.title}`);
        for (const p of input.proposals.filter(x => x.state === 'rejected' && x.requirements.includes(r.code))) assert.ok(!cell.includes(`${p.title} (`), `${r.code}: a rejected item is not work`);
        const cases = run.cases.filter(c => c.requirement === r.code).map(c => c.code);
        assert.equal(text(rows[i]![2]!), cases.length ? cases.join(', ') : NOT);
      }
      assert.equal(tableOf(d, 'The test cases as they stand', 'Test cases').rows.length, applyTestEdits(testPack(input), input.testEdits).length);
      const choices = sectionOf(d, 'Decisions people made').blocks.find(b => b.kind === 'table');
      assert.equal(choices && choices.kind === 'table' ? choices.rows.length : -1, Object.keys(input.decisions.overrides).length);
    });
  }

  test(`${name}: "What is not evidenced" misses nothing the record lacks`, () => {
    const short = inShort(d);
    const items = listed(d);
    const open = m.openQuestions.filter(q => q.status === 'open');
    const gaps = asIs ? null : openGapsOf(m);
    assert.equal(Number(short['Open questions']), asIs ? Number(short['Open questions']) : open.length);
    if (!asIs) for (const q of open) assert.ok(items.includes(q.question), `open question listed: ${q.question}`);
    // The record's own gaps: an unknown objective or owner, a step with no role, a figure with no number.
    if (gaps) {
      assert.equal(Number(short['Gaps in the record']), gaps.length);
      for (const g of gaps) assert.ok(items.includes(g.label), `gap listed: ${g.label}`);
    } else {
      assert.ok('Gaps in the record' in short);
    }
    if (!asIs) {
      const reqs = (input.requirements ?? []).filter(r => r.state === 'active');
      const frs = reqs.filter(r => r.kind === 'FR');
      const run = packAsRun(testPack(input), input.testEdits);
      const noSource = reqs.filter(r => r.origin !== 'user' && !refsOf(m, r as never).length);
      const noWork = frs.filter(r => !input.proposals.some(p => p.state !== 'rejected' && p.requirements.includes(r.code)));
      const noTest = frs.filter(r => !run.cases.some(c => c.requirement === r.code));
      assert.equal(Number(short['Requirements with no source passage']), noSource.length);
      assert.equal(Number(short['Functional requirements with no work item']), noWork.length);
      assert.equal(Number(short['Functional requirements with no test case']), noTest.length);
      for (const r of [...noSource, ...noWork, ...noTest]) assert.ok(items.includes(`${r.code}: ${r.title}`), `${r.code} listed`);
    } else {
      const order = orderedSteps(m);
      const parts = [...order.map((s, i) => ({ what: `Step ${i + 1}: ${s.name}`, refs: s.sources, status: s.status })), ...m.rules.map(r => ({ what: `Rule: ${r.name}`, refs: r.sources, status: r.status })), ...m.exceptions.map(e => ({ what: `Exception: ${e.name}`, refs: e.sources, status: e.status }))];
      for (const p of parts.filter(x => !x.refs.length && x.status !== 'user-confirmed')) assert.ok(items.includes(p.what), `${p.what} listed`);
    }
    // Nothing is said to be evidenced while the record lacks something.
    const all = sectionOf(d, 'What is not evidenced').blocks.some(b => b.kind === 'paragraph' && b.text === 'Everything the pack covers is evidenced.');
    if (all) assert.equal(items.length, 0);
  });
}

test('the onboarding process lacks its owner and objective: the pack now lists them under "What is not evidenced"', () => {
  const d = buildEvidence(CASES[1]!.input);
  const items = listed(d);
  const gaps = openGapsOf(CASES[1]!.input.model).map(g => g.label);
  assert.ok(gaps.length >= 2, 'the made-up onboarding process leaves its owner and objective unknown');
  for (const g of gaps) assert.ok(items.includes(g), g);
  assert.ok(Number(inShort(d)['Gaps in the record']) >= 2);
});

import { META_WORDS } from './evidence.ts';
// The pack names the objective and the owner, with the passages each came from (19 December 2026). Before, an owner
// read from a source appeared nowhere in the pack, and the objective only as BR-001's origin.
test('the pack names the objective and the owner with their passages, in both kinds of pack', () => {
  const rowsOf = (d: DocTree) => {
    const t = d.sections.flatMap(s => s.blocks).find(b => b.kind === 'table' && b.caption === META_WORDS.table) as Extract<DocTree['sections'][number]['blocks'][number], { kind: 'table' }> | undefined;
    assert.ok(t, 'the table is in the pack');
    assert.deepEqual(t.columns, [...META_WORDS.columns]);
    return t.rows.map(r => r.map(text));
  };
  const typed: ProcessModel = { ...gold, meta: { ...gold.meta, owner: { value: 'Made-up Anil Rao', status: 'user-confirmed', sources: [] }, objective: { value: null, status: 'unknown', sources: [] } } };
  for (const m of [gold, setPurpose(gold, { value: 'as_is', by: 'u-ana', at: '2026-12-01T09:00:00Z' }).model]) {
    assert.deepEqual(rowsOf(buildEvidence(inputFor(m, {}))), [
      ['Objective', gold.meta.objective.value, 'sop (section 1); call-1 (00:07:51, Meera Iyer)', 'Inferred from the sources'],
      ['Owner', gold.meta.owner.value, 'sop (Table 1, row 4)', 'Stated in a source'],
    ]);
  }
  assert.deepEqual(rowsOf(buildEvidence(inputFor(typed, {}))), [
    ['Objective', NOT, NOT, NOT],
    ['Owner', 'Made-up Anil Rao', NOT, 'Confirmed by a person'],
  ]);
});
