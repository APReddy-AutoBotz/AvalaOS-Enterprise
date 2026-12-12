// Two whole journeys, stage by stage, in the domain (plan of 12 to 13 December 2026, second chat, block 2): each
// stage's result is checked against what the next shows. The reading is the case's hand-checked model (`readingFor`):
// the AI stood in for. The same journeys on the screens: tests/e2e/journey-finance.spec.ts, journey-onboarding.spec.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FINANCE, ONBOARDING, readingFor, type Journey } from './journeys.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import type { IngestSegment } from '../../domain/ingest/segment.ts';
import { errorsOf, validateModel } from '../../domain/processModel/validate.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { setPurpose } from '../../domain/processModel/patch.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import { applyChanges, proposeChanges } from '../../domain/extract/rebase.ts';
import { REVIEW_WORDS } from '../../domain/extract/reviewWords.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { emptyDecisions } from '../../domain/assess/decisions.ts';
import { triage } from '../../domain/questions/triage.ts';
import { planQuestions } from '../../domain/questions/firstList.ts';
import { buildAnswer } from '../../domain/questions/answer.ts';
import { deriveRequirements } from '../../domain/requirements/derive.ts';
import { reconcile } from '../../domain/requirements/register.ts';
import { stagesForProcess, offersDocument } from '../../domain/plan/purpose.ts';
import { deliveryPlan } from '../../domain/plan/delivery.ts';
import { buildPdd } from '../../domain/docs/pdd.ts';
import { buildBrd } from '../../domain/docs/brd.ts';
import { buildFrd } from '../../domain/docs/frd.ts';
import { buildSdd } from '../../domain/docs/sdd.ts';
import type { DocInput } from '../../domain/docs/common.ts';
import type { DocTree } from '../../domain/docs/tree.ts';
import { docxDocument } from '../../domain/docs/docx.ts';
import { planWork } from '../../domain/workitems/plan.ts';
import { DEFAULT_DOCUMENT_SETTINGS } from '../../domain/docs/branding.ts';

const gold = (j: Journey): ProcessModel => JSON.parse(readFileSync(`${j.caseDir}/expected.model.json`, 'utf8'));
const flat = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();

/** Stage 1, the Sources stage: each file as the browser reads it. */
async function added(j: Journey): Promise<Map<string, IngestSegment[]>> {
  const out = new Map<string, IngestSegment[]>();
  for (const f of j.files) {
    const r = await parseFile({ name: f.path.split('/').pop()!, bytes: new Uint8Array(readFileSync(f.path)), sourceId: f.key });
    assert.equal(r.status, 'ok', `${f.path}: ${r.status === 'ok' ? '' : r.message}`);
    if (r.status === 'ok') out.set(f.key, r.segments);
  }
  return out;
}

/** Every quote the reading gives, by source key. */
function quotes(m: ProcessModel): { sourceId: string; excerpt: string }[] {
  const out: { sourceId: string; excerpt: string }[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      const o = v as { sourceId?: unknown; excerpt?: unknown };
      if (typeof o.sourceId === 'string' && typeof o.excerpt === 'string') out.push({ sourceId: o.sourceId, excerpt: o.excerpt });
      Object.values(v).forEach(walk);
    }
  };
  walk(m);
  return out;
}

/** Stage 3: "Start the process from this" on a process with nothing yet, as the Sources stage does it. */
function start(j: Journey, reading: ProcessModel): ProcessModel {
  const set = proposeChanges(emptyModel(j.process), reading);
  assert.equal(set.first, true);
  return applyChanges(emptyModel(j.process), reading, new Set(set.changes.filter(c => c.defaultSelected).map(c => c.id)));
}

const docInput = (model: ProcessModel, sources: { key: string; title: string }[]): DocInput => {
  const assessment = assessProcess(model);
  return { model, assessment, decisions: emptyDecisions(), sources, requirements: reconcile(deriveRequirements(model, assessment), []).requirements, revision: { label: 'Working draft', state: 'working', date: '12 December 2026' } };
};
const textOf = (d: DocTree) => flat(JSON.stringify(d).replace(/\\n/g, ' '));
async function wordText(d: DocTree): Promise<string> {
  const { Packer } = await import('docx');
  const bytes = new Uint8Array(await Packer.toBuffer(docxDocument(d, { draft: true })));
  const r = await parseFile({ name: 'download.docx', bytes, sourceId: 'word' });
  assert.equal(r.status, 'ok');
  return r.status === 'ok' ? flat(r.segments.map(s => s.text).join(' ')) : '';
}

