// A large process (overnight plan, round 2, item 7): 150 steps, 400 answered questions and 40 sources. Every document,
// the evidence pack, the maps and the BPMN round trip are built well within a second each, so the screens' time is
// their own; the browser test (tests/e2e/large-process.spec.ts) times the screens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LARGE, largeModel, largeSources } from './largeModel.ts';
import { errorsOf, validateModel } from '../processModel/validate.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { deriveRequirements } from '../requirements/derive.ts';
import { reconcile } from '../requirements/register.ts';
import { buildPdd } from './pdd.ts';
import { buildBrd } from './brd.ts';
import { buildFrd } from './frd.ts';
import { buildSdd } from './sdd.ts';
import { testPack } from './tests.ts';
import { toMarkdown } from './markdown.ts';
import { buildEvidence, type EvidenceInput } from './evidence.ts';
import { deriveProposals } from '../workitems/derive.ts';
import type { Proposal } from '../workitems/register.ts';
import { flowPicture, modelToBpmnVertical } from '../flowchart/svg.ts';
import { modelToBpmn, parseBpmn } from '../flowchart/bpmn.ts';

const m = largeModel();
/** Each piece within this many milliseconds on the CI runner; on a laptop each takes a few tens. */
const LIMIT_MS = 1_000;
const timed = <T,>(f: () => T): { r: T; ms: number } => { const t0 = performance.now(); const r = f(); return { r, ms: performance.now() - t0 }; };

test('the large process is valid and as large as it says', () => {
  assert.deepEqual(errorsOf(validateModel(m)), []);
  assert.equal(m.steps.length, LARGE.steps);
  assert.equal(m.openQuestions.filter(q => q.status === 'answered').length, LARGE.questions);
  assert.equal(largeSources().length, LARGE.sources);
});

test('every document, the evidence pack, the maps and the BPMN round trip are each built within a second', () => {
  const assessment = timed(() => assessProcess(m));
  const requirements = reconcile(deriveRequirements(m, assessment.r), []).requirements;
  const input = { model: m, assessment: assessment.r, decisions: emptyDecisions(), sources: largeSources(), requirements, revision: { label: 'Revision 1', state: 'working' as const, date: '10 December 2026' } };
  const proposals = deriveProposals(input, []).proposals.map((p, i) => ({ ...p, state: 'proposed', rejectedReason: null, edited: false, order: i, workItemId: null }) as unknown as Proposal);
  const evidence: EvidenceInput = {
    ...input, revisions: [{ revNo: 1, state: 'working', createdAt: '2026-12-10T00:00:00Z', approvedAt: null, approvedBy: null }], revNo: 1,
    allSources: largeSources().map(s => ({ ...s, kind: 'Text', createdAt: '2026-12-10T00:00:00Z', passages: 2, archived: false })),
    proposals, boardStatus: {}, testEdits: [], comments: [], names: {},
  };
  const pdd = timed(() => buildPdd(input));
  const xml = timed(() => modelToBpmnVertical(m));
  const pieces: [string, number][] = [
    ['assessment', assessment.ms], ['PDD', pdd.ms], ['BRD', timed(() => buildBrd(input)).ms], ['FRD', timed(() => buildFrd(input)).ms],
    ['SDD', timed(() => buildSdd(input)).ms], ['test pack', timed(() => testPack(input)).ms], ['Markdown', timed(() => toMarkdown(pdd.r)).ms],
    ['evidence pack', timed(() => buildEvidence(evidence)).ms], ['map', timed(() => flowPicture(m)).ms], ['simple map', timed(() => flowPicture(m, { shape: 'simple' })).ms],
    ['BPMN for the editor', xml.ms], ['BPMN download', timed(() => modelToBpmn(m)).ms], ['BPMN read back', timed(() => parseBpmn(xml.r)).ms],
  ];
  for (const [name, ms] of pieces) assert.ok(ms < LIMIT_MS, `${name}: ${Math.round(ms)} ms`);
  // The PDD lists every step and every source.
  const text = JSON.stringify(pdd.r);
  assert.ok(text.includes(`Step ${LARGE.steps} of the made-up work`));
  assert.ok(text.includes(`Made-up source ${LARGE.sources}`));
});
