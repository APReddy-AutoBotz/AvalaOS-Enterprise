// The confirmation of approving a new version (package 14, part F): from version 2 on, what changed since the
// version before, and the reason, required. Conflicts still open are named, never a refusal; with some open, version 1
// is confirmed here too, with no list of changes and no reason to give. A native modal dialog: Escape closes it, the page behind cannot be
// reached while it is open.
import React from 'react';
import { approvalCountsLine } from '../../domain/questions/approvalCounts.ts';
import { answeredLinkWords, answeredSinceLine } from '../../domain/questions/answeredSince.ts';
import { changeLines, keepIntro, keepTitle, reasonHelp, reasonProblem, REASON_LABEL, UNNAMED_APPROVER } from '../../domain/docs/versions.ts';
import { CONFLICT_WORDS } from '../../domain/docs/openConflicts.ts';
import { plainConflictSummary } from '../../domain/processModel/conflictSummary.ts';
import { longDate } from './keepVersion.ts';
import type { PreparedApproval } from './keepVersion.ts';
import { Button, cx } from '../ui.tsx';

export function ApproveDialog({ prepared, busy, error, onApprove, onClose, reason, onReason, evidenceHref, sourceTitle }: {
  prepared: PreparedApproval; busy: boolean; error: string | null;
  /** The title of a source, for a conflict whose summary holds the reading's working codes. */
  sourceTitle?: (sourceId: string) => string;
  /** The evidence pack's "Questions answered", opened in a new tab (3.4). */
  evidenceHref?: string;
  onApprove: (reason: string) => void; onClose: () => void;
  /** Kept by the page, so a reason typed before a refusal (someone saved meanwhile) is there at the next Approve. */
  reason: string; onReason: (reason: string) => void;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const setReason = onReason;
  const [tried, setTried] = React.useState(false);
  React.useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal?.(); }, []);
  const N = prepared.number;
  const first = N === 1;
  const given = first ? '' : reason;
  const problem = reasonProblem(N, given);
  const lines = changeLines(prepared.changes);
  const countsLine = approvalCountsLine(prepared.counts);
  const answeredLine = answeredSinceLine(prepared.answered);
  // "Keep it as it reads now" from version 2 on (pull request 4): the same window, saying what is kept and whose approval it records.
  const keep = prepared.mode === 'keep' ? prepared.approved : undefined;
  const title = keep ? keepTitle(N) : `Approve version ${N}`;
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="approve-h" data-testid="approve-dialog"
      className="w-[min(40rem,calc(100vw-2rem))] rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-[#001B2F]/70">
      <form className="max-h-[calc(100vh-2rem)] overflow-y-auto p-6" onSubmit={e => { e.preventDefault(); setTried(true); if (!problem) onApprove(given); }}>
        <div className="flex items-start justify-between gap-4">
          <h2 id="approve-h" className="font-display text-2xl font-semibold tracking-tight">{title}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        <p className="mt-2 text-sm leading-6 text-slate-600" data-testid="approve-intro">{keep
          ? keepIntro(N, keep.revNo, longDate(keep.approvedAt), keep.approverName ?? UNNAMED_APPROVER)
          : `Approving keeps every document of this process exactly as it reads now, as version ${N}.${first ? '' : ` Approved version ${N - 1} stays as it was.`}`}</p>
        {!first && <section className="mt-4" aria-labelledby="approve-changes-h">
          <h3 id="approve-changes-h" className="text-sm font-semibold text-slate-900">What changed since approved version {N - 1}</h3>
          {lines.length
            ? <ul className="mt-2 space-y-1.5 text-sm leading-6 text-slate-700" data-testid="approve-changes">{lines.map((l, i) => <li key={i} className="rounded-lg bg-slate-50 px-3 py-1.5">{l}</li>)}</ul>
            : <p className="mt-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm text-slate-700" data-testid="approve-changes">No section reads differently. Saved changes were undone or change nothing in the documents.</p>}
        </section>}
        {/* Conflicts nobody has settled: named here, kept in the evidence pack, and no reason to refuse. */}
        {prepared.conflicts.length > 0 && <section className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-amber-950 ring-1 ring-inset ring-amber-200" aria-labelledby="approve-conflicts-h" data-testid="approve-conflicts">
          <h3 id="approve-conflicts-h" className="text-sm font-semibold">{CONFLICT_WORDS.heading(prepared.conflicts.length)}</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-6">{prepared.conflicts.map(c => <li key={c.id}>{plainConflictSummary(c, sourceTitle)}</li>)}</ul>
          <p className="mt-1.5 text-sm leading-6">{CONFLICT_WORDS.explain(prepared.conflicts.length, Boolean(keep))}</p>
        </section>}
        {/* The two numbers (part L, pull request 5): open questions that could still change what is approved. */}
        {!first && countsLine && <p className={cx('mt-4 rounded-lg px-3 py-1.5 text-sm', prepared.counts?.open ? 'bg-amber-50 text-amber-950 ring-1 ring-inset ring-amber-200' : 'bg-slate-50 text-slate-700')} data-testid="approve-counts">{countsLine}</p>}
        {/* Questions answered since the version before, and how many the AI read (3.4). */}
        {answeredLine && <p className="mt-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm text-slate-700" data-testid="approve-answered">{answeredLine}{evidenceHref && prepared.answered?.answered ? <> <a href={evidenceHref} target="_blank" rel="noopener" className="font-semibold text-[#002C4B] underline underline-offset-2">{answeredLinkWords(prepared.answered)}</a></> : null}</p>}
        {!first && <>
        <label className="mt-5 block text-sm font-semibold text-slate-900" htmlFor="approve-reason">{REASON_LABEL}</label>
        <p className="text-xs text-slate-500" id="approve-reason-help">{reasonHelp(N)}</p>
        <textarea id="approve-reason" name="reason" rows={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} aria-describedby="approve-reason-help" aria-invalid={(tried || Boolean(reason.trim())) && Boolean(problem) || undefined}
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-6 focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/20" data-testid="approve-reason" />
        {(tried || reason.trim()) && problem && <p role="alert" className="mt-1 text-sm font-medium text-red-700" data-testid="approve-problem">{problem}</p>}
        </>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="approve-error">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>Cancel</Button>
          <Button type="submit" disabled={busy || Boolean(problem)} data-testid="approve-confirm">{busy ? (keep ? 'Keeping…' : 'Approving…') : keep ? `Keep version ${N}` : `Approve version ${N}`}</Button>
        </div>
      </form>
    </dialog>
  );
}
