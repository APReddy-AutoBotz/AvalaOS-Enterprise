// Settings → People, for an admin: the access review (the first chat's night of 12 to 13 December 2026; kept open for
// the owner). Who has access to which workspace of the organization, in what role, since when, who invited them and
// when; the invitations not yet taken up; who can see a given process; and the review as a spreadsheet. Read-only.
// Rules and words in domain/people/accessReview.ts.
import React from 'react';
import type { JourneyStore, ProcessRow, Workspace } from '../store/types.ts';
import {
  accessCsv, accessFileName, dayWords, invitedWords, notReviewed, peopleAccess, pendingInvites, whoCanSee, WHO_CAN_SEE_NOTE,
  type WorkspaceAccess,
} from '../../domain/people/accessReview.ts';
import { Button, CARD, cx, ErrorNote, Spinner, troubleOf } from '../ui.tsx';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Loaded { access: WorkspaceAccess[]; processes: (ProcessRow & { workspaceName: string })[] }

export function AccessReview({ store, workspace }: { store: JourneyStore; workspace: Workspace }) {
  const isAdmin = workspace.role === 'admin';
  const [data, setData] = React.useState<Loaded | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    (async () => {
      const org = workspace.organizationId ?? workspace.id;
      const mine = (await store.listWorkspaces()).filter(w => (w.organizationId ?? w.id) === org);
      const access = await Promise.all(mine.map(async (w): Promise<WorkspaceAccess> => {
        const ws = { id: w.id, name: w.name, isAdmin: w.role === 'admin' };
        if (!ws.isAdmin) return { workspace: ws, members: [], invites: [], audit: [] };
        const [people, audit] = await Promise.all([store.listPeople(w.id), store.auditLog(w.id).catch(() => [])]);
        return { workspace: ws, members: people.members, invites: people.invites, audit };
      }));
      const processes = (await Promise.all(mine.filter(w => w.role === 'admin').map(async w =>
        (await store.listProcesses(w.id).catch(() => [] as ProcessRow[])).map(p => ({ ...p, workspaceName: w.name }))))).flat();
      if (live) setData({ access, processes });
    })().catch(e => { if (live) setError(troubleOf(e)); });
    return () => { live = false; };
  }, [store, workspace.id, workspace.organizationId, isAdmin]);

  if (!isAdmin) return null;
  return (
    <section className={cx(CARD, 'p-6')} data-testid="access-review" aria-labelledby="access-review-title">
      <h2 id="access-review-title" className="font-display text-lg font-semibold text-slate-900">Access review</h2>
      <p className="mt-1 text-sm text-slate-600">For admins: who has access to {workspace.organizationName}'s workspaces, in what role, and who invited them.</p>
      {error ? <ErrorNote message={error} /> : !data ? <Spinner /> : <Body data={data} workspace={workspace} />}
    </section>
  );
}

