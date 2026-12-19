// The access review for an admin (domain/people/accessReview.ts), and the same review read from the in-browser store.
// Made-up people only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { accessCsv, accessFileName, invitedWords, notReviewed, peopleAccess, pendingInvites, whoCanSee, type WorkspaceAccess } from './accessReview.ts';
import { parseCsv } from '../workitems/jiraImport.ts';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';

const person = (userId: string, name: string, email: string, role: 'admin' | 'editor' | 'viewer', job: string | null = null, canApprove = role === 'admin') =>
  ({ userId, name, email, role, job, canApprove, since: '2026-12-01T09:00:00Z' });
const finance: WorkspaceAccess = {
  workspace: { id: 'w1', name: 'Finance Operations', isAdmin: true },
  members: [person('u1', 'Asha Made-up', 'asha@made-up.example', 'admin'), person('u2', 'Ravi Made-up', 'ravi@made-up.example', 'editor', 'business_analyst'),
    person('u3', 'Meera Made-up', 'meera@made-up.example', 'viewer', 'approver', true)],
  invites: [{ email: 'Lee@Made-up.example', role: 'viewer', job: null, canApprove: false, at: '2026-12-10T08:00:00Z' }],
  audit: [
    { kind: 'invited', actor: 'Asha Made-up', subject: 'ravi@made-up.example', at: '2026-11-20T10:00:00Z' },
    { kind: 'invited', actor: 'Ravi Made-up', subject: 'ravi@made-up.example', at: '2026-11-25T10:00:00Z' },
    { kind: 'invited', actor: 'Asha Made-up', subject: 'lee@made-up.example', at: '2026-12-10T08:00:00Z' },
    { kind: 'joined', actor: 'Someone', subject: 'ravi@made-up.example', at: '2026-11-26T10:00:00Z' },
  ],
};
const hr: WorkspaceAccess = {
  workspace: { id: 'w2', name: 'HR', isAdmin: true },
  members: [person('u1', 'Asha Made-up', 'asha@made-up.example', 'admin'), person('u4', 'Vikram Made-up', 'vikram@made-up.example', 'editor', 'developer')],
  invites: [], audit: [{ kind: 'invited', actor: 'Asha Made-up', subject: 'vikram@made-up.example', at: '2026-12-02T10:00:00Z' }],
};
const legal: WorkspaceAccess = { workspace: { id: 'w3', name: 'Legal', isAdmin: false }, members: [person('u9', 'Hidden Made-up', 'h@made-up.example', 'admin')], invites: [], audit: [] };

test('every person, with their role in each workspace the admin administers, and who invited them when', () => {
  const people = peopleAccess([finance, hr, legal]);
  assert.deepEqual(people.map(p => p.name), ['Asha Made-up', 'Meera Made-up', 'Ravi Made-up', 'Vikram Made-up'], 'by name; a workspace the admin does not administer is not read');
  const asha = people.find(p => p.name === 'Asha Made-up')!;
  assert.deepEqual(asha.lines.map(l => [l.workspace, l.role, invitedWords(l.invited)]), [['Finance Operations', 'Admin', 'No invitation recorded'], ['HR', 'Admin', 'No invitation recorded']]);
  const ravi = people.find(p => p.name === 'Ravi Made-up')!.lines[0]!;
  assert.equal(ravi.role, 'Business analyst');
  assert.equal(invitedWords(ravi.invited), 'Invited on 25 November 2026 by Ravi Made-up', 'the latest invitation, by its sender');
  assert.equal(people.find(p => p.name === 'Meera Made-up')!.lines[0]!.role, 'Approver');
  assert.deepEqual(notReviewed([finance, hr, legal]), ['Legal']);
});

test('the invitations not yet taken up, oldest first, with who sent them', () => {
  assert.deepEqual(pendingInvites([finance, hr, legal]), [{ workspaceId: 'w1', workspace: 'Finance Operations', email: 'lee@made-up.example', role: 'Viewer', at: '2026-12-10T08:00:00Z', invitedBy: 'Asha Made-up' }]);
});

test('who can see a process: everyone in its workspace, the people named on it first', () => {
  const who = whoCanSee(finance.members, { analystId: 'u2', approverId: 'u3', architectId: 'u2' });
  assert.deepEqual(who.map(w => [w.name, w.named, w.canChange]), [
    ['Meera Made-up', 'Approver on this process', false],
    ['Ravi Made-up', 'Analyst on this process, architect', true],
    ['Asha Made-up', null, true],
  ]);
});

test('the CSV: names and roles, one line per person and workspace; an invitation by its address; a formula kept as text', () => {
  const people = peopleAccess([finance, hr, { ...hr, workspace: { id: 'w4', name: '=SUM(A1)', isAdmin: true } }]);
  const text = accessCsv(people, pendingInvites([finance]));
  const rows = parseCsv(text.replace(/^﻿/, '')).filter(r => r.length > 1);
  assert.deepEqual(rows[0], ['Person', 'Workspace', 'Role', 'Can approve', 'Member since', 'Invited on', 'Invited by', 'Status']);
  const members = rows.filter(r => r[7] === 'Member');
  assert.equal(members.length, 3 + 2 + 2);
  assert.ok(members.every(r => !r[0]!.includes('@')), 'no member by address');
  assert.ok(rows.some(r => r[1] === "'=SUM(A1)"));
  assert.deepEqual(rows.find(r => r[7] === 'Invitation not yet taken up'), ['lee@made-up.example', 'Finance Operations', 'Viewer', '', '', '10 December 2026', 'Asha Made-up', 'Invitation not yet taken up']);
  assert.equal(accessFileName('Kaveri: Industrial', new Date('2026-12-13T01:00:00Z')), 'Kaveri Industrial - access review 2026-12-13.csv');
});

test('the in-browser store gives what the review reads: people, invitations and the trail', async () => {
  const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  await store.invitePerson(ws.id, 'new.person@made-up.example', { access: 'editor', job: 'developer' as never, canApprove: false });
  const people = await store.listPeople(ws.id);
  const access: WorkspaceAccess = { workspace: { id: ws.id, name: ws.name, isAdmin: true }, members: people.members, invites: people.invites, audit: await store.auditLog(ws.id) };
  const pending = pendingInvites([access]);
  assert.ok(pending.some(p => p.email === 'new.person@made-up.example' && p.role === 'Developer' && p.invitedBy), JSON.stringify(pending));
  assert.equal(peopleAccess([access]).length, people.members.length);
});
