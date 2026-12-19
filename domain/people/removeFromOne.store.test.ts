// A person removed from one workspace of an organization keeps what is theirs in the other, as the server's
// remove_member does (only `target_workspace`'s work items and processes are touched): read through the in-browser
// store, which the demo and every browser test use (the organization's journey, 12 December 2026). Made-up only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';

const OWNER = '00000000-0000-4000-8000-000000000001', PRIYA = '00000000-0000-4000-8000-000000000002';
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1';
const at = '2026-12-12T10:00:00.000Z';
const member = (userId: string, name: string, role: 'admin' | 'editor') => ({ userId, name, email: `${name.split(' ')[0]!.toLowerCase()}@example.test`, role, job: role === 'editor' ? 'business_analyst' : null, canApprove: role === 'admin', since: at });
const ws = (id: string, name: string) => ({ id, name, organizationName: 'Made-up Holdings', organizationId: A, role: 'admin', canApprove: true, modules: ['assess', 'documents', 'board'], canAddWorkspace: true });
const item = (id: string, projectId: string) => ({ id, projectId, parentId: null, type: 'task', title: `Item ${id}`, description: '', acceptance: [], status: 'todo', priority: null, ownerId: PRIYA, estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [], requirements: [], snapshot: {}, updatedAt: at });
const proc = (id: string, workspaceId: string) => ({ id, workspaceId, name: `Process ${id}`, analystId: PRIYA, architectId: null, approverId: PRIYA, createdAt: at, updatedAt: at });

function store() {
  return createMemoryStore({ demo: {
    me: { id: OWNER, email: 'owner@example.test' }, myName: 'Asha Rao',
    workspaces: [ws(A, 'Made-up Finance'), ws(B, 'Made-up Payroll')],
    processes: [proc('pa', A), proc('pb', B)], revisions: [], edits: [], sources: [],
    projects: [{ id: 'ja', name: 'Board A', description: '', workspaceId: A }, { id: 'jb', name: 'Board B', description: '', workspaceId: B }],
    workItems: [item('ia', 'ja'), item('ib', 'jb')],
    people: {
      [A]: { members: [member(OWNER, 'Asha Rao', 'admin'), member(PRIYA, 'Priya Nair', 'editor')], invites: [], audit: [] },
      [B]: { members: [member(OWNER, 'Asha Rao', 'admin'), member(PRIYA, 'Priya Nair', 'editor')], invites: [], audit: [] },
    },
  } });
}

test('removed from one workspace: that workspace lets go of the person; the other keeps them, their work and their names', async () => {
  const s = store();
  await s.removePerson(A, PRIYA);
  assert.deepEqual((await s.listMembers(A)).map(m => m.name), ['Asha Rao']);
  assert.deepEqual((await s.listMembers(B)).map(m => m.name), ['Asha Rao', 'Priya Nair']);
  // Their work: unassigned on A's board only.
  assert.equal((await s.listWorkItems('ja'))[0]!.ownerId, null);
  assert.equal((await s.listWorkItems('jb'))[0]!.ownerId, PRIYA);
  // Where they are named: cleared on A's process only.
  assert.equal((await s.getProcess('pa'))!.analystId, null);
  assert.equal((await s.getProcess('pa'))!.approverId, null);
  assert.equal((await s.getProcess('pb'))!.analystId, PRIYA);
  assert.equal((await s.getProcess('pb'))!.approverId, PRIYA);
  // The trail: the removal is A's alone.
  assert.deepEqual((await s.auditLog(A)).map(e => e.kind), ['removed']);
  assert.deepEqual(await s.auditLog(B), []);
});
