// Under the sprint bar: how the shown sprint's work flowed, its burndown by day and its cycle time (first chat,
// round 2 of 11 December 2026, block 4). Rules in domain/workitems/flow.ts. It reads the history of the board's
// items only when a person opens it, a few at a time, because work that left the sprint (unfinished work moved out
// when it was completed) is found only in the history. Screens only: no database change, no server function.
import React from 'react';
import type { JourneyStore } from '../store/types.ts';
import type { WorkItem } from '../../domain/workitems/board.ts';
import type { Sprint } from '../../domain/workitems/sprints.ts';
import { BURNDOWN_MAX_DAYS, burndown, cycleLines, sprintCycleTime, type Burndown, type BurndownPoint, type ItemFlow } from '../../domain/workitems/flow.ts';
import { Button } from '../ui.tsx';
import { KINDS_TODAY_LINE, ownColumns, useBoardColumns } from './BoardColumns.tsx';

const AT_ONCE = 6;
const INK = '#002C4B';
const GUIDE = '#64748B';

const NONE_WORDS: Record<'not_started' | 'no_start_date' | 'too_long', string> = {
  not_started: 'The burndown starts when the sprint starts.',
  no_start_date: 'This sprint has no start, so there is no burndown.',
  too_long: `This sprint runs longer than ${BURNDOWN_MAX_DAYS} days, so its burndown is not drawn.`,
};

const shortDay = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const pointName = (p: BurndownPoint) => (p.label === 'Start' ? `Start, ${shortDay(p.date)}` : p.label === 'Now' ? 'Now' : p.label === 'Completed' ? `Completed, ${shortDay(p.date)}` : shortDay(p.date));