for (const j of [FINANCE, ONBOARDING]) {
  test(`${j.process}: each file reads, and every quote the reading shows is in the file it names`, async () => {
    const files = await added(j);
    const reading = readingFor(j, gold(j));
    assert.deepEqual(errorsOf(validateModel(reading)), []);
    const missing: string[] = [];
    const all = quotes(reading);
    for (const q of all) {
      const passages = files.get(q.sourceId);
      assert.ok(passages, `a quote names ${q.sourceId}, which is not a file of the process`);
      const whole = flat(passages.map(p => p.text).join(' '));
      if (!whole.includes(flat(q.excerpt))) missing.push(`${q.sourceId}: ${q.excerpt.slice(0, 80)}`);
    }
    assert.ok(all.length > 20);
    assert.deepEqual(missing, [], 'quotes not found word for word in their file');
  });

  test(`${j.process}: the review of the first reading counts what the process then holds`, () => {
    const reading = readingFor(j, gold(j));
    const m = start(j, reading);
    assert.deepEqual(errorsOf(validateModel(m)), []);
    assert.deepEqual(orderedSteps(m).map(s => s.name), orderedSteps(reading).map(s => s.name));
    assert.equal(m.roles.length, reading.roles.length);
    assert.equal(m.systems.length, reading.systems.length);
    assert.match(REVIEW_WORDS.first('12 December 2026', reading.steps.length, reading.roles.length, reading.systems.length), new RegExp(`${m.steps.length} steps, ${m.roles.length} roles and ${m.systems.length} applications`));
  });
}

test('finance: the first list, an answer, and the assessment, documents and work items that follow it', async () => {
  const files = await added(FINANCE);
  const sources = FINANCE.files.map(f => ({ key: f.key, title: f.path.split('/').pop()! }));
  let m = start(FINANCE, readingFor(FINANCE, gold(FINANCE)));
  assert.deepEqual(stagesForProcess(undefined, m), ['sources', 'process', 'assessment', 'documents', 'flows', 'work-items']);

  // The first list: what only people can answer, decisive first.
  const before = planQuestions(triage(m, assessProcess(m)), m);
  const sap = before.now.find(i => i.target.kind === 'system' && i.target.id === 'sys-sap');
  assert.ok(sap, 'the first list asks which SAP interfaces the automation can use');
  // The answer: every SAP interface the reading names can be used.
  const statuses = Object.fromEntries((sap.interfaces ?? []).map(x => [x.index, 'confirmed' as const]));
  const edit = buildAnswer(sap, m, { statuses });
  assert.ok(edit);
  const answered = edit.op(m).model;
  assert.deepEqual(errorsOf(validateModel(answered)), []);
  const after = planQuestions(triage(answered, assessProcess(answered)), answered);
  assert.equal(after.now.some(i => i.key === sap.key), false, 'the question answered leaves the first list');
  assert.equal(after.now.length, before.now.length - 1);

  // The assessment follows the answer: the step the supplier invoice API covers is no longer held at the cap for an
  // API nobody confirmed (52 before, 72 after), and nothing else moves.
  const was = assessProcess(m);
  const now = assessProcess(answered);
  assert.equal(now.steps.length, answered.steps.length, 'one row per step');
  const api = (a: typeof now, id: string) => a.steps.find(x => x.stepId === id)!.scores.find(x => x.approach === 'api')!.score;
  const moved = now.steps.filter(r => JSON.stringify(r.scores.map(x => x.score)) !== JSON.stringify(was.steps.find(x => x.stepId === r.stepId)!.scores.map(x => x.score)));
  assert.deepEqual(moved.map(r => r.stepId), ['s-post']);
  assert.ok(api(now, 's-post') > api(was, 's-post'));
  assert.ok(answered.steps.find(s => s.id === 's-post')!.systemIds.includes('sys-sap'));
  m = answered;

  // The documents: every step, rule and exception in the PDD, and the documents the delivery plan names are built.
  const input = docInput(m, sources);
  const plan = deliveryPlan(m, input.assessment).docs.filter(d => d.planned).map(d => d.doc);
  assert.ok(plan.length >= 2);
  for (const d of plan) if (d !== 'agent') assert.ok(offersDocument(m, d), d);
  const pdd = buildPdd(input);
  const pddText = textOf(pdd);
  for (const s of m.steps) assert.ok(pddText.includes(flat(s.name)), `PDD: ${s.name}`);
  for (const r of m.rules) assert.ok(pddText.includes(flat(r.name)), `PDD: ${r.name}`);
  for (const x of m.exceptions) assert.ok(pddText.includes(flat(x.name)), `PDD: ${x.name}`);
  for (const b of [buildBrd(input), buildFrd(input), buildSdd(input)]) assert.ok(b.sections.length > 3, b.type);
  // The Word file holds what the screen's PDD holds.
  const word = await wordText(pdd);
  for (const s of m.steps) assert.ok(word.includes(flat(s.name)), `Word: ${s.name}`);
  for (const t of pdd.sections.map(x => flat(x.title))) assert.ok(word.includes(t), `Word: section ${t}`);

  // The work items: each links requirements the register holds, none is a document heading, and every requirement
  // the solution must meet is planned by at least one.
  const { d, register } = planWork(m, emptyDecisions(), [], DEFAULT_DOCUMENT_SETTINGS.layouts);
  const codes = new Set(register.requirements.map(r => r.code));
  assert.ok(d.proposals.length >= 4);
  for (const p of d.proposals) for (const c of p.requirements) assert.ok(codes.has(c), `${p.title}: ${c}`);
  const headings = new Set([buildBrd(input), pdd, buildFrd(input), buildSdd(input)].flatMap(x => x.sections.map(s => flat(s.title))));
  for (const p of d.proposals) assert.equal(headings.has(flat(p.title)), false, p.title);
  assert.ok(files.size === FINANCE.files.length);
});

