// Two more whole journeys in the domain (second pass of 12 December 2026, second chat, block 1): a process whose
// approach is already decided, and work not done today (a tool to be built), each from its sources to its documents.
// Each stage's result is checked against what the next shows. The same journeys on the screens:
// tests/e2e/journey-decided.spec.ts and journey-tool.spec.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DECIDED, DECIDED_APPROACH, readingFor, TOOL, TOOL_BRIEF, type Journey } from './journeys.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { errorsOf, validateModel } from '../../domain/processModel/validate.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { decideApproach, setBriefFact } from '../../domain/processModel/patch.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import { applyChanges, proposeChanges } from '../../domain/extract/rebase.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { emptyDecisions } from '../../domain/assess/decisions.ts';
import { decidedSummary } from '../../domain/assess/decided.ts';
import { deriveRequirements } from '../../domain/requirements/derive.ts';
import { reconcile } from '../../domain/requirements/register.ts';
import { stagesForProcess } from '../../domain/plan/purpose.ts';
import { deliveryPlan } from '../../domain/plan/delivery.ts';
import { notDoneToday } from '../../domain/plan/intended.ts';
import { buildPdd } from '../../domain/docs/pdd.ts';
import { buildBrd } from '../../domain/docs/brd.ts';
import { buildFrd } from '../../domain/docs/frd.ts';
import type { DocInput } from '../../domain/docs/common.ts';
import type { DocTree } from '../../domain/docs/tree.ts';
import { docxDocument } from '../../domain/docs/docx.ts';

const gold = (j: Journey): ProcessModel => JSON.parse(readFileSync(`${j.caseDir}/expected.model.json`, 'utf8'));
const flat = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
const AT = '2026-12-12T10:00:00.000Z';

/** "Start the process from this" on the draft as it stood before the first reading. */
function start(before: ProcessModel, reading: ProcessModel): ProcessModel {
  const set = proposeChanges(before, reading);
  assert.equal(set.first, true);
  return applyChanges(before, reading, new Set(set.changes.filter(c => c.defaultSelected).map(c => c.id)));
}
const input = (model: ProcessModel, j: Journey): DocInput => {
  const assessment = assessProcess(model);
  return { model, assessment, decisions: emptyDecisions(), sources: j.files.map(f => ({ key: f.key, title: f.path.split('/').pop()! })), requirements: reconcile(deriveRequirements(model, assessment), []).requirements, revision: { label: 'Working draft', state: 'working', date: '12 December 2026' } };
};
const textOf = (d: DocTree) => flat(JSON.stringify(d).replace(/\\n/g, ' '));
async function wordText(d: DocTree): Promise<string> {
  const { Packer } = await import('docx');
  const r = await parseFile({ name: 'download.docx', bytes: new Uint8Array(await Packer.toBuffer(docxDocument(d, { draft: true }))), sourceId: 'word' });
  assert.equal(r.status, 'ok');
  return r.status === 'ok' ? flat(r.segments.map(s => s.text).join(' ')) : '';
}

for (const j of [DECIDED, TOOL]) {
  test(`${j.process}: each file reads, and every quote the reading shows is in the file it names`, async () => {
    const reading = readingFor(j, gold(j));
    assert.deepEqual(errorsOf(validateModel(reading)), []);
    assert.equal(reading.meta.brief, undefined, 'a reading brings no brief');
    const files = new Map<string, string>();
    for (const f of j.files) {
      const r = await parseFile({ name: f.path.split('/').pop()!, bytes: new Uint8Array(readFileSync(f.path)), sourceId: f.key });
      assert.equal(r.status, 'ok', f.path);
      if (r.status === 'ok') files.set(f.key, flat(r.segments.map(x => x.text).join(' ')));
    }
    const missing: string[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        const o = v as { sourceId?: unknown; excerpt?: unknown };
        if (typeof o.sourceId === 'string' && typeof o.excerpt === 'string') {
          const text = files.get(o.sourceId);
          assert.ok(text !== undefined, `a quote names ${o.sourceId}`);
          if (!text.includes(flat(o.excerpt))) missing.push(`${o.sourceId}: ${o.excerpt.slice(0, 80)}`);
        }
        Object.values(v).forEach(walk);
      }
    };
    walk(reading);
    assert.deepEqual(missing, []);
  });
}

