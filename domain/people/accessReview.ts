// The access review, for an admin (Settings → People; the first chat's night of 12 to 13 December 2026, kept open for
// the owner): who has access to which workspace of the organization, in what role, since when, who invited them and
// when, the invitations not yet taken up, and who can see a given process. Built only from what the product already
// records and an admin may read: each workspace's people (list_people), its invitations, and its audit trail
// (workspace_audit_log, whose "invited" lines name who invited an address and when). Nothing is guessed: a person with
// no "invited" line reads "No invitation recorded". Pure rules; the page is journey/pages/AccessReview.tsx.
import { csv } from '../workitems/export.ts';
import { roleOf, type AuditEntry } from './roles.ts';

export interface ReviewWorkspace { id: string; name: string; isAdmin: boolean }
export interface ReviewPerson { userId: string; name: string; email: string | null; role: 'admin' | 'editor' | 'viewer'; job: string | null; canApprove: boolean; since: string }
export interface ReviewInvite { email: string; role: 'admin' | 'editor' | 'viewer'; job: string | null; canApprove: boolean; at: string }
/** What an admin can read of one workspace. */
export interface WorkspaceAccess { workspace: ReviewWorkspace; members: ReviewPerson[]; invites: ReviewInvite[]; audit: Pick<AuditEntry, 'kind' | 'actor' | 'subject' | 'at'>[] }

export interface Invited { at: string; by: string }
export interface AccessLine { workspaceId: string; workspace: string; role: string; canApprove: boolean; since: string; invited: Invited | null }
export interface PersonAccess { userId: string; name: string; lines: AccessLine[] }
export interface PendingInvite { workspaceId: string; workspace: string; email: string; role: string; at: string; invitedBy: string | null }

const roleLabel = (m: { role: 'admin' | 'editor' | 'viewer'; job: string | null; canApprove: boolean }) =>
  roleOf({ access: m.role, canApprove: m.canApprove, job: m.job as never }).label;
const addr = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** The latest "invited" line of a workspace's trail for an address, if the trail still holds one. */
function invitedLine(audit: WorkspaceAccess['audit'], email: string | null): Invited | null {
  if (!email) return null;
  const hits = audit.filter(a => a.kind === 'invited' && addr(a.subject) === addr(email)).sort((a, b) => b.at.localeCompare(a.at));
  return hits[0] ? { at: hits[0].at, by: hits[0].actor } : null;
}

/** Every person with access to any workspace the admin administers, with their role in each, by name. */
export function peopleAccess(access: WorkspaceAccess[]): PersonAccess[] {
  const people = new Map<string, PersonAccess>();
  for (const w of access.filter(x => x.workspace.isAdmin)) {
    for (const m of w.members) {
      if (!people.has(m.userId)) people.set(m.userId, { userId: m.userId, name: m.name, lines: [] });
      people.get(m.userId)!.lines.push({
        workspaceId: w.workspace.id, workspace: w.workspace.name, role: roleLabel(m), canApprove: m.canApprove, since: m.since,
        invited: invitedLine(w.audit, m.email),
      });
    }
  }
  const out = [...people.values()];
  for (const p of out) p.lines.sort((a, b) => a.workspace.localeCompare(b.workspace));
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The invitations not yet taken up, oldest first, so the longest waiting lead. */
export function pendingInvites(access: WorkspaceAccess[]): PendingInvite[] {
  return access.filter(x => x.workspace.isAdmin).flatMap(w => w.invites.map(i => ({
    workspaceId: w.workspace.id, workspace: w.workspace.name, email: addr(i.email), role: roleLabel(i), at: i.at,
    invitedBy: invitedLine(w.audit, i.email)?.by ?? null,
  }))).sort((a, b) => a.at.localeCompare(b.at));
}

/** Workspaces of the organization the admin is a member of but not an admin of: their people are not listed. */
export const notReviewed = (access: WorkspaceAccess[]) => access.filter(x => !x.workspace.isAdmin).map(x => x.workspace.name);

/**
 * Who can see a process: everyone in its workspace, whatever their role (the database's rule `processes_select`:
 * a member of the workspace), and nobody else signed in to Avala OS. The people named on the process come first.
 */
export function whoCanSee(members: ReviewPerson[], named: { analystId?: string | null; architectId?: string | null; approverId?: string | null }):
  { name: string; role: string; named: string | null; canChange: boolean }[] {
  const on = new Map<string, string>();
  if (named.analystId) on.set(named.analystId, 'Analyst on this process');
  if (named.architectId) on.set(named.architectId, on.has(named.architectId) ? `${on.get(named.architectId)}, architect` : 'Architect on this process');
  if (named.approverId) on.set(named.approverId, on.has(named.approverId) ? `${on.get(named.approverId)}, approver` : 'Approver on this process');
  return members.map(m => ({ name: m.name, role: roleLabel(m), named: on.get(m.userId) ?? null, canChange: m.role !== 'viewer' }))
    .sort((a, b) => Number(!!b.named) - Number(!!a.named) || a.name.localeCompare(b.name));
}
export const WHO_CAN_SEE_NOTE = (workspace: string) =>
  `Everyone in ${workspace} can see every process in it, whatever their role; a viewer cannot change it. Nobody outside ${workspace} can see it in Avala OS.`;

/** The day in the product's own form ("12 December 2026"), in UTC. */
export const dayWords = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const invitedWords = (i: Invited | null) => (i ? `Invited on ${dayWords(i.at)} by ${i.by}` : 'No invitation recorded');

/** A cell a spreadsheet would take for a formula (a name typed by a person) is kept as text. */
const text = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

/**
 * The access review as a CSV file: one line per person and workspace, by name and role, then one line per invitation
 * not yet taken up. An invitation has no name yet, so it is listed by the address it was sent to, as People shows it;
 * a member is never listed by address.
 */
export function accessCsv(people: PersonAccess[], pending: PendingInvite[]): string {
  return csv([
    ['Person', 'Workspace', 'Role', 'Can approve', 'Member since', 'Invited on', 'Invited by', 'Status'],
    ...people.flatMap(p => p.lines.map(l => [text(p.name), text(l.workspace), l.role, l.canApprove ? 'Yes' : 'No', dayWords(l.since),
      l.invited ? dayWords(l.invited.at) : 'Not recorded', l.invited ? text(l.invited.by) : 'Not recorded', 'Member'])),
    ...pending.map(i => [i.email, text(i.workspace), i.role, '', '', dayWords(i.at), i.invitedBy ? text(i.invitedBy) : 'Not recorded', 'Invitation not yet taken up']),
  ]);
}
export const accessFileName = (organization: string, now: Date) =>
  `${organization.replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'Organization'} - access review ${now.toISOString().slice(0, 10)}.csv`;