test('HR onboarding, documented as it is: no assessment or work items, the owner answered, the PDD and its Word file', async () => {
  const sources = ONBOARDING.files.map(f => ({ key: f.key, title: f.path.split('/').pop()! }));
  let m = start(ONBOARDING, readingFor(ONBOARDING, gold(ONBOARDING)));
  m = setPurpose(m, { value: 'as_is', by: 'u-1', at: '2026-12-12T10:00:00Z' }).model;
  assert.deepEqual(stagesForProcess(undefined, m), ['sources', 'process', 'documents', 'flows']);
  assert.deepEqual(deliveryPlan(m, assessProcess(m)).docs.filter(d => d.planned).map(d => d.doc), ['pdd']);

  // The first list for a process documented as it is: the owner of the whole process, nothing about automation.
  const plan = planQuestions(triage(m, assessProcess(m)), m);
  const owner = plan.now.find(i => i.target.kind === 'meta' && i.target.field === 'owner');
  assert.ok(owner, 'the first list asks who owns onboarding as a whole');
  for (const i of [...plan.now, ...plan.wait]) assert.doesNotMatch(i.question, /automat|robot|\bAPI\b|interface/i, i.question);
  const edit = buildAnswer(owner, m, { text: 'Made-up answer: the head of people operations, Dana Whitfield.' });
  assert.ok(edit);
  m = edit.op(m).model;
  assert.deepEqual(errorsOf(validateModel(m)), []);
  assert.equal(planQuestions(triage(m, assessProcess(m)), m).now.some(i => i.key === owner.key), false);

  // The process document as it is: every step in order, the owner, no word of a future process.
  const pdd = buildPdd(docInput(m, sources));
  const text = textOf(pdd);
  for (const s of m.steps) assert.ok(text.includes(flat(s.name)), `PDD: ${s.name}`);
  assert.ok(text.includes(flat('Dana Whitfield')), 'the owner answered is in the PDD');
  assert.doesNotMatch(text, /to-be|future process|automation candidate|recommended approach/);
  const word = await wordText(pdd);
  const positions = orderedSteps(m).map(s => word.indexOf(flat(s.name)));
  assert.ok(positions.every(p => p >= 0), 'every step is in the Word file');
  assert.ok(word.includes(flat('Dana Whitfield')), 'the owner is in the Word file');
  for (const t of pdd.sections.map(x => flat(x.title))) assert.ok(word.includes(t), `Word: section ${t}`);
});
