// History: every revision and saved edit, and the internal versions behind them. This is the one
// place where edit counts, content hashes and schema versions are shown.
import React from 'react';
import { PROCESS_MODEL_SCHEMA_VERSION } from '../../domain/processModel/types.ts';
import type { DraftChangeRow, EditRow, JourneyStore, RevisionRow, VersionRow } from '../store/types.ts';
import { CHANGE_RECORD_HEADING, CHANGE_RECORD_SINCE, changeEntry, keptAsRevisionLine } from '../../domain/docs/changeRecord.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import { Button, ErrorNote, troubleOf as messageOf, Spinner, when } from '../ui.tsx';
import { putBackLines, putBackPatch, putBackSummary, PUT_BACK_WORDS } from '../../domain/processModel/putBack.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { validateModel } from '../../domain/processModel/validate.ts';
import { announceProcessChanged } from '../processChanged.ts';
import { CALL_LINE_WORDS, callsWithoutEdit, editsAndCalls, type NotesRow } from '../../domain/meeting/historyCalls.ts';

const STATE_LABEL = { working: 'Working draft', approved: 'Approved', superseded: 'Superseded' } as const;
const ORIGIN_LABEL: Record<string, string> = { user: 'Edited by a person', extraction: 'Extracted from sources', diagram: 'Edited in a flow diagram', import: 'Imported', system: 'System' };

/** Changes to documents and choices (pull request 5): the change record, with names and the current record's steps. */
interface ChangeView { rows: DraftChangeRow[]; versions: VersionRow[]; names: Record<string, string>; steps: Map<string, string> }

/** A put-back being read before it is saved: which edit, the state before it, and what will change. */
interface PutBackView { key: string; edit: EditRow; earlier: ProcessModel | null; lines: string[]; busy: boolean; error: string | null }

