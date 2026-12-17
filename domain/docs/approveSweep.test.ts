// Approving a version, swept (overnight plan of 16 December 2026, third chat, block 1). On the in-browser store, which
// keeps versions by the database's rules and in its order of checks:
// - each way an approval is refused: a person without approval rights (an editor, a viewer), nothing changed since the
//   latest version, someone editing the record or a document while the window is open, someone approving first;
// - open conflicts, which are not a refusal (a finding named below);
// - what History, each document, the evidence pack and the board show afterwards;
// - a second version after the record changed.
// Every refusal changes nothing and reads in plain words. The demo's made-up sample, as the page does it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { StoreError, type JourneyStore } from '../../journey/store/types.ts';
import { approvePrepared, prepareApproval } from '../../journey/process/keepVersion.ts';
import { approvalTarget, offersApproval } from './approving.ts';
import { makeEdit } from './edits.ts';
import { toMarkdown } from './markdown.ts';
import { troubleWords } from '../site/trouble.ts';
import { diff } from '../processModel/jsonPatch.ts';
import type { ProcessModel } from '../processModel/types.ts';
import { approvalCountsLine } from '../questions/approvalCounts.ts';
import { planWork } from '../workitems/plan.ts';
import { upstreamChanges } from '../workitems/board.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));

/** The demo's sample, with version 1 kept, as a person with the given rights in its workspace. */
async function open(rights: { role?: 'admin' | 'editor' | 'viewer'; canApprove?: boolean } = {}) {
  const seeded = structuredClone(demo);
  for (const w of seeded.workspaces) { if (rights.role) w.role = rights.role; if (rights.canApprove !== undefined) w.canApprove = rights.canApprove; }
  const store = createMemoryStore({ demo: seeded });
  const ws = (await store.listWorkspaces())[0]!;
  const p = (await store.listProcesses(ws.id))[0]!;
  return { store, ws, p };
}
/** Whether the page offers Approve, as ProcessWorkspace asks it. */
async function offered(store: JourneyStore, wsId: string, processId: string) {
  const ws = (await store.listWorkspaces()).find(w => w.id === wsId)!;
  const [st] = await store.versionStates(wsId, processId);
  return offersApproval({ canApprove: ws.canApprove, target: approvalTarget(await store.listRevisions(processId)), latest: st.latest?.number ?? null, processChanged: st.processChanged, workspaceChanges: st.workspaceChanges ?? [], approvedWithoutCopy: !st.approvedHasVersion && st.approvedRevisionId !== null });
}
/** One edit of the record, as the editors save one. */
async function editRecord(store: JourneyStore, processId: string, summary: string, change: (m: ProcessModel) => void) {
  const d = await store.startDraft(processId);
  const next = structuredClone(d.model);
  change(next);
  await store.savePatch(d.revisionId, d.seq, diff(d.model, next), 'user', summary);
}
async function refused(p: Promise<unknown>): Promise<{ status: number; code: string | null; words: string }> {
  try { await p; } catch (e) {
    if (!(e instanceof StoreError)) throw e;
    return { status: e.status, code: e.code ?? null, words: troubleWords(e) };
  }
  return assert.fail('expected a refusal');
}
const plain = (words: string) => assert.doesNotMatch(words, /[A-Z]{3,}_[A-Z]+|\bedit \d+, not \d+\b|uuid|null|undefined/, words);

test('a person without approval rights is not offered Approve, and the store refuses them in plain words', async () => {
  for (const rights of [{ role: 'editor' as const, canApprove: false }, { role: 'viewer' as const, canApprove: false }]) {
    const { store, ws, p } = await open(rights);
    // Something to approve for the editor: a document edit since version 1. The viewer has nothing; refused all the same.
    if (rights.role === 'editor') await store.saveDocumentEdit(p.id, makeEdit('brd', 's-1', '<p>Made-up: a change.</p>', 'none'));
    assert.equal(await offered(store, ws.id, p.id), false, `${rights.role}: Approve is not offered`);
    // A page opened before the rights were taken away still holds the window: the store refuses it first, before any other check.
    const prepared = (await prepareApproval(store, p.id, ws.id))!;
    const r = await refused(approvePrepared(store, p.id, prepared, 'Made-up: a reason in words'));
    assert.equal(r.status, 403, rights.role);
    plain(r.words);
    assert.deepEqual((await store.listVersions(p.id)).map(v => v.number), [1], `${rights.role}: no version made`);
  }
});

