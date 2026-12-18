// The reading looks for the process owner (walk of the twenty-third release, 18 December 2026, finding 1): until then
// no part of the reading asked for one, so a typed owner was never compared with the sources. The AI is stood in task
// by task (standInRun.ts); the quotes are checked word for word as on the server. Made-up names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IngestSegment } from '../ingest/segment.ts';
import { readOnAnswers } from './standInRun.ts';
import { sourceFacts } from './tasks.ts';
import { validateModel } from '../processModel/validate.ts';
import { proposeChanges, applyChanges } from './rebase.ts';
import type { ProcessModel } from '../processModel/types.ts';

const seg = (id: string, sourceId: string, text: string, locator: Record<string, string>): IngestSegment => ({ id, sourceId, kind: 'paragraph', text, locator });
const SOURCES = [
  { sourceId: 'sop', title: 'Invoice SOP (made up)', kind: 'document', segments: [seg('sop:1', 'sop', 'Process owner: Meera Iyer, Manager - Accounts Payable.', { heading: 'Document control' }), seg('sop:2', 'sop', 'The AP Clerk logs each invoice.', { section: '6.1' })] },
  { sourceId: 'call-1', title: 'Kick-off call (made up)', kind: 'transcript', segments: [seg('call-1:1', 'call-1', 'Meera Iyer owns this process end to end.', { timestamp: '00:01:00' })] },
];
const owner = (sourceId: string, name: string, segmentId: string, excerpt: string) => ({ [sourceId]: { owners: [{ name, segmentId, excerpt }] } });

test('the source reading asks for the owner, each with its quote checked word for word', () => {
  assert.ok(sourceFacts.verifyArrays.includes('owners'));
  assert.match(sourceFacts.instructions, /^owners: who the source names as owning this process as a whole/m);
  assert.deepEqual(Object.keys((sourceFacts.schema as any).properties.owners.items.properties), ['name', 'segmentId', 'excerpt']);
});

test('one owner in both sources: the owner, stated, with both sources; the fullest form of the name', async () => {
  const { model } = await readOnAnswers('Invoices', SOURCES, { source_facts: {
    ...owner('sop', 'Meera Iyer, Manager - Accounts Payable', 'sop:1', 'Process owner: Meera Iyer, Manager - Accounts Payable.'),
    ...owner('call-1', 'Meera Iyer', 'call-1:1', 'Meera Iyer owns this process end to end.'),
  } });
  assert.equal(model.meta.owner.value, 'Meera Iyer, Manager - Accounts Payable');
  assert.equal(model.meta.owner.status, 'stated');
  assert.deepEqual(model.meta.owner.sources.map(s => s.sourceId), ['sop', 'call-1']);
  assert.equal(model.conflicts.length, 0);
});

test('two sources, two owners: no owner, and a conflict on the owner naming each with its source', async () => {
  const { model } = await readOnAnswers('Invoices', SOURCES, { source_facts: {
    ...owner('sop', 'Meera Iyer', 'sop:1', 'Process owner: Meera Iyer'),
    ...owner('call-1', 'Made-up Ravi Kumar', 'call-1:1', 'owns this process end to end'),
  } });
  assert.equal(model.meta.owner.value, null);
  const k = model.conflicts.find(c => c.target.kind === 'meta' && c.target.field === 'owner')!;
  assert.ok(k, 'a conflict on the owner');
  assert.deepEqual(k.values.map(v => [v.value, v.sources.map(s => s.sourceId)]), [['Meera Iyer', ['sop']], ['Made-up Ravi Kumar', ['call-1']]]);
  assert.equal(k.resolution, null);
  assert.ok(validateModel(model).valid);
});

test('a quote not in the source is dropped, and with it the owner', async () => {
  const { model, report } = await readOnAnswers('Invoices', SOURCES, { source_facts: owner('sop', 'Anil Rao', 'sop:1', 'Process owner: Anil Rao') });
  assert.equal(model.meta.owner.value, null);
  assert.equal(report.droppedQuotes.length, 1);
});

test('the walk\'s case: an owner typed, the sources name another; the later reading asks which is right', async () => {
  const { model: read } = await readOnAnswers('Invoices', SOURCES, { source_facts: {
    ...owner('sop', 'Meera Iyer', 'sop:1', 'Process owner: Meera Iyer'),
    ...owner('call-1', 'Meera Iyer', 'call-1:1', 'Meera Iyer owns this process'),
  } });
  const typed: ProcessModel = { ...read, meta: { ...read.meta, owner: { value: 'Made-up Anil Rao', status: 'user-confirmed', sources: [] } } };
  const set = proposeChanges(typed, read);
  const c = set.changes.find(x => x.id === 'conflict:meta:owner')!;
  assert.equal(c.detail, 'You confirmed "Made-up Anil Rao"; the sources say "Meera Iyer".');
  const next = applyChanges(typed, read, new Set([c.id]));
  assert.equal(next.meta.owner.value, 'Made-up Anil Rao', 'a typed owner is never overwritten');
  assert.ok(next.openQuestions.some(q => q.question === 'Process owner: you confirmed "Made-up Anil Rao"; the sources say "Meera Iyer". Which is right?'));
});
