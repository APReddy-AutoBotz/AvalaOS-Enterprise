// Review comments, swept (overnight plan of 16 December 2026, third chat, block 2). On the in-browser store, which
// follows the database's rules (migration review_comments_and_test_edits), with the demo's made-up sample:
// - a comment, a reply, an edit and resolving, by each role, against what the screen offers (commentRights);
// - on a step later renamed or taken out (domain/docs/commentPlace.ts);
// - two people at once: an edit and a resolve, two resolves, two comments together, one deleted meanwhile;
// - what the content download holds of them; the audit trail holds none (it lists people's roles and approvals).
// There is no reply as such: a second comment in a section's thread stands for one, listed oldest first.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { StoreError, type JourneyStore } from '../../journey/store/types.ts';
import { loadRecord } from '../../journey/process/keepVersion.ts';
import { keepInputFrom } from './approving.ts';
import { buildKeptDocuments } from './keep.ts';
import { commentRights, openCommentsText, reviewOf, validateSectionComment, ReviewError, type SectionComment } from './review.ts';
import { COMMENT_GONE } from './commentGone.ts';
import { removeStep } from '../processModel/patch.ts';
import type { ProcessModel } from '../processModel/types.ts';
import { buildExportFile, type ExportInput } from '../workspace/exportFile.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const PROCESS = demo.processes[0].id as string;
const COLLEAGUE = demo.processes[0].architectId as string;
const ROLES = ['admin', 'editor', 'viewer'] as const;
type Role = typeof ROLES[number];

/** The demo as a person with the given role, with one comment already written there by a colleague. */
async function open(role: Role = 'admin') {
  const seeded = structuredClone(demo);
  for (const w of seeded.workspaces) w.role = role;
  seeded.sectionComments = [{ id: 'made-up-colleague-comment', processId: PROCESS, docType: 'pdd', sectionKey: 's-2-4', sectionTitle: 'Detailed As-Is steps', authorId: COLLEAGUE, body: 'Made-up: a colleague asks about step 3.', createdAt: '2026-12-15T09:00:00Z', editedAt: null, resolvedAt: null, resolvedBy: null }];
  const store = createMemoryStore({ demo: seeded });
  const me = (await store.currentUser())!;
  return { store, me, rights: { id: me.id, canEdit: role !== 'viewer', isAdmin: role === 'admin' } };
}
const allowed = async (p: Promise<unknown>) => { try { await p; return true; } catch (e) { if (e instanceof StoreError && e.status === 403) return false; throw e; } };
const write = (store: JourneyStore, body: string, sectionKey = 's-2-4', sectionTitle = 'Detailed As-Is steps') =>
  store.addSectionComment(PROCESS, { docType: 'pdd', sectionKey, sectionTitle, body: validateSectionComment(body) });

test('by each role: what the store allows is what the screen offers, for one\'s own comment and a colleague\'s', async () => {
  const seen: Record<string, unknown> = {};
  for (const role of ROLES) {
    const { store, me, rights } = await open(role);
    // One's own: everyone writes, changes, resolves, reopens and deletes it.
    const mine = await write(store, '  Made-up: what about the second approver?  ');
    assert.equal(mine.body, 'Made-up: what about the second approver?', 'kept without the spaces around it');
    assert.deepEqual(commentRights(mine, rights), { edit: true, resolve: true, remove: true });
    const same = await store.editSectionComment(mine.id, mine.body);
    assert.equal(same.editedAt, null, 'saving the same words is not an edit');
    const edited = await store.editSectionComment(mine.id, 'Made-up: and the third?');
    assert.ok(edited.editedAt);
    const resolved = await store.resolveSectionComment(mine.id, true);
    assert.equal(resolved.resolvedBy, me.id);
    const reopened = await store.resolveSectionComment(mine.id, false);
    assert.deepEqual([reopened.resolvedAt, reopened.resolvedBy], [null, null]);
    await store.deleteSectionComment(mine.id);

    // A colleague's: the screen's offer and the store's answer agree.
    const theirs = (await store.listSectionComments(PROCESS)).find(c => c.authorId === COLLEAGUE)!;
    const may = commentRights(theirs, rights);
    const did = {
      edit: await allowed(store.editSectionComment(theirs.id, 'Made-up: changed by someone else')),
      resolve: await allowed(store.resolveSectionComment(theirs.id, true)),
      remove: await allowed(store.deleteSectionComment(theirs.id)),
    };
    assert.deepEqual(did, may, role);
    seen[role] = may;
  }
  assert.deepEqual(seen, {
    admin: { edit: false, resolve: true, remove: true },
    editor: { edit: false, resolve: true, remove: false },
    viewer: { edit: false, resolve: false, remove: false },
  });
});

