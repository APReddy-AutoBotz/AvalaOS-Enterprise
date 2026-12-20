// The portfolio: every assessed process in a workspace side by side, in the order to take them.
import { NOT_ASSESSED, whatFollows } from '../../domain/plan/purpose.ts';
import { durationText, effortOf, effortTotals, NOT_RECORDED, readyDocuments, type EffortTotals } from '../../domain/work/effort.ts';
import { deliveryPlan } from '../../domain/plan/delivery.ts';
import { questionPlan, sharedLookOf } from '../process/sourceLook.ts';
import React from 'react';
import type { JourneyStore, ProcessListRead, ProcessRow } from '../store/types.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import type { Decisions } from '../../domain/assess/decisions.ts';
import type { SharedLook } from '../../domain/assistant/sharedLook.ts';
import { loadProcessFacts, loadWorkspaceFacts, sharedFrom, versionRows } from '../processFacts.ts';
import { portfolioCsv, portfolioFileName, PORTFOLIO_CSV_WORDS, type PortfolioCsvRow } from '../../domain/assess/portfolioCsv.ts';
import type { Nav } from '../JourneyApp.tsx';
import { assessProcess } from '../../domain/assess/process.ts';
import { buildPortfolio, hoursFigure, type Portfolio as PortfolioData, type PortfolioRow } from '../../domain/assess/portfolio.ts';
import { QUADRANT, type Quadrant } from '../../domain/assess/priority.ts';
import type { AssessmentSettings } from '../../domain/assess/settings.ts';
import { APPROACH_LABEL } from '../../domain/assess/scoring.ts';
import { cx, EmptyState, ErrorNote, troubleOf, Spinner } from '../ui.tsx';

const hrs = (n: number) => Math.round(n).toLocaleString('en');
const mo = (n: number) => `${n.toLocaleString('en', { maximumFractionDigits: 1 })} mo`;
const months = (p: Exclude<PortfolioRow['payback'], 'never' | null>) => (p.worst === null ? `From ${mo(p.best)}` : p.worst === 'never' ? `${mo(p.best)} at best` : p.worst === p.best ? mo(p.best) : `${mo(p.best)} – ${mo(p.worst)}`);
const READY = { ready: ['Ready', 'bg-emerald-100 text-emerald-900'], fix_first: ['Fix first', 'bg-amber-100 text-amber-900'], wait: ['Wait', 'bg-rose-100 text-rose-900'] } as const;
const QUAD_TONE: Record<Quadrant, string> = { quick_win: 'bg-[#002C4B] text-white', major_project: 'bg-sky-100 text-sky-900', fill_in: 'bg-slate-100 text-slate-700', not_now: 'bg-slate-100 text-slate-500' };

