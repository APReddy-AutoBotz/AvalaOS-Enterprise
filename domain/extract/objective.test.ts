// The reading looks for what the process is for (19 December 2026; the plan in `claude/third-chat-19-dec.md`, task 2).
// Each source's reading quotes its objectives; one short merge part says the process's objective, or none when the
// sources put it differently; assembly keeps the passages; a later reading never sets a confirmed objective against the
// sources. The AI is stood in task by task (standInRun.ts); quotes are checked word for word as on the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IngestSegment } from '../ingest/segment.ts';
import { answersRun, readOnAnswers } from './standInRun.ts';
import { extractProcessModel } from './pipeline.ts';
import { FACTS_TASKS, sourceFacts } from './tasks.ts';
import { FACTS_PARTS, startParts } from './factsParts.ts';
import { buildCandidates, factsListing } from './candidates.ts';
import { proposeChanges, applyChanges } from './rebase.ts';
import { validateModel } from '../processModel/validate.ts';
import type { ProcessModel } from '../processModel/types.ts';
import { readFileSync } from 'node:fs';

// A process already read, with its steps: a later reading is compared with it (an empty one counts as a first reading).
const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

const seg = (id: string, sourceId: string, text: string, locator: Record<string, string>): IngestSegment => ({ id, sourceId, kind: 'paragraph', text, locator });
const SOP = 'This procedure exists so that suppliers are paid accurately and on time.';
const CALL = 'The whole point is that suppliers get paid on time and correctly.';
const SOURCES = [
  { sourceId: 'sop', title: 'Invoice SOP (made up)', kind: 'document', segments: [seg('sop:1', 'sop', SOP, { section: '1' }), seg('sop:2', 'sop', 'The AP Clerk logs each invoice.', { section: '6.1' })] },
  { sourceId: 'call-1', title: 'Kick-off call (made up)', kind: 'transcript', segments: [seg('call-1:1', 'call-1', CALL, { timestamp: '00:01:00' })] },
];
const objectives = (sop: string | null, call: string | null) => ({
  ...(sop ? { sop: { objectives: [{ text: sop, segmentId: 'sop:1', excerpt: sop }] } } : {}),
  ...(call ? { 'call-1': { objectives: [{ text: call, segmentId: 'call-1:1', excerpt: call }] } } : {}),
});

