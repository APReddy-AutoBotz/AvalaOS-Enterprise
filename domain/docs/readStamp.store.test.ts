// Two people saving at once (overnight plan of 10 December 2026, block 1): the in-browser store refuses a person's
// save whose row moved on since it was read, as the live store does with the database's own stamps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { StoreError } from '../../journey/store/types.ts';
import { troubleKind } from '../site/trouble.ts';
import { CHANGED_MEANWHILE, movedKeys, movedOn } from './readStamp.ts';
import { emptyDecisions } from '../assess/decisions.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
async function open() {
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  const p = (await store.listProcesses(ws.id))[0]!;
  return { store, p };
}
const refused = async (f: () => Promise<unknown>) => {
  await assert.rejects(f, (e: unknown) => e instanceof StoreError && e.status === 409 && e.code === CHANGED_MEANWHILE && troubleKind(e) === 'changed');
};

test('the rule: undefined checks nothing; a stamp that differs, appears or goes has moved on', () => {
  assert.equal(movedOn(undefined, 'a'), false);
  assert.equal(movedOn(null, null), false);
  assert.equal(movedOn('a', 'a'), false);
  assert.equal(movedOn('a', 'b'), true);
  assert.equal(movedOn(null, 'a'), true, 'created by someone else meanwhile');
  assert.equal(movedOn('a', null), true, 'removed meanwhile');
  assert.deepEqual(movedKeys({ x: 'a', y: null, z: 'c' }, k => ({ x: 'a', y: 'b', z: 'c' } as Record<string, string>)[k] ?? null), ['y']);
  assert.deepEqual(movedKeys(undefined, () => 'a'), []);
});

test('Documents: a section saved by someone else since it was read is refused; saving over their stamp works; take update likewise', async () => {
  const { store, p } = await open();
  const edit = { docType: 'pdd' as const, sectionKey: 's-2-1', html: '<p>Mine</p>', baseHash: 'h' };
  const before = (await store.listDocumentEdits(p.id)).find(e => e.docType === 'pdd' && e.sectionKey === 's-2-1')?.updatedAt ?? null;
  // The other person saves first, from the same reading.
  const theirs = await store.saveDocumentEdit(p.id, { ...edit, html: '<p>Theirs</p>' }, before);
  assert.equal(typeof theirs, 'string');
  await refused(() => store.saveDocumentEdit(p.id, edit, before));
  assert.equal((await store.listDocumentEdits(p.id)).find(e => e.sectionKey === 's-2-1')!.html, '<p>Theirs</p>', 'theirs is kept');
  // Mine over theirs, naming their stamp.
  const mine = await store.saveDocumentEdit(p.id, edit, theirs as string);
  assert.equal((await store.listDocumentEdits(p.id)).find(e => e.sectionKey === 's-2-1')!.html, '<p>Mine</p>');
  await refused(() => store.removeDocumentEdit(p.id, 'pdd', 's-2-1', theirs as string));
  await store.removeDocumentEdit(p.id, 'pdd', 's-2-1', mine as string);
  // Without a stamp (not a person's save) nothing is checked, as before.
  await store.saveDocumentEdit(p.id, edit);
});

test('Flows: the map\'s shape saved from a reading that another save has passed is refused', async () => {
  const { store, p } = await open();
  const read = await store.getAssessmentRead!(p.id);
  const revisionId = (await store.listRevisions(p.id))[0]!.id;
  const input = (shape: 'simple' | 'swimlanes', r: typeof read.stamp) => ({ revisionId, modelHash: 'h', rulesVersion: 'v', result: {}, decisions: { ...emptyDecisions(), map: { shape, suggested: 'swimlanes' as const, by: 'Asha', at: '2026-12-10T10:00:00Z' } }, read: r });
  const theirs = await store.saveAssessment(p.id, input('simple', read.stamp));
  await refused(() => store.saveAssessment(p.id, input('swimlanes', read.stamp)));
  assert.equal((await store.getAssessmentDecisions(p.id)).map?.shape, 'simple');
  await store.saveAssessment(p.id, input('swimlanes', theirs as { revisionId: string; at: string }));
  assert.equal((await store.getAssessmentDecisions(p.id)).map?.shape, 'swimlanes');
});

test('Work items: a save naming a work item someone else changed since is refused whole', async () => {
  const { store, p } = await open();
  const list = await store.listProposals(p.id);
  const [a, b] = list;
  assert.ok(a && b, 'the sample has work items');
  const read = { [a.key]: a.updatedAt ?? null, [b.key]: b.updatedAt ?? null };
  const theirs = await store.saveProposals(p.id, [{ ...a, title: 'Their title' }], { [a.key]: read[a.key]! });
  await refused(() => store.saveProposals(p.id, [{ ...a, title: 'My title' }, { ...b, title: 'My other title' }], read));
  const after = await store.listProposals(p.id);
  assert.equal(after.find(x => x.key === a.key)!.title, 'Their title');
  assert.equal(after.find(x => x.key === b.key)!.title, b.title, 'nothing of the refused save is written');
  await store.saveProposals(p.id, [{ ...a, title: 'My title' }], { [a.key]: (theirs as Record<string, string>)[a.key]! });
  assert.equal((await store.listProposals(p.id)).find(x => x.key === a.key)!.title, 'My title');
});