test('a reply is the next comment in the thread: oldest first, counted open until resolved', async () => {
  const { store } = await open();
  await write(store, 'Made-up: the SOP says three days, not two.');
  const doc = { type: 'pdd' as const, sections: [{ id: 's-2-4', title: 'Detailed As-Is steps' }] } as never;
  let view = reviewOf(doc, await store.listSectionComments(PROCESS));
  assert.deepEqual(view.bySection.get('s-2-4')!.map(c => c.body), ['Made-up: a colleague asks about step 3.', 'Made-up: the SOP says three days, not two.']);
  assert.equal(openCommentsText(view.open), '2 open comments');
  await store.resolveSectionComment('made-up-colleague-comment', true);
  view = reviewOf(doc, await store.listSectionComments(PROCESS));
  assert.deepEqual([view.open, view.resolved, openCommentsText(view.open)], [1, 1, '1 open comment']);
  assert.throws(() => validateSectionComment('   '), ReviewError);
  assert.throws(() => validateSectionComment('x'.repeat(10001)), ReviewError);
});

test('on a step renamed or taken out, every comment stays with what it was written on, or is listed as gone', async () => {
  const { store } = await open();
  const ws = (await store.listWorkspaces())[0]!;
  const docs = async (change: (m: ProcessModel) => ProcessModel) => {
    const model = (await store.getModel((await store.listRevisions(PROCESS)).find(r => r.state === 'approved')!.id))!;
    return buildKeptDocuments(keepInputFrom(await loadRecord(store, PROCESS, ws.id, change(model)), { label: '', state: 'working', date: '' })).documents;
  };
  const before = await docs(m => m);
  // One comment on each requirement and unit, and on the PDD's steps.
  const written: SectionComment[] = [];
  for (const d of [before.frd!, before.sdd!]) for (const s of d.sections.filter(x => /^s-[23]-\d+$/.test(x.id) && /^(FR|AU)-/.test(x.title))) {
    written.push({ ...(await store.addSectionComment(PROCESS, { docType: d.type, sectionKey: s.id, sectionTitle: s.title, body: `Made-up: on ${s.title}` })) });
  }
  await write(store, 'Made-up: on the steps');
  const all = await store.listSectionComments(PROCESS);
  const step = (name: string) => (m: ProcessModel) => m.steps.find(s => s.name === name)!.id;

  for (const [what, change] of [
    ['renamed', (m: ProcessModel) => { const n = structuredClone(m); n.steps.find(s => s.id === step('Check mandatory fields')(m))!.name = 'Made-up: check the fields'; return n; }],
    ['taken out', (m: ProcessModel) => removeStep(m, { stepId: step('Log invoice')(m) }).model],
  ] as const) {
    const after = await docs(change);
    for (const d of [after.frd!, after.sdd!, after.pdd!]) {
      const view = reviewOf(d, all);
      for (const [key, list] of view.bySection) for (const c of list) {
        const now = d.sections.find(s => s.id === key)!.title;
        if (c.sectionTitle === 'Detailed As-Is steps') { assert.equal(now, 'Detailed As-Is steps'); continue; }
        // Shown under a section only when it is the same requirement, or the same unit word for word.
        const code = /^(FR-\d+|AU-\d+)/.exec(c.sectionTitle)![1]!;
        assert.ok(now.startsWith(`${code} `) && (code.startsWith('FR') || now === c.sectionTitle), `${what}: "${c.body}" shown under "${now}"`);
      }
      for (const c of view.orphaned) assert.ok(!d.sections.some(s => s.title === c.sectionTitle), `${what}: "${c.body}" listed as gone while its section is there`);
    }
    if (what === 'renamed') {
      const frd = reviewOf(after.frd!, all);
      assert.equal(frd.orphaned.length, 0, 'a rename takes no comment away');
    }
  }
  assert.ok(written.length > 30);
});