export function HistoryDrawer({ store, processId, workspaceId, onClose, canEdit = false }: { store: JourneyStore; processId: string; workspaceId: string; onClose: () => void; canEdit?: boolean }) {
  const [data, setData] = React.useState<{ revisions: RevisionRow[]; edits: EditRow[] } | null>(null);
  const [putBack, setPutBack] = React.useState<PutBackView | null>(null);
  const [putBackDone, setPutBackDone] = React.useState<string | null>(null);
  /** The process as it stands: the working draft, else the approved revision. */
  const currentModel = async () => {
    const revisions = await store.listRevisions(processId);
    const current = revisions.find(r => r.state === 'working') ?? revisions.find(r => r.state === 'approved');
    return current ? store.getModel(current.id) : null;
  };
  const askPutBack = async (e: EditRow) => {
    const key = `${e.revisionId}-${e.seq}`;
    setPutBackDone(null);
    setPutBack({ key, edit: e, earlier: null, lines: [], busy: true, error: null });
    try {
      const [earlier, current] = await Promise.all([store.modelBefore(e.revisionId, e.seq), currentModel()]);
      if (!earlier || !current || !validateModel(earlier).valid) { setPutBack({ key, edit: e, earlier: null, lines: [], busy: false, error: PUT_BACK_WORDS.cannot }); return; }
      const lines = putBackLines(current, earlier);
      setPutBack({ key, edit: e, earlier, lines, busy: false, error: putBackPatch(current, earlier).length ? null : PUT_BACK_WORDS.nothing });
    } catch (err) { setPutBack({ key, edit: e, earlier: null, lines: [], busy: false, error: messageOf(err) }); }
  };
  const confirmPutBack = async () => {
    if (!putBack?.earlier) return;
    setPutBack({ ...putBack, busy: true });
    try {
      // Always the working draft: started from the approved revision when there is none, which stays as it is.
      const draft = await store.startDraft(processId);
      const patch = putBackPatch(draft.model, putBack.earlier);
      if (!patch.length) { setPutBack({ ...putBack, busy: false, error: PUT_BACK_WORDS.nothing }); return; }
      const revNo = data?.revisions.find(r => r.id === putBack.edit.revisionId)?.revNo ?? 0;
      await store.savePatch(draft.revisionId, draft.seq, patch, 'user', putBackSummary(putBack.edit.seq, revNo));
      setPutBack(null);
      setPutBackDone(PUT_BACK_WORDS.done(patch.length));
      setData(await store.history(processId));
      announceProcessChanged(processId);
    } catch (err) { setPutBack({ ...putBack, busy: false, error: messageOf(err) }); }
  };
  const [changes, setChanges] = React.useState<ChangeView | null>(null);
  // A saved call that recorded nothing new wrote no edit: its line is read from its notes (domain/meeting/historyCalls.ts).
  const [notes, setNotes] = React.useState<NotesRow[]>([]);
  const entries = React.useMemo(() => (data ? editsAndCalls(data.edits, callsWithoutEdit(notes, data.edits)) : []), [data, notes]);
  const [error, setError] = React.useState<string | null>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  // Focus goes back to what opened the drawer when it closes (overnight plan, round 2, item 5).
  const opener = React.useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement);
  React.useEffect(() => () => { (opener.current as HTMLElement | null)?.focus?.(); }, []);

  React.useEffect(() => {
    store.history(processId).then(setData).catch(e => setError(messageOf(e)));
    store.listSources(processId).then(setNotes).catch(e => setError(messageOf(e)));
    (async () => {
      const [rows, versions, members, revisions] = await Promise.all([store.listDraftChanges(processId), store.listVersions(processId), store.listMembers(workspaceId), store.listRevisions(processId)]);
      // Steps are named from the current record: the working draft, else the approved revision.
      const current = revisions.find(r => r.state === 'working') ?? revisions.find(r => r.state === 'approved');
      const model = current ? await store.getModel(current.id).catch(() => null) : null;
      const steps = new Map((model ? orderedSteps(model) : []).map((st, i) => [st.id, `step ${i + 1}, ${st.name}`]));
      setChanges({ rows, versions, names: Object.fromEntries(members.map(m => [m.userId, m.name])), steps });
    })().catch(e => setError(messageOf(e)));
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [store, processId, workspaceId, onClose]);

  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-slate-950/40" onClick={onClose} aria-hidden />
      <aside role="dialog" aria-modal="true" aria-label="History" data-testid="history" className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-lg font-semibold text-slate-900">History</h2>
          <Button ref={closeRef} variant="ghost" onClick={onClose}>Close</Button>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 text-sm focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#002C4B]" tabIndex={0} role="region" aria-label="History: revisions and edits">
          <ErrorNote message={error} />
          {putBackDone && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900" role="status" data-testid="put-back-done">{putBackDone}</p>}
          {!data && !error && <Spinner />}
          {data && data.revisions.length === 0 && <p className="text-slate-600">No revisions yet.</p>}
          {data && data.revisions.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-slate-500">Revisions</h3>
              <ol className="mt-2 space-y-3">
                {data.revisions.map(r => (
                  <li key={r.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">Revision {r.revNo}</span>
                      <span className="text-xs font-medium text-slate-600">{STATE_LABEL[r.state]}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Started {when(r.createdAt)}{r.approvedAt ? ` · approved ${when(r.approvedAt)}` : ''}</p>
                    {changes?.versions.filter(v => v.revisionId === r.id).map(v => <p key={v.id} className="mt-1 text-xs font-medium text-emerald-800" data-testid="history-kept-as">{keptAsRevisionLine(v.number, Boolean(v.keptAt))}</p>)}
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-slate-600">
                      <dt>Edits saved</dt><dd>{r.seq}</dd>
                      <dt>Content hash</dt><dd className="font-mono">{r.modelHash ? r.modelHash.slice(0, 16) : '—'}</dd>
                      <dt>Record id</dt><dd className="truncate font-mono">{r.id}</dd>
                    </dl>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {entries.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-slate-500">Edits</h3>
              <ol className="mt-2 space-y-2">
                {entries.map(({ edit: e, call }) => (call ? (
                  <li key={call.key} className="border-l-2 border-slate-200 pl-3" data-testid="history-call">
                    <p className="text-slate-800">{call.text}</p>
                    <p className="text-xs text-slate-500">{when(call.at)} · {CALL_LINE_WORDS.under}</p>
                  </li>
                ) : (
                  <li key={`${e.revisionId}-${e.seq}`} className="border-l-2 border-slate-200 pl-3" data-testid="history-edit">
                    <p className="text-slate-800">{e.summary || ORIGIN_LABEL[e.origin] || e.origin}</p>
                    <p className="text-xs text-slate-500">{when(e.createdAt)} · edit {e.seq} · {e.operations} change{e.operations === 1 ? '' : 's'}</p>
                    {canEdit && putBack?.key !== `${e.revisionId}-${e.seq}` && (
                      <button type="button" className="mt-1 text-xs font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-900" onClick={() => askPutBack(e)}>
                        {PUT_BACK_WORDS.action}
                      </button>
                    )}
                    {putBack?.key === `${e.revisionId}-${e.seq}` && (
                      <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3" role="group" aria-label={PUT_BACK_WORDS.heading} data-testid="put-back">
                        <p className="font-semibold text-slate-900">{PUT_BACK_WORDS.heading}</p>
                        {putBack.busy && !putBack.lines.length && <Spinner />}
                        {putBack.error && <p className="mt-1 text-slate-700" data-testid="put-back-note">{putBack.error}</p>}
                        {!putBack.error && putBack.lines.length > 0 && (
                          <>
                            <p className="mt-1 text-xs text-slate-600">{PUT_BACK_WORDS.lead}</p>
                            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-slate-800" data-testid="put-back-lines">
                              {putBack.lines.map(l => <li key={l}>{l}</li>)}
                            </ul>
                          </>
                        )}
                        <div className="mt-3 flex gap-2">
                          {!putBack.error && putBack.earlier && <Button onClick={confirmPutBack} disabled={putBack.busy}>{PUT_BACK_WORDS.confirm}</Button>}
                          <Button variant="ghost" onClick={() => setPutBack(null)} disabled={putBack.busy}>{PUT_BACK_WORDS.cancel}</Button>
                        </div>
                      </div>
                    )}
                  </li>
                )))}
              </ol>
            </section>
          )}
          {changes && (
            <section data-testid="history-changes">
              <h3 className="text-xs font-semibold text-slate-500">{CHANGE_RECORD_HEADING}</h3>
              <p className="mt-0.5 text-xs text-slate-500">{CHANGE_RECORD_SINCE}</p>
              <ol className="mt-2 space-y-2">
                {changes.rows.map(row => {
                  const e = changeEntry(row, { names: changes.names, stepLabel: id => changes.steps.get(id) ?? null }, when);
                  return (
                    <li key={row.id} className="border-l-2 border-slate-200 pl-3" data-testid="history-change">
                      <p className="text-slate-800">{e.text}</p>
                      <p className="text-xs text-slate-500">{e.who} · {e.when}</p>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
          <section>
            <h3 className="text-xs font-semibold text-slate-500">Versions</h3>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-slate-600">
              <dt>Process model schema version</dt><dd>{PROCESS_MODEL_SCHEMA_VERSION}</dd>
            </dl>
          </section>
        </div>
      </aside>
    </div>
  );
}
