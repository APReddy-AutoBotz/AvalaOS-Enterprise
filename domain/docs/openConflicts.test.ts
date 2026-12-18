// A version approved with conflicts still open (the owner's word, 17 December 2026): the window names each one, the
// evidence pack kept with the version records each one, and the approval is not refused. Made-up sample only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { approvePrepared, prepareApproval } from '../../journey/process/keepVersion.ts';
import { makeEdit } from './edits.ts';
import { toMarkdown } from './markdown.ts';
import { keepIntro } from './versions.ts';
import { CONFLICT_WORDS, openConflicts } from './openConflicts.ts';
import { resolveConflict, setPurpose } from '../processModel/patch.ts';
import type { ProcessModel } from '../processModel/types.ts';
import type { DocTree } from './tree.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));

/** The demo's sample (two conflicts open), its record changed first; `copies`: with the version it keeps. */
async function open(change: (m: ProcessModel) => ProcessModel = m => m, copies = true) {
  const d = structuredClone(demo);
  for (const r of d.revisions) r.model = change(r.model);
  const store = createMemoryStore({ demo: copies ? d : { ...d, versions: [], keptLooks: [] } });
  const ws = (await store.listWorkspaces())[0]!;
  const p = (await store.listProcesses(ws.id))[0]!;
  return { store, ws, p };
}
const settle = (n: number) => (m: ProcessModel) => {
  let out = m;
  for (const c of openConflicts(m).slice(0, n)) out = resolveConflict(out, { conflictId: c.id, chosen: c.values[0]!.value, by: 'Made-up Analyst', reason: 'Made-up: agreed on a call' }).model;
  return out;
};
const pack = (d: DocTree) => {
  const last = d.sections.find(s => s.title === 'What is not evidenced')!;
  const table = last.blocks.find(b => b.kind === 'table' && b.caption === CONFLICT_WORDS.table);
  const short = last.blocks.find(b => b.kind === 'keyValue');
  return {
    top: d.sections[0]!.blocks.filter(b => b.kind === 'callout').map(b => (b as { text: string }).text),
    rows: table?.kind === 'table' ? table.rows.map(r => r.map(c => c.text)) : [],
    count: JSON.stringify(short).match(new RegExp(`${CONFLICT_WORDS.count}[^0-9]+(\\d+)`))?.[1],
    evidenced: last.blocks.some(b => b.kind === 'paragraph' && b.text === 'Everything the pack covers is evidenced.'),
  };
};

test('approving version 2 with two conflicts open: named in the window, kept in the evidence pack, not refused', async () => {
  const { store, ws, p } = await open();
  await store.saveDocumentEdit(p.id, makeEdit('brd', 's-1', '<p>Made-up: a change.</p>', 'none'));
  const prepared = (await prepareApproval(store, p.id, ws.id))!;
  const summaries = prepared.conflicts.map(c => c.summary);
  assert.equal(summaries.length, 2);
  assert.match(summaries[0]!, /^Price tolerance: /);
  await approvePrepared(store, p.id, prepared, 'Made-up: approved with two open');
  const [v] = await store.listVersions(p.id);
  assert.equal(v!.number, 2);
  const kept = (await store.getVersion(v!.id)).kept.documents;
  const e = pack(kept.evidence!);
  assert.deepEqual(e.top, [CONFLICT_WORDS.approvedWith(2)]);
  assert.deepEqual(e.rows.map(r => r[0]), summaries);
  assert.equal(e.count, '2');
  // Each value with the passages that say it, by the source's title.
  assert.match(e.rows[0]![1]!, /^“2% or INR 5,000, whichever is lower \(policy\)”: .+; “5% upper and lower, no absolute limit \(SAP configuration\)”: .+/);
  const titles = (await store.listSources(p.id)).map(s => s.title);
  assert.ok(titles.some(t => e.rows[0]![1]!.includes(t)), 'a source by its title');
  for (const s of summaries) assert.ok(toMarkdown(kept.evidence!).includes(s), 'in the download too');
});

test('the first version too: the window has them to name, and its pack records them', async () => {
  const { store, ws, p } = await open(m => m, false);
  // As a process never approved: the sample's approved revision, kept as version 1 (the same window, the same pack).
  const prepared = (await prepareApproval(store, p.id, ws.id, 'keep'))!;
  assert.deepEqual([prepared.number, prepared.mode, prepared.conflicts.length], [1, 'keep', 2]);
  await approvePrepared(store, p.id, prepared, null);
  const e = pack((await store.getVersion((await store.listVersions(p.id))[0]!.id)).kept.documents.evidence!);
  assert.deepEqual([e.top, e.count, e.rows.length], [[CONFLICT_WORDS.approvedWith(2)], '2', 2]);
  assert.ok(!keepIntro(1, 3, '3 November 2026', 'Made-up Approver').includes('version 0'));
});

test('one settled, one open; then none: only what is open is named, and with none nothing is said of conflicts', async () => {
  for (const [settled, left] of [[1, 1], [2, 0]] as const) {
    const { store, ws, p } = await open(settle(settled));
    await store.saveDocumentEdit(p.id, makeEdit('brd', 's-1', '<p>Made-up: a change.</p>', 'none'));
    const prepared = (await prepareApproval(store, p.id, ws.id))!;
    assert.equal(prepared.conflicts.length, left);
    const e = pack(prepared.kept.documents.evidence!);
    assert.deepEqual([e.top, e.count, e.rows.length], [left ? [CONFLICT_WORDS.approvedWith(left)] : [], String(left), left]);
  }
});

test('a process documented as it is records them in its own pack', async () => {
  const { store, ws, p } = await open(m => setPurpose(m, { value: 'as_is', by: 'u-1', at: '2026-12-17T10:00:00Z' }).model);
  await store.saveDocumentEdit(p.id, makeEdit('pdd', 's-1', '<p>Made-up: a change.</p>', 'none'));
  const prepared = (await prepareApproval(store, p.id, ws.id))!;
  const e = pack(prepared.kept.documents.evidence!);
  assert.deepEqual([prepared.conflicts.length, e.top, e.count, e.rows.length, e.evidenced], [2, [CONFLICT_WORDS.approvedWith(2)], '2', 2, false]);
});

test('the words, one and several', () => {
  assert.equal(CONFLICT_WORDS.heading(1), '1 conflict still open');
  assert.equal(CONFLICT_WORDS.heading(3), '3 conflicts still open');
  assert.equal(CONFLICT_WORDS.explain(1), 'The sources disagree on this and nobody has chosen yet. You can still approve: the evidence pack kept with the version lists it as open. To settle it first, cancel and go to Conflicts on the Process stage.');
  assert.match(CONFLICT_WORDS.explain(2, true), /^The sources disagree on these .+ You can still keep this version: .+ To settle one first, /);
});
