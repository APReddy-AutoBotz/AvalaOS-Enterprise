// The portfolio: every assessed process side by side, in the order to take them. Derived from each
// process's own assessment; nothing is typed in here and no AI ranks anything.
import { apiHeldText, type ProcessAssessment } from './process.ts';
import { PRIORITY, type Quadrant, type ReadinessState } from './priority.ts';
import type { Approach } from './scoring.ts';
import { paybackOf, paybackShown, type Costs, type PaybackShown } from './payback.ts';

export interface PortfolioRow {
  id: string;
  name: string;
  rank: number;
  lead: Approach | null;
  verdict: string;
  /** Share of steps recommended for automation. */
  fit: number;
  ease: number | null;
  /** Upper end of the hours a year automation could take; null when not known. */
  hours: number | null;
  /** True when the hours are a calculated range, false when only an upper bound. */
  exact: boolean;
  /** The lower end of a calculated range (`exact`), so a list writes the range the Assessment page writes. */
  low?: number | null;
  quadrant: Quadrant | null;
  possible: Quadrant[];
  readiness: ReadinessState;
  inputsKnown: number;
  /**
   * Months to pay back the build, at best and at worst, provisional while the running cost is blank; 'never' when the
   * costs entered leave no savings; null when the build cost or the money is not known (`paybackShown`).
   */
  payback: PaybackShown;
}

export interface Portfolio {
  rows: PortfolioRow[];
  /** Processes with at least one step to assess. */
  assessed: number;
  /** Hours a year across the processes whose value is known (upper ends). */
  totalHours: number;
  /** The fewest processes that carry 80% of those hours, in order; empty when fewer than two have a value. */
  pareto: { ids: string[]; share: number; of: number };
}

/** Quick wins first, then major projects, fill-ins, not-now; processes not yet placed come last. */
export const QUADRANT_ORDER: Quadrant[] = ['quick_win', 'major_project', 'fill_in', 'not_now'];

export function buildPortfolio(items: { id: string; name: string; assessment: ProcessAssessment; rate?: { amount: number; currency: string } | null; costs?: Costs | null }[]): Portfolio {
  const rows = items.filter(i => i.assessment.assessed > 0).map(({ id, name, assessment: a, rate, costs }) => {
    const p = a.priority;
    const pb = paybackOf(p.value, rate ?? null, costs ?? null);
    return {
      id, name, rank: 0, lead: a.lead, verdict: a.verdict, fit: a.automationFit, ease: p.ease?.score ?? null,
      hours: p.value.computable ? p.value.value!.hours[1] : null, low: p.value.computable ? p.value.value!.hours[0] : null, exact: p.value.computable ? p.value.value!.exact : false,
      quadrant: p.placement.placed ? p.placement.quadrant! : null, possible: p.placement.possible,
      readiness: p.readiness.state, inputsKnown: p.inputs.share, payback: paybackShown(pb),
    } as PortfolioRow;
  });
  const place = (r: PortfolioRow) => (r.quadrant ? QUADRANT_ORDER.indexOf(r.quadrant) : QUADRANT_ORDER.length);
  rows.sort((a, b) => place(a) - place(b) || (b.hours ?? -1) - (a.hours ?? -1) || (b.ease ?? -1) - (a.ease ?? -1) || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.rank = i + 1; });

  const valued = rows.filter(r => r.hours !== null && r.hours > 0).sort((a, b) => b.hours! - a.hours!);
  const totalHours = valued.reduce((t, r) => t + r.hours!, 0);
  const ids: string[] = [];
  let sum = 0;
  if (valued.length >= 2) for (const r of valued) { if (sum / totalHours >= PRIORITY.pareto) break; ids.push(r.id); sum += r.hours!; }
  return { rows, assessed: rows.length, totalHours, pareto: { ids, share: totalHours ? sum / totalHours : 0, of: valued.length } };
}

/**
 * What a process's card shows on My work and the Processes page: the lead approach, the hours and how
 * the steps people do today would be done. Null until the process has a step to assess.
 */
export interface ProcessCard {
  lead: Approach | null;
  /** Share of steps recommended for automation. */
  fit: number;
  /** Upper end of the hours a year automation could take; null when not known. */
  hours: number | null;
  exact: boolean;
  /** The lower end of a calculated range (`exact`), so a list writes the range the Assessment page writes. */
  low?: number | null;
  /** Steps people do today; for work not done today, the intended steps. */
  steps: number;
  /** Work not done today (part C): the hours are what it would take by hand. */
  intended: boolean;
  /** Those steps by how they would be done: rules (RPA or an API), AI (assisted or agentic), or kept with people. */
  split: { rules: number; ai: number; people: number };
  /** Steps whose figures the stricter API rule changed (coverage.ts); the card says so. */
  narrowed?: number;
  /** An API-led verdict resting on steps no API is confirmed for yet: the card says so (apiHeldText). */
  apiHeld?: string;
}

export function processCard(a: ProcessAssessment): ProcessCard | null {
  if (a.assessed === 0) return null;
  const v = a.priority.value, c = a.counts;
  return {
    lead: a.lead, fit: a.automationFit, steps: a.assessed, intended: a.intended,
    hours: v.computable ? v.value!.hours[1] : null, low: v.computable ? v.value!.hours[0] : null, exact: v.computable ? v.value!.exact : false,
    split: { rules: c.rpa + c.api, ai: c.ai_assist + c.agent, people: c.human },
    ...(a.coverageNarrowed?.steps ? { narrowed: a.coverageNarrowed.steps } : {}),
    ...(apiHeldText(a, 'card') ? { apiHeld: apiHeldText(a, 'card')! } : {}),
  };
}

/** Across several cards: how many processes are assessed, and the hours a year where the value is known (upper ends). */
export function cardTotals(cards: (ProcessCard | null)[]): { assessed: number; hours: number } {
  const have = cards.filter((c): c is ProcessCard => c !== null);
  return { assessed: have.length, hours: have.reduce((t, c) => t + (c.hours ?? 0), 0) };
}

/**
 * The hours a year as the Assessment page's Value writes them (valueText): a calculated range, or "Up to" its upper
 * end. A list wrote only the upper end of a calculated range, so a card said "6,000" where the page said
 * "4,800–6,000" (overnight plan of 13 December 2026, third chat, block 4). Null when not known.
 */
export function hoursFigure(h: { hours: number | null; low?: number | null; exact: boolean }): string | null {
  if (h.hours === null) return null;
  if (!h.exact) return `Up to ${Math.round(h.hours).toLocaleString('en')}`;
  const fmt = (n: number) => (n >= 100 ? Math.round(n).toLocaleString('en') : n.toFixed(1));
  const low = h.low ?? h.hours;
  return Math.round(low) === Math.round(h.hours) ? fmt(low) : `${fmt(low)}–${fmt(h.hours)}`;
}
