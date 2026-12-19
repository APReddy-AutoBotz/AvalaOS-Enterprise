// Settings → AI, for an admin: the workspace's AI use by month, by person, by kind of work and by process, what is left
// of this month's allowance, and the use as a spreadsheet (the first chat's night of 12 to 13 December 2026; kept open
// for the owner). Read-only. Rules and words in domain/ai/useReport.ts; the months are summed by the database
// (migration ai_use_report), and until that is applied this month is read as "AI use this month" reads it.
import React from 'react';
import type { JourneyStore, Member, Workspace, AiUsage } from '../store/types.ts';
import {
  byMonth, byPerson, byProcess, byWork, csvFileName, firstMonth, KEY_WORDS, MONEY_NOTE, monthKey, monthWords, personWords, PROCESS_NOTE,
  readingsCsv, useCsv, type Tally, type UseReport,
} from '../../domain/ai/useReport.ts';
import { tokenWords } from '../../domain/ai/usage.ts';
import { Button, CARD, cx, ErrorNote, Spinner, troubleOf } from '../ui.tsx';

/** Twelve months by default: this month and the eleven before it. */
const MONTHS_SHOWN = 12;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const requests = (n: number) => `${n} ${n === 1 ? 'request' : 'requests'}`;
const startsAgain = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export function AiUseReport({ store, workspace }: { store: JourneyStore; workspace: Workspace }) {
  const [data, setData] = React.useState<{ report: UseReport; members: Member[]; allowance: AiUsage['allowance'] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [month, setMonth] = React.useState<string | null>(null);
  const now = React.useMemo(() => new Date(), []);

  const isAdmin = workspace.role === 'admin';
  React.useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    Promise.all([
      store.getAiUseReport(workspace.id, firstMonth(now, MONTHS_SHOWN - 1)),
      store.listMembers(workspace.id).catch(() => [] as Member[]),
      store.getAiAllowance(workspace.id).catch(() => null),
    ]).then(([report, members, allowance]) => { if (live) setData({ report, members, allowance }); })
      .catch(e => { if (live) setError(troubleOf(e)); });
    return () => { live = false; };
  }, [store, workspace.id, now, isAdmin]);

  if (!isAdmin) return null;
  return (
    <section className={cx(CARD, 'p-6')} data-testid="ai-use-report" aria-labelledby="ai-use-report-title">
      <h2 id="ai-use-report-title" className="font-display text-lg font-semibold text-slate-900">AI use by month</h2>
      <p className="mt-1 text-sm text-slate-600">For admins: who used the AI in {workspace.name}, for what, and on which processes, month by month.</p>
      {error ? <ErrorNote message={error} /> : !data ? <Spinner /> : <Body data={data} month={month} setMonth={setMonth} workspace={workspace} now={now} />}
    </section>
  );
}

