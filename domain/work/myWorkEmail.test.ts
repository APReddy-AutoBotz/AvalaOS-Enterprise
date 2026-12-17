// My work and the weekday email agree (overnight plan of 16 December 2026, third chat, block 3). For many made-up
// people and processes in every state, on the in-browser store with the demo's made-up sample: what My work shows a
// person (journey/processFacts.ts, needsFor, commentNeeds) is what the weekday email's input holds for them
// (digestFacts, namedNeeds, commentLines in journey-notify), save the needs nobody is named for, which My work
// shows to everyone who holds the role and the email never sends.
//
// The email's input row is the process as needs_digest_input() gives it: its status, proposals waiting and open
// questions as the lists read them (proved on the scratch database by supabase/tests/digest_matches_lists.sql,
// with migration digest_status_as_lists), its current model (the working draft, else the approved revision), its
// shared look and the answers set aside. Comments are the open ones, with who wrote them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { loadProcessFacts, versionRows } from '../../journey/processFacts.ts';
import { sharedLookOf } from '../../journey/process/sourceLook.ts';
import { commentNeeds, needsFor, type Person, type ProcessFacts } from './home.ts';
import { commentLines, digestFacts, namedNeeds, needKey, type DigestProcessRow } from './digest.ts';
import type { ProcessModel } from '../processModel/types.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const WS = demo.workspaces[0].id as string;
const ADMIN = demo.me.id as string;
const base = demo.revisions[0].model as ProcessModel;

// Made-up people beside the demo's three: every access, job and right to approve that dutyOf reads.
const extra: Person[] = [
  { userId: 'made-up-analyst', access: 'editor', job: 'business_analyst', canApprove: false },
  { userId: 'made-up-editor', access: 'editor', job: null, canApprove: false },
  { userId: 'made-up-approving-editor', access: 'editor', job: 'developer', canApprove: true },
  { userId: 'made-up-viewer', access: 'viewer', job: null, canApprove: false },
];
const members = [...demo.people[WS].members.map((m: { userId: string; role: Person['access']; job: Person['job']; canApprove: boolean }) => ({ userId: m.userId, access: m.role, job: m.job ?? null, canApprove: m.canApprove })), ...extra] as Person[];

/** Every combination of state, purpose, questions, proposals, comments and who is named, as made-up processes. */
function seed() {
  const s = structuredClone(demo);
  s.people[WS].members.push(...extra.map(p => ({ userId: p.userId, name: `Made-up ${p.userId.slice(8)}`, role: p.access, job: p.job, canApprove: p.canApprove })));
  s.sectionComments = [];
  s.proposals = {};
  const states = ['none', 'draft', 'approved', 'changed'] as const;
  const named = [
    { analystId: null, architectId: null, approverId: null },
    { analystId: 'made-up-analyst', architectId: 'b3f81cbe-176a-404d-a063-1e0cd64deb0e', approverId: '06845452-56cb-4a10-afd1-d3ac70c825e9' },
    { analystId: ADMIN, architectId: null, approverId: 'made-up-approving-editor' },
    { analystId: null, architectId: 'made-up-editor', approverId: null },
  ];
  let n = 0;
  for (const state of states) for (const who of named) for (const purpose of ['assess', 'as_is'] as const) for (const questions of [true, false]) {
    const id = `made-up-process-${++n}`;
    s.processes.push({ id, workspaceId: WS, name: `Made-up ${n} (${state}, ${purpose})`, description: '', updatedAt: '2026-12-15T10:00:00Z', ...who });
    const model = structuredClone(base);
    model.meta.name = `Made-up ${n}`;
    if (purpose === 'as_is') model.meta.purpose = { value: 'as_is', by: ADMIN, at: '2026-12-15T10:00:00Z' };
    if (!questions) model.openQuestions = model.openQuestions.map(q => ({ ...q, status: 'answered' as const }));
    const rev = (r: string, st: 'approved' | 'working', seq: number) => ({ id: `${id}-${r}`, processId: id, revNo: st === 'approved' ? 1 : 2, state: st, seq, model, modelHash: 'made-up', basedOn: null, createdAt: '2026-12-15T10:00:00Z', updatedAt: '2026-12-15T10:00:00Z', approvedAt: st === 'approved' ? '2026-12-15T10:00:00Z' : null, approvedBy: st === 'approved' ? ADMIN : null });
    if (state === 'draft') s.revisions.push(rev('w', 'working', 3));
    if (state === 'approved' || state === 'changed') s.revisions.push(rev('a', 'approved', 3));
    if (state === 'changed') s.revisions.push(rev('w', 'working', 1));
    if (n % 3 === 0) s.proposals[id] = (['proposed', 'selected', 'rejected', 'confirmed'] as const).map((st, i) => ({ key: `story:${i}`, type: 'story', parentKey: null, title: `Made-up ${st}`, description: '', acceptance: [], stepIds: [], requirements: [], state: st, rejectedReason: null, edited: false, order: i, workItemId: null, baseHash: null, updatedAt: '2026-12-15T10:00:00Z' }));
    // Comments by different people, one resolved, on every other process.
    if (n % 2 === 0) for (const [i, author] of [ADMIN, 'made-up-analyst', 'made-up-viewer', null].entries()) {
      s.sectionComments.push({ id: `${id}-c${i}`, processId: id, docType: 'pdd', sectionKey: 's-1', sectionTitle: 'Made-up section', authorId: author, body: 'Made-up', createdAt: `2026-12-15T1${i}:00:00Z`, editedAt: null, resolvedAt: i === 3 ? '2026-12-15T15:00:00Z' : null, resolvedBy: i === 3 ? ADMIN : null });
    }
  }
  return s;
}