test('nothing changed since the latest version: Approve is not offered', async () => {
  const { store, ws, p } = await open();
  const [st] = await store.versionStates(ws.id, p.id);
  assert.equal(st.latest?.number, 1);
  assert.equal(st.processChanged, false);
  assert.equal(await offered(store, ws.id, p.id), false);
  // A draft started and left with no edit is still nothing to approve.
  await store.startDraft(p.id);
  assert.equal(await offered(store, ws.id, p.id), false, 'an empty draft is not a change');
});

test('someone edits the record or a document while the window is open: refused, nothing approved, plain words; then approved', async () => {
  for (const meanwhile of ['record', 'document'] as const) {
    const { store, ws, p } = await open();
    await editRecord(store, p.id, 'Made-up: a step renamed', m => { m.steps[0]!.name = 'Made-up: receive the invoice'; });
    assert.equal(await offered(store, ws.id, p.id), true);
    const prepared = (await prepareApproval(store, p.id, ws.id))!;
    assert.equal(prepared.number, 2);
    if (meanwhile === 'record') await editRecord(store, p.id, 'Made-up: another edit', m => { m.steps[1]!.name = 'Made-up: check it'; });
    else await store.saveDocumentEdit(p.id, makeEdit('pdd', 's-2-1', '<p>Made-up: a new opening.</p>', 'none'));
    const r = await refused(approvePrepared(store, p.id, prepared, 'Made-up: step names agreed with the team'));
    assert.equal(r.status, 409, meanwhile);
    plain(r.words);
    assert.deepEqual((await store.listVersions(p.id)).map(v => v.number), [1], `${meanwhile}: no version made`);
    // Read again, it is approved, with what was saved meanwhile.
    const again = (await prepareApproval(store, p.id, ws.id))!;
    await approvePrepared(store, p.id, again, 'Made-up: step names agreed with the team');
    const v2 = await store.getVersion((await store.listVersions(p.id))[0]!.id);
    const pdd = toMarkdown(v2.kept.documents.pdd!);
    assert.match(pdd, meanwhile === 'record' ? /Made-up: check it/ : /Made-up: a new opening\./);
  }
});

test('two approvers at once: the second is refused, in plain words, and version 2 is made once', async () => {
  const { store, ws, p } = await open();
  await editRecord(store, p.id, 'Made-up: a step renamed', m => { m.steps[0]!.name = 'Made-up: receive the invoice'; });
  const a = (await prepareApproval(store, p.id, ws.id))!, b = (await prepareApproval(store, p.id, ws.id))!;
  await approvePrepared(store, p.id, a, 'Made-up: the first approver agrees');
  const r = await refused(approvePrepared(store, p.id, b, 'Made-up: the second approver agrees'));
  assert.equal(r.status, 409);
  plain(r.words);
  assert.deepEqual((await store.listVersions(p.id)).map(v => v.number), [2, 1]);
});

test('a finding: open conflicts are no refusal, and neither the window nor the kept documents name them', async () => {
  const { store, ws, p } = await open();
  const rev = (await store.listRevisions(p.id)).find(r => r.state === 'approved')!;
  const model = (await store.getModel(rev.id))!;
  const open_ = model.conflicts.filter(c => !c.resolution);
  if (!open_.length) {
    await editRecord(store, p.id, 'Made-up: two sources disagree', m => {
      m.conflicts.push({ id: 'cf-made-up', target: { kind: 'step', id: m.steps[0]!.id, field: 'name' }, summary: 'Made-up: the SOP and the call name the first step differently', values: [{ value: 'Receive', sources: [] }, { value: 'Log', sources: [] }], resolution: null });
    });
  } else {
    await store.saveDocumentEdit(p.id, makeEdit('brd', 's-1', '<p>Made-up: a change.</p>', 'none'));
  }
  const prepared = (await prepareApproval(store, p.id, ws.id))!;
  const draft = (await store.getModel((await store.listRevisions(p.id)).find(r => r.state === 'working')?.id ?? rev.id))!;
  const summaries = draft.conflicts.filter(c => !c.resolution).map(c => c.summary);
  assert.ok(summaries.length > 0);
  const line = approvalCountsLine(prepared.counts) ?? '';
  for (const s of summaries) assert.ok(!line.includes(s), 'the window does not name an open conflict');
  await approvePrepared(store, p.id, prepared, 'Made-up: approved with a conflict open');
  const kept = (await store.getVersion((await store.listVersions(p.id))[0]!.id)).kept;
  for (const [doc, d] of Object.entries(kept.documents)) {
    const md = toMarkdown(d!);
    for (const s of summaries) assert.ok(!md.includes(s), `${doc} does not name the open conflict`);
  }
});