function Body({ data, month, setMonth, workspace, now }: {
  data: { report: UseReport; members: Member[]; allowance: AiUsage['allowance'] }; month: string | null; setMonth: (m: string | null) => void; workspace: Workspace; now: Date;
}) {
  const { report, members, allowance } = data;
  const names = new Map(members.map(m => [m.userId, m.name]));
  const months = byMonth(report, now);
  const people = byPerson(report, month);
  const work = byWork(report, month);
  const processes = byProcess(report, month);
  const span = month ? monthWords(month) : report.thisMonthOnly ? monthWords(monthKey(now)) : `the ${months.length} months from ${monthWords(report.from)}`;

  return (
    <div className="mt-4 space-y-6 text-sm leading-6 text-slate-700">
      {report.thisMonthOnly && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" data-testid="ai-use-report-this-month-only">
          Only this month can be shown for now: earlier months need an update to Avala OS's database, which is on its way.
          {report.partial ? ' This month has more requests than are read at once, so the figures cover the most recent ones.' : ''}
        </p>
      )}

      <Left allowance={allowance} now={now} workspace={workspace} />

      <div>
        <h3 className="text-sm font-semibold text-slate-900">Month by month</h3>
        <table className="mt-2 w-full text-left text-sm" data-testid="ai-use-by-month">
          <thead className="text-xs text-slate-500">
            <tr><th className="py-1 font-medium">Month</th><th className="py-1 text-right font-medium">Tokens</th><th className="py-1 text-right font-medium">Requests</th>
              <th className="py-1 text-right font-medium">Did not complete</th><th className="py-1 text-right font-medium">On {KEY_WORDS.platform}</th><th className="py-1 text-right font-medium">On {KEY_WORDS.workspace.toLowerCase()}</th></tr>
          </thead>
          <tbody>
            {(report.thisMonthOnly ? months.slice(0, 1) : months).map(m => (
              <tr key={m.month} className="border-t border-slate-100">
                <th scope="row" className="py-1 font-normal">
                  <button type="button" className={cx('hover:underline', month === m.month && 'font-semibold text-[#002C4B]')} aria-pressed={month === m.month}
                    onClick={() => setMonth(month === m.month ? null : m.month)}>{monthWords(m.month)}</button>
                </th>
                <td className="py-1 text-right">{tokenWords(m.tokens)}</td><td className="py-1 text-right">{m.calls}</td><td className="py-1 text-right">{m.failed}</td>
                <td className="py-1 text-right">{tokenWords(m.platform)}</td><td className="py-1 text-right">{tokenWords(m.own)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-slate-500">Choose a month to see only that month below.{month ? ' ' : ''}{month && <button type="button" className="font-semibold text-[#002C4B] hover:underline" onClick={() => setMonth(null)}>Show every month</button>}</p>
      </div>

      <p className="font-semibold text-slate-900" data-testid="ai-use-report-span">Below: {span}</p>
      <Rows testId="ai-use-by-person" title="By person" rows={people.map(p => ({ key: p.userId ?? '-', label: personWords(p.userId, names), t: p }))} />
      <Rows testId="ai-use-by-work" title="By kind of work" rows={work.map(w => ({ key: w.work, label: w.work, t: w }))} />
      <div>
        <Rows testId="ai-use-by-process" title="Reading the sources, by process" rows={processes.map(p => ({ key: p.processId, label: p.process, t: p, unit: 'reading' }))} />
        <p className="mt-1 text-xs text-slate-500">{PROCESS_NOTE}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => download(csvFileName(workspace.name, 'AI use', report, now), useCsv(report, names))}>Download AI use (CSV)</Button>
        <Button variant="secondary" onClick={() => download(csvFileName(workspace.name, 'Readings by process', report, now), readingsCsv(report))}>Download readings by process (CSV)</Button>
      </div>
      <p className="text-xs text-slate-500">
        The downloads cover {report.thisMonthOnly ? 'this month' : `every month from ${monthWords(report.from)}`}, with people by name, never by email address. {MONEY_NOTE} Months run from the 1st in UTC.
      </p>
    </div>
  );
}

function Left({ allowance, now, workspace }: { allowance: AiUsage['allowance']; now: Date; workspace: Workspace }) {
  const line = !allowance ? 'What is left of this month\'s allowance could not be read just now.'
    : allowance.source === 'workspace' ? `${workspace.name} runs on its own AI key, so Avala OS's monthly allowance does not apply.`
      : allowance.budget === null ? `${workspace.name} has no monthly allowance limit set.`
        : `Left this month: ${tokenWords(Math.max(0, allowance.budget - (allowance.used ?? 0)))} of ${tokenWords(allowance.budget)} tokens. It starts again on ${startsAgain(now)}.`;
  return <p data-testid="ai-use-report-left">{line}</p>;
}

function Rows({ testId, title, rows }: { testId: string; title: string; rows: { key: string; label: string; t: Tally; unit?: string }[] }) {
  return (
    <div data-testid={testId}>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {rows.length === 0 ? <p className="mt-1 text-slate-500">Nothing recorded.</p> : (
        <ul className="mt-2 space-y-1">
          {rows.map(r => (
            <li key={r.key} className="flex justify-between gap-3">
              <span>{r.label}</span>
              <span className="text-slate-500">{tokenWords(r.t.tokens)} tokens · {r.unit ? `${r.t.calls} ${r.t.calls === 1 ? r.unit : `${r.unit}s`}` : requests(r.t.calls)}{r.t.failed ? ` · ${r.t.failed} did not complete` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
