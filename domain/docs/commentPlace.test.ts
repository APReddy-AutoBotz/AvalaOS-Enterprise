// A review comment stays with what it was written on when a step is taken out or renamed. Fails on next at 335a929:
// on the demo's sample, a comment on "FR-003 Check mandatory fields" showed under "FR-005 Return invoice to vendor"
// once the step "Log invoice" was taken out, and a comment on an automation unit under another unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { loadRecord } from '../../journey/process/keepVersion.ts';
import { keepInputFrom } from './approving.ts';
import { buildKeptDocuments } from './keep.ts';
import { reviewOf, type SectionComment } from './review.ts';
import { stillOnSection } from './commentPlace.ts';
import { removeStep } from '../processModel/patch.ts';
import type { ProcessModel } from '../processModel/types.ts';
import type { DocTree } from './tree.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));

async function documentsOf(change: (m: ProcessModel) => ProcessModel = m => m) {
  const store = createMemoryStore({ demo: structuredClone(demo) });
  const ws = (await store.listWorkspaces())[0]!;
  const p = (await store.listProcesses(ws.id))[0]!;
  const model = (await store.getModel((await store.listRevisions(p.id)).find(r => r.state === 'approved')!.id))!;
  return buildKeptDocuments(keepInputFrom(await loadRecord(store, p.id, ws.id, change(model)), { label: '', state: 'working', date: '' })).documents;
}
const comment = (doc: DocTree, title: string, body: string): SectionComment => {
  const s = doc.sections.find(x => x.title === title)!;
  assert.ok(s, `the section "${title}"`);
  return { id: body, docType: doc.type, sectionKey: s.id, sectionTitle: s.title, authorId: 'made-up-person', body, createdAt: '2026-12-15T20:00:00Z', editedAt: null, resolvedAt: null, resolvedBy: null };
};
/** The title of the section each comment shows under, or "gone". */
const placed = (doc: DocTree, comments: SectionComment[]) => {
  const v = reviewOf(doc, comments);
  const out: Record<string, string> = {};
  for (const [key, list] of v.bySection) for (const c of list) out[c.body] = doc.sections.find(s => s.id === key)!.title;
  for (const c of v.orphaned) out[c.body] = 'gone';
  return out;
};
const withoutStep = (name: string) => (m: ProcessModel) => removeStep(m, { stepId: m.steps.find(s => s.name === name)!.id }).model;

test('a step taken out: each comment stays with its requirement, its unit or its section, or is listed as gone', async () => {
  const before = await documentsOf();
  const comments = [
    comment(before.frd!, 'FR-003 Check mandatory fields', 'Made-up: on FR-003'),
    comment(before.frd!, 'FR-001 Log invoice', 'Made-up: on FR-001, whose step goes'),
    comment(before.sdd!, 'AU-02 Rule-based RPA', 'Made-up: on the second unit'),
    comment(before.pdd!, 'Detailed As-Is steps', 'Made-up: on the steps'),
  ];
  assert.deepEqual(placed(before.frd!, comments.filter(c => c.docType === 'frd')), { 'Made-up: on FR-003': 'FR-003 Check mandatory fields', 'Made-up: on FR-001, whose step goes': 'FR-001 Log invoice' });

  const after = await documentsOf(withoutStep('Log invoice'));
  // The list closed up: the key FR-003 was written on now holds FR-005.
  assert.equal(after.frd!.sections.find(s => s.id === comments[0]!.sectionKey)!.title, 'FR-005 Return invoice to vendor');
  assert.deepEqual(placed(after.frd!, comments.filter(c => c.docType === 'frd')), { 'Made-up: on FR-003': 'FR-003 Check mandatory fields', 'Made-up: on FR-001, whose step goes': 'gone' });
  assert.deepEqual(placed(after.sdd!, comments.filter(c => c.docType === 'sdd')), { 'Made-up: on the second unit': 'gone' });
  assert.deepEqual(placed(after.pdd!, comments.filter(c => c.docType === 'pdd')), { 'Made-up: on the steps': 'Detailed As-Is steps' });
});

test('a step renamed: the comment stays on its requirement under the new words', async () => {
  const before = await documentsOf();
  const c = comment(before.frd!, 'FR-003 Check mandatory fields', 'Made-up: on FR-003');
  const after = await documentsOf(m => { const n = structuredClone(m); n.steps.find(s => s.name === 'Check mandatory fields')!.name = 'Made-up: check the fields'; return n; });
  const title = placed(after.frd!, [c])['Made-up: on FR-003']!;
  assert.match(title, /^FR-003 /);
});

test('the rule, title by title', () => {
  assert.equal(stillOnSection('FR-003 Check mandatory fields', 'FR-003 Made-up: check the fields'), true);
  assert.equal(stillOnSection('FR-003 Check mandatory fields', 'FR-005 Return invoice to vendor'), false);
  assert.equal(stillOnSection('FR-003 Check mandatory fields', 'Requirements whose source was removed'), false);
  assert.equal(stillOnSection('AU-02 Rule-based RPA', 'AU-02 Rule-based RPA in SAP S/4HANA'), false);
  assert.equal(stillOnSection('A person checks or decides', 'Exception path'), false);
  // Any other section goes by its key: a company's layout may rename it.
  assert.equal(stillOnSection('Detailed As-Is steps', 'Steps in detail (our name)'), true);
});