function Chart({ rows, settings }: { rows: PortfolioRow[]; settings: AssessmentSettings }) {
  const PRIORITY = { valueHoursPerYear: settings.valueHoursPerYear, ease: settings.easeLine };
  const plotted = rows.filter(r => r.hours !== null && r.ease !== null);
  const W = 640, H = 340, L = 56, R = 16, T = 16, B = 40;
  const top = Math.max(PRIORITY.valueHoursPerYear * 2, ...plotted.map(r => r.hours!)) * 1.1;
  // Easier builds sit on the left, so quick wins are top left, as in the priority card of a process.
  const x = (ease: number) => L + ((100 - ease) / 100) * (W - L - R);
  const y = (hours: number) => T + (1 - hours / top) * (H - T - B);
  const corner = (q: Quadrant, cx0: number, cy0: number, anchor: 'start' | 'end') => <text x={cx0} y={cy0} textAnchor={anchor} className="fill-slate-400 text-[11px] font-semibold">{QUADRANT[q].label}</text>;
  return (
    <figure className="rounded-xl border border-slate-200 bg-white p-5" data-testid="portfolio-chart">
      <figcaption className="text-xs font-semibold text-slate-500">Value against ease of implementation</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label="Processes placed by hours a year and ease of implementation">
        <rect x={L} y={T} width={x(PRIORITY.ease) - L} height={y(PRIORITY.valueHoursPerYear) - T} className="fill-[#FFBC03]/10" />
        <line x1={x(PRIORITY.ease)} x2={x(PRIORITY.ease)} y1={T} y2={H - B} className="stroke-slate-300" strokeDasharray="4 4" />
        <line x1={L} x2={W - R} y1={y(PRIORITY.valueHoursPerYear)} y2={y(PRIORITY.valueHoursPerYear)} className="stroke-slate-300" strokeDasharray="4 4" />
        <rect x={L} y={T} width={W - L - R} height={H - T - B} className="fill-none stroke-slate-200" />
        {corner('quick_win', L + 8, T + 16, 'start')}{corner('major_project', W - R - 8, T + 16, 'end')}
        {corner('fill_in', L + 8, H - B - 8, 'start')}{corner('not_now', W - R - 8, H - B - 8, 'end')}
        <text x={L - 8} y={y(PRIORITY.valueHoursPerYear) + 4} textAnchor="end" className="fill-slate-500 text-[10px]">{hrs(PRIORITY.valueHoursPerYear)} h</text>
        <text x={L - 8} y={T + 10} textAnchor="end" className="fill-slate-500 text-[10px]">{hrs(top)} h</text>
        <text x={L} y={H - 12} className="fill-slate-500 text-[11px]">← Easier to build</text>
        <text x={W - R} y={H - 12} textAnchor="end" className="fill-slate-500 text-[11px]">Harder to build →</text>
        {plotted.map(r => (
          <g key={r.id} transform={`translate(${x(r.ease!)}, ${y(r.hours!)})`}>
            <title>{`${r.name}: ${hoursFigure(r)!.replace(/^Up to /, 'up to ')} hours a year, ease ${r.ease}`}</title>
            <circle r={12} className={r.exact ? 'fill-[#002C4B]' : 'fill-white stroke-[#002C4B]'} strokeWidth={2} strokeDasharray={r.exact ? undefined : '3 2'} />
            <text textAnchor="middle" y={4} className={cx('text-[11px] font-semibold', r.exact ? 'fill-white' : 'fill-[#002C4B]')}>{r.rank}</text>
          </g>
        ))}
      </svg>
      <p className="mt-1 text-xs leading-5 text-slate-500">Numbers are the rank in the table. A dashed circle is an upper bound on the value, not yet a calculated figure.{plotted.length < rows.length ? ` ${rows.length - plotted.length} ${rows.length - plotted.length === 1 ? 'process is' : 'processes are'} not on the chart because the value is not known yet.` : ''}</p>
    </figure>
  );
}

/** What one process's place in the Portfolio is made of: its reads, one at a time or in one (`listProcessFacts`). */
interface PortfolioRead {
  /** The latest revision's model, whatever its state. */
  model: ProcessModel | null;
  decisions: Decisions | null;
  edits: { origin: string; summary: string; createdAt: string }[];
  firstRevisionAt: string | null;
  sources: { key: string; createdAt: string }[];
  shared: SharedLook;
}

/** The one read's part the Portfolio uses (its first edits give the same effort as History's every edit, `firstEdits`). */
const portfolioRead = (processId: string, r: ProcessListRead): PortfolioRead => ({
  model: r.latestModel, decisions: r.decisions, edits: r.firstEdits, firstRevisionAt: r.revisions.map(x => x.createdAt).sort()[0] ?? null, sources: r.sources, shared: sharedFrom(processId, r.look),
});