test('the source reading asks for objectives with their quotes; one short merge part sees only them', async () => {
  assert.ok(sourceFacts.verifyArrays.includes('objectives'));
  assert.match(sourceFacts.instructions, /^objectives: what the source says this process is for/m);
  assert.deepEqual(FACTS_PARTS.objective, { kinds: ['objective'], children: [] });
  assert.ok(startParts('pairs').includes('objective'));
  const task = FACTS_TASKS.objective!;
  assert.equal(task.id, 'merge_facts_objective');
  assert.match(task.instructions, /Return at most one: one sentence in the sources' own words/);
  assert.match(task.instructions, /When they give different purposes, return none\./);
  const set = buildCandidates(SOURCES, [
    { sourceId: 'sop', facts: { roles: [], systems: [], interfaces: [], rules: [{ name: 'Tolerance', condition: '2%', action: 'post', segmentId: 'sop:2', excerpt: 'logs' }], exceptions: [], metrics: [], unknowns: [], objectives: [{ text: SOP, segmentId: 'sop:1', excerpt: SOP }] }, steps: { steps: [], decisions: [] } },
  ], SOURCES.flatMap(s => s.segments));
  assert.match(factsListing(set, ['objective']), /OBJECTIVES \(1\)\nG1 \[sop #1\] This procedure exists/);
  assert.doesNotMatch(factsListing(set, ['objective']), /RULES/);
  assert.doesNotMatch(factsListing(set), /OBJECTIVES/, 'the conflicts-and-questions answer is asked as before');
});

test('two sources, one purpose: the merge\'s sentence, stated, with both passages', async () => {
  const { model } = await readOnAnswers('Invoices', SOURCES, {
    source_facts: objectives(SOP, CALL),
    merge_facts_objective: { objective: [{ text: 'suppliers are paid accurately and on time', members: ['G1', 'G2'] }] },
  });
  assert.equal(model.meta.objective.value, 'suppliers are paid accurately and on time');
  assert.equal(model.meta.objective.status, 'stated', 'the sentence is in the SOP\'s own words');
  assert.deepEqual(model.meta.objective.sources.map(s => s.sourceId), ['sop', 'call-1']);
  assert.ok(validateModel(model).valid);
});

test('a sentence in no member\'s words is "inferred"; one purpose with no answer back is taken as the source says it', async () => {
  const a = await readOnAnswers('Invoices', SOURCES, { source_facts: objectives(SOP, CALL), merge_facts_objective: { objective: [{ text: 'Pay suppliers on time.', members: ['G1', 'G2'] }] } });
  assert.equal(a.model.meta.objective.status, 'inferred');
  const b = await readOnAnswers('Invoices', SOURCES, { source_facts: objectives(SOP, null) });
  assert.deepEqual([b.model.meta.objective.value, b.model.meta.objective.status], [SOP, 'stated']);
});

test('two sources, different purposes: no objective and no conflict, but a question that quotes both', async () => {
  const other = 'The aim is to cut the cost of each invoice.';
  const { model } = await readOnAnswers('Invoices', [SOURCES[0]!, { ...SOURCES[1]!, segments: [seg('call-1:1', 'call-1', other, { timestamp: '00:01:00' })] }], {
    source_facts: objectives(SOP, other),
    merge_facts_objective: { objective: [] },
  });
  assert.equal(model.meta.objective.value, null);
  assert.equal(model.conflicts.length, 0);
  const q = model.openQuestions.find(x => x.target.kind === 'meta' && x.target.field === 'objective')!;
  assert.equal(q.question, `What is this process for? The sources put it differently: “${SOP}” (Invoice SOP (made up)); “${other}” (Kick-off call (made up)).`);
  assert.ok(validateModel(model).valid);
});

test('no source states one: the objective\'s part makes no AI call; a quote not in the source is dropped', async () => {
  const asked: string[] = [];
  const run = answersRun({ source_facts: { sop: { objectives: [{ text: 'Made up', segmentId: 'sop:1', excerpt: 'words in no passage' }] } } });
  const { model, report } = await extractProcessModel(async (task, input) => { asked.push(task.id); return run(task, input); }, 'Invoices', SOURCES);
  assert.equal(model.meta.objective.value, null);
  assert.equal(report.droppedQuotes.length, 1);
  assert.ok(!asked.includes('merge_facts_objective'));
  assert.ok(asked.includes('merge_facts_conflicts_questions'));
});

test('a later reading: fills an unknown objective, never sets a confirmed one against the sources', async () => {
  const { model: read } = await readOnAnswers('Invoices', SOURCES, { source_facts: objectives(SOP, CALL), merge_facts_objective: { objective: [{ text: 'suppliers are paid accurately and on time', members: ['G1'] }] } });
  const unknown: ProcessModel = { ...gold, meta: { ...gold.meta, objective: { value: null, status: 'unknown', sources: [] } } };
  const fill = proposeChanges(unknown, read).changes.find(c => c.id === 'update:meta:objective')!;
  assert.ok(fill?.defaultSelected);
  assert.equal(applyChanges(unknown, read, new Set([fill.id])).meta.objective.value, 'suppliers are paid accurately and on time');
  const typed: ProcessModel = { ...gold, meta: { ...gold.meta, objective: { value: 'Made up: pay on time, every time.', status: 'user-confirmed', sources: [] } } };
  assert.deepEqual(proposeChanges(typed, read).changes.filter(c => c.element === 'meta' && c.currentId === 'objective'), []);
  // The owner keeps the comparison.
  const owner: ProcessModel = { ...gold, meta: { ...gold.meta, owner: { value: 'Made-up Anil Rao', status: 'user-confirmed', sources: [] } } };
  const readOwner: ProcessModel = { ...read, meta: { ...read.meta, owner: { value: 'Meera Iyer', status: 'stated', sources: read.meta.objective.sources } } };
  assert.ok(proposeChanges(owner, readOwner).changes.some(c => c.id === 'conflict:meta:owner'));
});