test('for every made-up person and process, the email holds what My work shows, save the needs nobody is named for', async () => {
  const seeded = seed();
  const store = createMemoryStore({ demo: seeded });
  const rows = await store.listProcesses(WS);
  assert.ok(rows.length >= 65, `${rows.length} processes`);
  const versions = await versionRows(store, WS);
  const facts: ProcessFacts[] = [];
  const email: (DigestProcessRow & { id: string; name: string })[] = [];
  for (const p of rows) {
    const f = await loadProcessFacts(store, p, undefined, versions.get(p.id) ?? null);
    facts.push(f);
    const revisions = await store.listRevisions(p.id);
    const current = revisions.find(r => r.state === 'working') ?? revisions.find(r => r.state === 'approved');
    const shared = await sharedLookOf(store, p.id);
    email.push({
      id: p.id, name: p.name, analystId: p.analystId ?? null, architectId: p.architectId ?? null, approverId: p.approverId ?? null,
      status: f.status, openQuestions: f.openQuestions, proposalsWaiting: f.proposalsWaiting,
      model: current ? await store.getModel(current.id) : null, look: shared.look, dismissed: shared.dismissed,
    });
  }
  // The open comments as the email's input lists them: workspace-wide, oldest first, with who wrote them.
  const comments = (await Promise.all(rows.map(async p => (await store.listSectionComments(p.id)).filter(c => !c.resolvedAt).map(c => ({ ...c, processId: p.id, author: '' })))))
    .flat().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const fromEmail = email.map(digestFacts);

  const seen = { needs: 0, unassigned: 0, comments: 0 };
  for (const me of members) {
    const myWork = needsFor(me, facts);
    const sent = namedNeeds(me, fromEmail);
    const line = (n: { processId: string; duty: string; stage: string; text: string }) => `${needKey(n as never)} ${n.text}`;
    assert.deepEqual(sent.map(line), myWork.filter(n => !n.unassigned).map(line), `needs for ${me.userId}`);
    // The facts the needs are counted from agree, the first list and the purpose included.
    for (const [i, f] of facts.entries()) {
      assert.deepEqual([fromEmail[i]!.questions, fromEmail[i]!.purpose ?? 'assess'], [f.questions, f.purpose ?? 'assess'], f.name);
    }
    // Review comments: My work's line per process counts exactly the comments the email lists for that process.
    const lines = commentLines(me.userId, email, comments);
    const perProcess = new Map<string, number>();
    for (const c of lines) perProcess.set(c.processId, (perProcess.get(c.processId) ?? 0) + 1);
    const shown = commentNeeds(me, facts);
    assert.deepEqual(shown.map(n => [n.processId, Number(/^(\d+)/.exec(n.text)![1])]).sort(), [...perProcess.entries()].sort(), `comments for ${me.userId}`);
    assert.ok(lines.every(c => c.authorId !== me.userId), 'never one\'s own comment');
    seen.needs += sent.length; seen.unassigned += myWork.filter(n => n.unassigned).length; seen.comments += lines.length;
  }
  // The sweep reached every kind of need.
  assert.ok(seen.needs > 40 && seen.unassigned > 100 && seen.comments > 100, JSON.stringify(seen));
  const kinds = new Set(members.flatMap(me => namedNeeds(me, fromEmail).map(n => `${n.duty}:${n.stage}`)));
  assert.deepEqual([...kinds].sort(), ['analyst:documents', 'analyst:sources', 'approver:process', 'architect:work-items']);
});