/** One process's place in the Portfolio, from its reads; null with no model. */
function portfolioItem(p: ProcessRow, settings: AssessmentSettings, r: PortfolioRead) {
  const model = r.model;
  if (!model) return null;
  const decisions = r.decisions;
  const assessment = assessProcess(model, { settings, decisions });
  const qp = model.steps.length ? questionPlan(p.id, model, undefined, r.shared.look, r.shared.dismissed).plan : null;
  const effort = effortOf({
    sources: r.sources, edits: r.edits, firstRevisionAt: r.firstRevisionAt, model,
    plan: qp ? { now: qp.now.length, found: qp.found.length, wait: qp.wait.length, deferred: qp.deferred.length } : undefined, documents: readyDocuments(deliveryPlan(model, assessment).docs),
  });
  // A process documented as it is has no place in the ranking; its effort still counts (domain/plan/purpose.ts).
  return { id: p.id, name: p.name, assessment, rate: decisions?.rate ?? null, costs: decisions?.costs ?? null, effort, assessed: whatFollows(model).assessed, decided: whatFollows(model).purpose === 'decided', owner: model.meta.owner?.value ?? null };
}

export function Portfolio({ store, nav, processes, workspaceId }: { store: JourneyStore; nav: Nav; processes: ProcessRow[]; workspaceId: string }) {
  const [data, setData] = React.useState<PortfolioData | null>(null);
  const [settings, setSettings] = React.useState<AssessmentSettings | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [totals, setTotals] = React.useState<EffortTotals | null>(null);
  const [notAssessed, setNotAssessed] = React.useState<string[]>([]);
  const [decided, setDecided] = React.useState<string[]>([]);
  const [owners, setOwners] = React.useState<Map<string, string | null>>(new Map());
  const [csvBusy, setCsvBusy] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    store.getSettings(workspaceId).then(async rec => {
    if (live) setSettings(rec.settings);
    // Every process in one read where the database has it (block 2 of 12 to 13 December 2026), else one at a time.
    const all = processes.length ? await store.listProcessFacts(workspaceId).catch(() => null) : null;
    return Promise.all(processes.map(async p => {
      const one = all?.get(p.id);
      if (one) return portfolioItem(p, rec.settings, portfolioRead(p.id, one));
      const rev = (await store.listRevisions(p.id))[0];
      const model = rev ? await store.getModel(rev.id) : null;
      if (!model) return null;
      const decisions = await store.getAssessmentDecisions(p.id).catch(() => null);
      // Effort so far (part H), from what is recorded for the process.
      const [history, sources] = await Promise.all([store.history(p.id).catch(() => ({ revisions: [], edits: [] })), store.listSources(p.id).catch(() => [])]);
      const shared = await sharedLookOf(store, p.id);
      return portfolioItem(p, rec.settings, { model, decisions, edits: history.edits, firstRevisionAt: history.revisions.map(r => r.createdAt).sort()[0] ?? null, sources: sources.map(s => ({ key: s.key, createdAt: s.createdAt })), shared });
    }));
    }).then(items => {
      const kept = items.filter((i): i is NonNullable<typeof i> => i !== null);
      if (live) { setData(buildPortfolio(kept.filter(i => i.assessed))); setTotals(effortTotals(kept.map(i => i.effort))); setNotAssessed(kept.filter(i => !i.assessed && !i.decided).map(i => i.name)); setDecided(kept.filter(i => i.decided).map(i => i.name)); setOwners(new Map(kept.map(i => [i.id, i.owner]))); }
    }).catch(e => { if (live) setError(troubleOf(e)); });
    return () => { live = false; };
  }, [store, processes, workspaceId]);

  if (error) return <ErrorNote message={error} />;
  if (!data || !settings) return <Spinner label="Assessing the processes" />;
  const asIsLine = (notAssessed.length > 0 || decided.length > 0) && <div className="space-y-2">{decided.length > 0 && <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200" data-testid="portfolio-decided">With the approach decided by a person, so not in this comparison: {decided.join(', ')}.</p>}{notAssessed.length > 0 && <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200" data-testid="portfolio-not-assessed">{NOT_ASSESSED}, so not in this comparison: {notAssessed.join(', ')}.</p>}</div>;
  if (data.assessed === 0) return <div className="space-y-4">{asIsLine}<EmptyState title="Nothing to compare yet">A process appears here once it has steps to assess. Open a process and add its sources, or assess it as one step from the Inputs tab.</EmptyState></div>;
  const name = (id: string) => data.rows.find(r => r.id === id)?.name ?? id;
  /**
   * "Download (CSV)" (night plan 3 of 13 December 2026, kept open for the owner): every process as the Portfolio and
   * the lists show it, the assessed ones in the ranking's order first. Status and questions come from the lists' own
   * facts, so the file says what Processes and My work say.
   */
  const downloadCsv = async () => {
    setCsvBusy(true);
    try {
      const versions = await versionRows(store, workspaceId);
      const facts = (await loadWorkspaceFacts(store, workspaceId, processes, settings, versions)) ?? await Promise.all(processes.map(p => loadProcessFacts(store, p, settings, versions.get(p.id))));
      const byId = new Map(facts.map(f => [f.id, f]));
      const ranked = data.rows.map(r => r.id);
      const order = [...ranked, ...processes.map(p => p.id).filter(id => !ranked.includes(id))];
      const rows: PortfolioCsvRow[] = order.map(id => {
        const f = byId.get(id)!, r = data.rows.find(x => x.id === id);
        const asIs = f.purpose === 'as_is';
        const decidedHere = f.purpose === 'decided';
        return {
          rank: r?.rank ?? null, name: f.name,
          stage: r ? PORTFOLIO_CSV_WORDS.inComparison : decidedHere ? PORTFOLIO_CSV_WORDS.decided : asIs ? PORTFOLIO_CSV_WORDS.asIs : PORTFOLIO_CSV_WORDS.noSteps,
          status: f.statusLabel,
          recommendation: r ? (r.lead ? APPROACH_LABEL[r.lead] : 'Keep with people for now') : f.decidedLine ?? (asIs ? NOT_ASSESSED : ''),
          stepsThatFit: r ? `${Math.round(r.fit * 100)}%` : '',
          hours: r ? hoursFigure(r) ?? 'Not known' : '',
          owner: owners.get(id) ?? '',
          questionsNow: f.questions?.now ?? null, answersToConfirm: f.questions?.found ?? null, canWait: f.questions?.wait ?? null,
          approvedVersion: versions.get(id)?.latest ? `Version ${versions.get(id)!.latest!.number}` : '',
        };
      });
      const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([portfolioCsv(rows)], { type: 'text/csv;charset=utf-8' }));
      a.download = portfolioFileName(day);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { setError(troubleOf(e)); } finally { setCsvBusy(false); }
  };
  const open = (id: string) => nav.go({ page: 'process', processId: id, stage: 'assessment' });

  return (
    <div className="space-y-5" data-testid="portfolio">
      {asIsLine}
      <div className="grid gap-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Chart rows={data.rows} settings={settings} />
        <div className="space-y-4">
          <div className="rounded-xl bg-[#002C4B] p-6 text-white shadow-sm">
            <p className="text-xs font-semibold text-[#FFBC03]">Across {data.assessed} {data.assessed === 1 ? 'process' : 'processes'}</p>
            <p className="mt-2 font-display text-3xl font-semibold">{data.totalHours > 0 ? `Up to ${hrs(data.totalHours)}` : 'Not known yet'}</p>
            <p className="mt-1 text-sm text-slate-200">{data.totalHours > 0 ? `hands-on hours a year automation could take, about ${(data.totalHours / settings.hoursPerFte).toFixed(1)} full-time people.` : 'Add volume and time to the processes to see the hours.'}</p>
          </div>
          {data.pareto.ids.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5" data-testid="portfolio-pareto">
              <p className="text-xs font-semibold text-slate-500">Where most of the value is</p>
              <p className="mt-2 text-sm leading-6 text-slate-700"><span className="font-semibold text-slate-900">{data.pareto.ids.length} of {data.pareto.of} processes</span> {data.pareto.ids.length === 1 ? 'carries' : 'carry'} {Math.round(data.pareto.share * 100)}% of those hours.</p>
              <ul className="mt-2 flex flex-wrap gap-1.5">{data.pareto.ids.map(id => <li key={id}><button type="button" onClick={() => open(id)} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-200">{name(id)}</button></li>)}</ul>
            </div>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[960px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
            <tr>{['#', 'Process', 'Recommended approach', 'Steps that fit', 'Ease', 'Hours a year', 'Payback', 'Priority', 'Readiness', 'Inputs known'].map(h => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.rows.map(r => (
              <tr key={r.id} data-testid="portfolio-row" className="cursor-pointer hover:bg-slate-50" onClick={() => open(r.id)}>
                <td className="px-4 py-3 text-xs tabular-nums text-slate-500">{r.rank}</td>
                <td className="px-4 py-3"><button type="button" className="text-left font-medium text-slate-900 hover:underline">{r.name}</button></td>
                <td className="px-4 py-3 text-slate-700">{r.lead ? APPROACH_LABEL[r.lead] : 'Keep with people for now'}</td>
                <td className="px-4 py-3 tabular-nums text-slate-700">{Math.round(r.fit * 100)}%</td>
                <td className="px-4 py-3 tabular-nums text-slate-700">{r.ease ?? '–'}</td>
                <td className="px-4 py-3 tabular-nums text-slate-700">{r.hours === null ? <span className="text-slate-500">Not known</span> : hoursFigure(r)}</td>
                <td className="px-4 py-3 tabular-nums text-slate-700" data-testid="portfolio-payback">{r.payback === 'never' ? 'No payback' : r.payback ? <>{months(r.payback)}{r.payback.provisional && <span className="block text-xs text-slate-500" title="The running cost a year is not entered; it counts as nothing.">Provisional</span>}</> : <span className="text-slate-500">No costs</span>}</td>
                <td className="px-4 py-3">{r.quadrant ? <span className={cx('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', QUAD_TONE[r.quadrant])}>{QUADRANT[r.quadrant].label}</span> : <span className="text-xs text-slate-500">{r.possible.length > 0 && r.possible.length < 4 ? r.possible.map(q => QUADRANT[q].label).join(' or ') : 'Not placed yet'}</span>}</td>
                <td className="px-4 py-3"><span className={cx('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', READY[r.readiness][1])}>{READY[r.readiness][0]}</span></td>
                <td className="px-4 py-3 tabular-nums text-slate-700">{Math.round(r.inputsKnown * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totals && totals.processes > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5" aria-label="Effort across the processes" data-testid="portfolio-effort">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-slate-900">Effort across {totals.processes} {totals.processes === 1 ? 'process' : 'processes'}</h3>
            <p className="text-xs text-slate-600">Counted from what is recorded for each process. Nothing is estimated.</p>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Middle time to a first draft', totals.medianMinutesToDraft !== null ? durationText(totals.medianMinutesToDraft) : NOT_RECORDED],
              ['With a first draft', `${totals.withDraft} of ${totals.processes}`],
              ['Questions so far', String(totals.raised)],
              ['Answered from the sources', String(totals.answeredFromSources)],
              ['Answered by people', String(totals.answeredByPeople)],
              ['Open questions left', String(totals.stillOpen)],
            ].map(([k, v]) => <div key={k} className="bg-white px-4 py-3"><dt className="text-xs text-slate-600">{k}</dt><dd className="mt-1 font-display text-lg font-semibold text-[#002C4B]">{v}</dd></div>)}
          </dl>
          <p className="mt-2 text-xs text-slate-600">{totals.documents} {totals.documents === 1 ? 'document' : 'documents'} ready across the processes, as their delivery plans name them.</p>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs leading-5 text-slate-500">Ordered by priority, then by hours. Each row is that process's own assessment; open it to see the reasons or to complete its inputs.</p>
        <button type="button" onClick={downloadCsv} disabled={csvBusy} title={PORTFOLIO_CSV_WORDS.title} data-testid="portfolio-csv"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">{PORTFOLIO_CSV_WORDS.button}</button>
      </div>
    </div>
  );
}