test('two people at once: an edit and a resolve both hold; a second resolve keeps the first resolver; one deleted meanwhile says so', async () => {
  const { store, me } = await open('admin');
  const mine = await write(store, 'Made-up: one');
  // The author changes the words while an editor resolves: each write carries its own field only.
  await store.resolveSectionComment(mine.id, true);
  const both = await store.editSectionComment(mine.id, 'Made-up: one, reworded');
  assert.ok(both.resolvedAt && both.editedAt && both.body === 'Made-up: one, reworded');
  // A page that still shows it open resolves it again: nothing changes.
  const again = await store.resolveSectionComment(mine.id, true);
  assert.deepEqual([again.resolvedAt, again.resolvedBy], [both.resolvedAt, me.id]);
  // Two comments written together on one section are both kept.
  await Promise.all([write(store, 'Made-up: two'), write(store, 'Made-up: three')]);
  assert.equal((await store.listSectionComments(PROCESS)).filter(c => /^Made-up: (two|three)$/.test(c.body)).length, 2);
  // Deleted by one person while another acts on it.
  await store.deleteSectionComment(mine.id);
  await assert.rejects(store.resolveSectionComment(mine.id, false), (e: StoreError) => e.status === 404 && e.message === COMMENT_GONE);
  await store.deleteSectionComment(mine.id);
});

test('the content download holds each comment with its document, section, words, people by name and times; the audit trail none', async () => {
  const { store } = await open('admin');
  await store.resolveSectionComment('made-up-colleague-comment', true);
  const comments = await store.listSectionComments(PROCESS);
  const ws = (await store.listWorkspaces())[0]!;
  const people = (await store.listMembers(ws.id)).map(m => ({ userId: m.userId, name: m.name, role: m.role }));
  const input: ExportInput = {
    exportedAt: '2026-12-16T00:00:00Z', exportedByName: 'Made-up exporter', workspace: { id: ws.id, name: ws.name, organizationName: 'Made-up' }, people,
    applications: [], settings: null, boards: [], problems: [],
    processes: [{ id: PROCESS, name: 'Made-up', description: '', updatedAt: '2026-12-16T00:00:00Z', people: {}, sources: [], revisions: [], workingDraft: null, versions: [], documents: null, requirements: null, proposals: null, reviewComments: comments, testEdits: null, choices: null, history: null }],
  };
  const file = buildExportFile(input) as { processes: { reviewComments: Record<string, unknown>[] }[] };
  const [c] = file.processes[0]!.reviewComments;
  const name = people.find(p => p.userId === COLLEAGUE)?.name;
  assert.deepEqual(c, { document: 'PDD', sectionKey: 's-2-4', section: 'Detailed As-Is steps', author: name ?? 'Not recorded', body: 'Made-up: a colleague asks about step 3.', createdAt: '2026-12-15T09:00:00Z', editedAt: null, resolvedAt: c!.resolvedAt, resolvedBy: people.find(p => p.userId === (comments[0]!.resolvedBy))?.name });
  assert.doesNotMatch(JSON.stringify(c), /@/);
  const audit = await store.auditLog(ws.id);
  assert.ok(!audit.some(a => /comment/i.test(JSON.stringify(a))), 'the audit trail lists no comment');
});