test('decided as RPA: the first reading keeps the decision; no Assessment page; the documents name only RPA and people, and who decided', async () => {
  const before = decideApproach(emptyModel(DECIDED.process), { ...DECIDED_APPROACH, by: 'u-1', at: AT }).model;
  const m = start(before, readingFor(DECIDED, gold(DECIDED)));
  assert.deepEqual(errorsOf(validateModel(m)), []);
  assert.deepEqual(m.meta.decidedApproach, before.meta.decidedApproach, 'the approach and its reason stay through the first reading');
  assert.deepEqual(orderedSteps(m).map(s => s.name), orderedSteps(gold(DECIDED)).map(s => s.name));
  assert.deepEqual(stagesForProcess(undefined, m), ['sources', 'process', 'documents', 'flows', 'work-items']);

  // What the decided approach can do, step by step, is what the documents then say.
  const a = assessProcess(m);
  const summary = decidedSummary(m, a)!;
  assert.equal(summary.decided.approach, 'rpa');
  const pdd = buildPdd(input(m, DECIDED));
  const text = textOf(pdd);
  assert.match(text, /was decided for the whole process/);
  for (const other of ['api integration', 'ai-assisted', 'agentic ai', 'recommended']) assert.ok(!text.includes(other), other);
  for (const s of m.steps) assert.ok(text.includes(flat(s.name)), `PDD: ${s.name}`);
  const word = await wordText(pdd);
  for (const s of m.steps) assert.ok(word.includes(flat(s.name)), `Word: ${s.name}`);
  assert.match(word, /was decided for the whole process/);
  assert.ok(word.includes(flat(DECIDED_APPROACH.reason)), 'the reason is in the Word file');
});

test('a tool to be built: the brief said by a person; BRD, FRD and SDD planned; the intended process in the documents and the Word file', async () => {
  let m = start(emptyModel(TOOL.process), readingFor(TOOL, gold(TOOL)));
  assert.equal(m.meta.brief, undefined);
  // The brief, as a person says it in The brief: not done today, a tool to be built, which application it is.
  m = setBriefFact(m, { fact: 'doneToday', value: TOOL_BRIEF.doneToday }).model;
  m = setBriefFact(m, { fact: 'kind', value: TOOL_BRIEF.kind }).model;
  m = setBriefFact(m, { fact: 'building', value: TOOL_BRIEF.building }).model;
  assert.deepEqual(errorsOf(validateModel(m)), []);
  assert.equal(notDoneToday(m), true);
  const a = assessProcess(m);
  assert.deepEqual(deliveryPlan(m, a).docs.filter(d => d.planned).map(d => d.doc), ['brd', 'frd', 'sdd']);
  assert.equal(a.intended, true);

  const i = input(m, TOOL);
  const brd = buildBrd(i);
  assert.ok(brd.sections.some(s => s.title === 'Intended process summary'));
  const brdText = textOf(brd);
  // The BRD's summary sends the reader to the PDD's step-by-step section by its name for this process.
  assert.match(brdText, /the step-by-step detail is in the pdd section \\?"detailed intended steps\\?"/, 'the BRD names the PDD section that exists');
  assert.ok(!brdText.includes('detailed as-is steps'));
  const frd = buildFrd(i);
  assert.ok(frd.sections.length > 3);
  const pddTree = buildPdd(i);
  const pdd = textOf(pddTree);
  assert.ok(pddTree.sections.some(x => x.title === 'Detailed intended steps'), 'the section the BRD names is in the PDD');
  for (const s of m.steps) assert.ok(pdd.includes(flat(s.name)), `PDD: ${s.name}`);
  assert.match(pdd, /intended process/);
  assert.ok(pdd.includes(flat(`${TOOL_BRIEF.buildingName} is what is being built, so it is not listed as an application the process uses.`)));
  assert.ok(!pdd.includes('as-is'), 'no As-Is in the PDD of work not done today');
  const word = await wordText(brd);
  assert.ok(word.includes('intended process summary'));
  assert.ok(word.includes(flat('"Detailed intended steps"')));
  const pddWord = await wordText(pddTree);
  for (const s of m.steps) assert.ok(pddWord.includes(flat(s.name)), `PDD Word: ${s.name}`);
});