async function readFlows(store: JourneyStore, items: WorkItem[], onRead: (n: number) => void): Promise<ItemFlow[]> {
  const out: ItemFlow[] = new Array(items.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      let events: ItemFlow['events'] = null;
      try { events = await store.listItemHistory(item.id); } catch { events = null; }
      out[i] = { item: { id: item.id, status: item.status, sprintId: item.sprintId ?? null }, events };
      onRead(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
  return out;
}

export function SprintFlow({ store, sprint, items }: { store: JourneyStore; sprint: Sprint; items: WorkItem[] }) {
  const cols = useBoardColumns();
  const [flows, setFlows] = React.useState<ItemFlow[] | null>(null);
  const [reading, setReading] = React.useState<number | null>(null);
  const titleId = `sprint-flow-${sprint.id}`;

  const open = async () => {
    setReading(0);
    const read = await readFlows(store, items, setReading);
    setFlows(read);
    setReading(null);
  };

  if (!flows) {
    return (
      <section className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200" aria-labelledby={titleId} data-testid="sprint-flow">
        <h2 id={titleId} className="sr-only">Burndown and cycle time</h2>
        {reading === null
          ? <Button variant="ghost" onClick={open} data-testid="sprint-flow-open">Show the burndown and cycle time</Button>
          : <p role="status" className="text-sm text-slate-600">Reading the board's history ({reading} of {items.length} items)…</p>}
      </section>
    );
  }

  const b = burndown(sprint, flows, new Date().toISOString(), cols);
  const cycle = sprintCycleTime(sprint, flows, cols);
  return (
    <section className="space-y-4 rounded-xl bg-white px-4 py-4 ring-1 ring-slate-200" aria-labelledby={titleId} data-testid="sprint-flow">
      <h2 id={titleId} className="font-display text-base font-semibold text-slate-900">Burndown and cycle time</h2>
      {b.kind === 'none'
        ? <p className="text-sm text-slate-600" data-testid="burndown-none">{NONE_WORDS[b.why]}</p>
        : <BurndownChart sprint={sprint} b={b} />}
      <div className="space-y-1 text-sm leading-6 text-slate-700" data-testid="cycle-time">
        {cycleLines(cycle).map(line => <p key={line}>{line}</p>)}
      </div>
      {ownColumns(cols) && <p className="text-xs leading-5 text-slate-500" data-testid="kinds-today">{KINDS_TODAY_LINE}</p>}
    </section>
  );
}

function BurndownChart({ sprint, b }: { sprint: Sprint; b: Extract<Burndown, { kind: 'drawn' }> }) {
  const W = 600, H = 220, L = 36, R = 12, T = 12, B = 34;
  const first = b.points[0].date.slice(0, 10);
  const dayIndex = (day: string) => 1 + Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000);
  const guideEnd = b.ideal ? dayIndex(b.ideal.to) : 0;
  const slots = Math.max(b.points.length - 1, guideEnd, 1);
  const top = Math.max(1, ...b.points.map(p => p.inSprint), b.ideal?.from ?? 0);
  const x = (i: number) => L + (i / slots) * (W - L - R);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const path = b.points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.left).toFixed(1)}`).join(' ');
  const last = b.points[b.points.length - 1];
  const summary = `Work left in ${sprint.name}: ${b.points[0].left} of ${b.points[0].inSprint} at the start, ${last.left} of ${last.inSprint} ${last.label === 'Now' ? 'now' : last.label === 'Completed' ? 'when it was completed' : `on ${shortDay(last.date)}`}.`;
  return (
    <figure className="space-y-2" data-testid="burndown">
      <figcaption className="text-sm font-semibold text-slate-900">Work left in {sprint.name}, by day</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={summary}>
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#CBD5E1" strokeWidth="1" />
        <line x1={L} x2={W - R} y1={y(top)} y2={y(top)} stroke="#E2E8F0" strokeWidth="1" />
        <text x={L - 6} y={y(0) + 4} textAnchor="end" fontSize="12" fill="#475569">0</text>
        <text x={L - 6} y={y(top) + 4} textAnchor="end" fontSize="12" fill="#475569">{top}</text>
        {b.ideal && <line x1={x(0)} y1={y(b.ideal.from)} x2={x(guideEnd)} y2={y(0)} stroke={GUIDE} strokeWidth="2" strokeDasharray="6 5" />}
        <path d={path} fill="none" stroke={INK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {b.points.map((p, i) => (
          <circle key={p.date} cx={x(i)} cy={y(p.left)} r="4" fill={INK} stroke="#FFFFFF" strokeWidth="2">
            <title>{`${pointName(p)}: ${p.left} of ${p.inSprint} left`}</title>
          </circle>
        ))}
        <text x={x(0)} y={H - 12} fontSize="12" fill="#475569">{shortDay(b.points[0].date)}</text>
        <text x={W - R} y={H - 12} textAnchor="end" fontSize="12" fill="#475569">{b.ideal && guideEnd > b.points.length - 1 ? `Ends ${shortDay(b.ideal.to)}` : pointName(last)}</text>
      </svg>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-0.5 w-5" style={{ background: INK }} />Work left (items not done)</span>
        {b.ideal && <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: GUIDE }} />Even pace to none left by the end date</span>}
      </div>
      <p className="text-xs text-slate-500">Counted in items, not estimates. Each day ends at midnight UTC.{b.notRead ? ` ${b.notRead} ${b.notRead === 1 ? 'item is' : 'items are'} left out: ${b.notRead === 1 ? 'its' : 'their'} history could not be read.` : ''}</p>
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-700">The numbers</summary>
        <table className="mt-2 w-full max-w-md text-left text-sm" data-testid="burndown-table">
          <thead><tr className="text-slate-500"><th scope="col" className="py-1 font-medium">Day</th><th scope="col" className="py-1 font-medium">In the sprint</th><th scope="col" className="py-1 font-medium">Left</th></tr></thead>
          <tbody>
            {b.points.map(p => <tr key={p.date} className="border-t border-slate-100"><td className="py-1">{pointName(p)}</td><td className="py-1 tabular-nums">{p.inSprint}</td><td className="py-1 tabular-nums">{p.left}</td></tr>)}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