test('afterwards: History, every document and the evidence pack say version 2; the board is as it was, and marks what changed upstream', async () => {
  const { store, ws, p } = await open();
  const project = (await store.listProjects(ws.id))[0]!;
  const itemsBefore = await store.listWorkItems(project.id);
  assert.ok(itemsBefore.length > 0, 'the demo has a board');
  // A step renamed: a change of the record, saved by an editor, then version 2.
  const step = (await store.getModel((await store.listRevisions(p.id)).find(r => r.state === 'approved')!.id))!.steps.find(s => itemsBefore.some(i => i.requirements.length && i.title.includes(s.name)))
    ?? (await store.getModel((await store.listRevisions(p.id)).find(r => r.state === 'approved')!.id))!.steps[0]!;
  await editRecord(store, p.id, `Made-up: "${step.name}" renamed`, m => { m.steps.find(s => s.id === step.id)!.name = `${step.name} (made-up rename)`; });
  const prepared = (await prepareApproval(store, p.id, ws.id))!;
  assert.ok(prepared.changes.sections.length > 0, 'the window lists what changed');
  const draftModel = (await store.getModel((await store.listRevisions(p.id)).find(r => r.state === 'working')!.id))!;
  await approvePrepared(store, p.id, prepared, 'Made-up: a step renamed with the team');

  // History: the draft is the approved revision now, the earlier one superseded, the edit listed; the versions newest first.
  const revisions = await store.listRevisions(p.id);
  assert.equal(revisions.filter(r => r.state === 'approved').length, 1);
  assert.ok(revisions.some(r => r.state === 'superseded'));
  const h = await store.history(p.id);
  assert.ok(h.edits.some(e => e.summary === `Made-up: "${step.name}" renamed`));
  const versions = await store.listVersions(p.id);
  assert.deepEqual(versions.map(v => [v.number, v.reason]), [[2, 'Made-up: a step renamed with the team'], [1, null]]);
  assert.equal(versions[0]!.revisionId, revisions.find(r => r.state === 'approved')!.id);
  const [st] = await store.versionStates(ws.id, p.id);
  assert.equal(st.processChanged, false);
  assert.equal(await offered(store, ws.id, p.id), false, 'nothing left to approve');

  // Each document kept with version 2 says so, and the evidence pack lists both versions with the reason.
  const kept = (await store.getVersion(versions[0]!.id)).kept;
  for (const [doc, d] of Object.entries(kept.documents)) {
    const md = toMarkdown(d!);
    if (doc === 'evidence') continue;
    assert.match(md, /Approved version 2/, `${doc} says version 2`);
    if (doc === 'pdd') assert.match(md, new RegExp(`${step.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(made-up rename\\)`));
  }
  const ev = toMarkdown(kept.documents.evidence!);
  assert.match(ev, /Version 2[^\n]*Made-up: a step renamed with the team/);
  assert.match(ev, /Version 1/);
  // Version 1 still reads as it did.
  const v1 = toMarkdown((await store.getVersion(versions[1]!.id)).kept.documents.pdd!);
  assert.doesNotMatch(v1, /made-up rename/);

  // The board: approving changes no work item; its items are marked "changed upstream" from the register as it now reads.
  const itemsAfter = await store.listWorkItems(project.id);
  assert.deepEqual(itemsAfter, itemsBefore, 'approving touches no work item');
  const model = (await store.getModel(revisions.find(r => r.state === 'approved')!.id))!;
  const { register } = planWork(model, await store.getAssessmentDecisions(p.id), await store.listRequirements(p.id), (await store.getDocumentSettings(ws.id)).layouts);
  const marked = itemsAfter.filter(i => upstreamChanges(i, register.requirements).length > 0);
  // Marks follow the record, not the approval: the same items are marked from the draft just before approving.
  const before = planWork(draftModel, await store.getAssessmentDecisions(p.id), await store.listRequirements(p.id), (await store.getDocumentSettings(ws.id)).layouts);
  assert.deepEqual(marked.map(i => i.id), itemsAfter.filter(i => upstreamChanges(i, before.register.requirements).length > 0).map(i => i.id));
});