function Body({ data, workspace }: { data: Loaded; workspace: Workspace }) {
  const people = peopleAccess(data.access);
  const pending = pendingInvites(data.access);
  const skipped = notReviewed(data.access);
  const [processId, setProcessId] = React.useState<string>('');
  const process = data.processes.find(p => p.id === processId) ?? null;
  const members = process ? data.access.find(a => a.workspace.id === process.workspaceId)?.members ?? [] : [];
  const reviewed = data.access.filter(a => a.workspace.isAdmin).length;

  return (
    <div className="mt-4 space-y-6 text-sm leading-6 text-slate-700">
      <p data-testid="access-review-span">
        {people.length} {people.length === 1 ? 'person has' : 'people have'} access to the {reviewed} {reviewed === 1 ? 'workspace' : 'workspaces'} you are an admin of
        {pending.length ? `, and ${pending.length} ${pending.length === 1 ? 'invitation is' : 'invitations are'} not yet taken up` : ''}.
        {skipped.length ? ` You are not an admin of ${skipped.join(', ')}, so ${skipped.length === 1 ? 'its' : 'their'} people are not listed here.` : ''}
      </p>

      <div>
        <h3 className="text-sm font-semibold text-slate-900">People and their roles</h3>
        {/* Wide on a phone: the table scrolls inside its own box, so the page never scrolls sideways (phone.spec.ts); the
            keyboard reaches and scrolls the box too (the walk of every screen, 13 December 2026). */}
        <div className="mt-2 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#002C4B]" tabIndex={0} role="region" aria-label="People and their roles">
        <table className="w-full text-left text-sm" data-testid="access-review-people">
          <thead className="text-xs text-slate-500">
            <tr><th className="py-1 font-medium">Person</th><th className="py-1 font-medium">Workspace</th><th className="py-1 font-medium">Role</th><th className="py-1 font-medium">Member since</th><th className="py-1 font-medium">Invitation</th></tr>
          </thead>
          <tbody>
            {people.flatMap(p => p.lines.map((l, i) => (
              <tr key={`${p.userId}:${l.workspaceId}`} className={cx(i === 0 && 'border-t border-slate-100')}>
                <th scope="row" className="py-1 pr-2 font-normal">{i === 0 ? p.name : ''}</th>
                <td className="py-1 pr-2">{l.workspace}</td>
                <td className="py-1 pr-2">{l.role}</td>
                <td className="py-1 pr-2">{dayWords(l.since)}</td>
                <td className="py-1 text-slate-600">{invitedWords(l.invited)}</td>
              </tr>
            )))}
          </tbody>
        </table>
        </div>
        <p className="mt-1 text-xs text-slate-500">"No invitation recorded" is said of someone who set up the organization, or whose invitation is older than the audit trail keeps (its last 200 lines).</p>
      </div>

      <div data-testid="access-review-pending">
        <h3 className="text-sm font-semibold text-slate-900">Invitations not yet taken up</h3>
        {pending.length === 0 ? <p className="mt-1 text-slate-500">None.</p> : (
          <ul className="mt-2 space-y-1">
            {pending.map(i => (
              <li key={`${i.workspaceId}:${i.email}`} className="flex flex-wrap justify-between gap-2">
                <span>{i.email} · {i.workspace} · {i.role}</span>
                <span className="text-slate-500">Sent on {dayWords(i.at)}{i.invitedBy ? ` by ${i.invitedBy}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="access-review-process">
        <h3 className="text-sm font-semibold text-slate-900">Who can see a process</h3>
        <label className="mt-2 block text-sm">Process
          <select className="mt-1 block w-full max-w-md rounded-lg border border-slate-300 px-2 py-1.5" value={processId} onChange={e => setProcessId(e.target.value)}>
            <option value="">Choose a process</option>
            {data.processes.map(p => <option key={p.id} value={p.id}>{p.name} ({p.workspaceName})</option>)}
          </select>
        </label>
        {process && (
          <>
            <ul className="mt-2 space-y-1" data-testid="access-review-who-can-see">
              {whoCanSee(members, process).map(m => (
                <li key={m.name + m.role} className="flex flex-wrap justify-between gap-2">
                  <span>{m.name}{m.named ? <span className="text-slate-500"> · {m.named}</span> : null}</span>
                  <span className="text-slate-500">{m.role} · {m.canChange ? 'can change it' : 'can read it'}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-slate-500">{WHO_CAN_SEE_NOTE(process.workspaceName)}</p>
          </>
        )}
      </div>

      <div>
        <Button variant="secondary" onClick={() => download(accessFileName(workspace.organizationName, new Date()), accessCsv(people, pending))}>Download the access review (CSV)</Button>
        <p className="mt-1 text-xs text-slate-500">One line per person and workspace, by name and role, then one per invitation not yet taken up. An invitation has no name yet, so it is listed by the address it was sent to, as above.</p>
      </div>
    </div>
  );
}
