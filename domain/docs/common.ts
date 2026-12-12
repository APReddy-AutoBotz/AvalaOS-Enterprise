// What every document builder reads, and small helpers shared by them.
import type { Fact, Metric, ProcessModel, Step, SystemRef } from '../processModel/types.ts';
import type { ProcessAssessment } from '../assess/process.ts';
import { effectiveApproach, whoChose, type Decisions } from '../assess/decisions.ts';
import { APPROACH_LABEL, type Approach, type StepScore } from '../assess/scoring.ts';
import { orderedSteps, processMetric } from '../processModel/selectors.ts';
import { missing, NOT_PROVIDED, type Cell } from './tree.ts';
import type { Requirement } from '../requirements/register.ts';
import type { MapShape } from '../flowchart/shape.ts';
import { decidedSummary, type DecidedSummary } from '../assess/decided.ts';

export interface DocInput {
  model: ProcessModel;
  assessment: ProcessAssessment;
  decisions: Decisions;
  /** Source keys and titles, for attribution. */
  sources: { key: string; title: string }[];
  /** The requirements register, when loaded (FRD, BRD section on business requirements). */
  requirements?: Requirement[];
  /** The revision the document is built from. */
  revision: { label: string; state: 'working' | 'approved'; date: string };
  /**
   * The shape the maps are drawn in. Unset: the shape in effect for this model (`shapeInEffect`). A
   * comparison with an approved revision passes the current shape to both sides, so the shape alone
   * never makes a section "Changed".
   */
  mapShape?: MapShape;
  /** People's names by user id: who decided an approach for the whole process is named, never by email address. */
  names?: Record<string, string>;
}

/** The approach decided for the whole process, summed up, when there is one (package 9). */
export const decidedIn = (input: DocInput): DecidedSummary | null => decidedSummary(input.model, input.assessment);

/** How many items of the process still come from a typical process and are not confirmed (part I). */
export function typicalLeft(m: ProcessModel): number {
  return [m.steps, m.rules, m.exceptions, m.roles, m.systems, m.gateways, m.events].reduce((n, xs) => n + xs.filter(x => x.status === 'typical').length, 0);
}

/**
 * The document control block every document opens with. While typical items remain it says so, in every
 * format the document is read in, so an approved document never passes a typical process off as the company's own.
 */
export function controlOf(input: DocInput): { key: string; value: string }[] {
  const n = typicalLeft(input.model);
  const rows: [string, string][] = [['Process', input.model.meta.name], ['Revision', input.revision.label], ['Status', input.revision.state === 'approved' ? 'Approved' : 'Working draft'], ['Date', input.revision.date]];
  if (n) rows.push(['Typical content', `${n} ${n === 1 ? 'item comes' : 'items come'} from a typical process and ${n === 1 ? 'is' : 'are'} not confirmed by the company's people. Each is marked "typical, not confirmed" where it appears.`]);
  return rows.map(([key, value]) => ({ key, value }));
}

export const known = <T>(f: Fact<T> | undefined): T | null => (f && f.status !== 'unknown' && f.value !== null ? f.value : null);
/** A fact as a cell: its value with its status, or "Not provided". */
export function factCell<T>(f: Fact<T> | undefined, show: (v: T) => string = v => String(v)): Cell {
  const v = known(f);
  return v === null ? missing() : { text: show(v), status: f!.status };
}
export const names = (ids: string[], list: { id: string; name: string }[]) => ids.map(id => list.find(x => x.id === id)?.name).filter(Boolean).join(', ');
export const stepNumber = (m: ProcessModel) => { const order = orderedSteps(m); return (id: string) => order.findIndex(s => s.id === id) + 1; };
export const sourceList = (refs: { sourceId: string }[]) => [...new Set(refs.map(r => r.sourceId))].join(', ');

export function metricText(x: Metric): string {
  const v = x.value !== null ? x.value.toLocaleString('en') : x.range ? `${x.range[0].toLocaleString('en')} to ${x.range[1].toLocaleString('en')}` : '';
  return `${v} ${x.unit}`.trim();
}
export const metricCell = (m: ProcessModel, kind: Metric['kind']): Cell => {
  const x = processMetric(m, kind);
  return x ? { text: metricText(x), status: x.status } : missing();
};

export const ACCESS_TEXT: Record<string, string> = { confirmed: 'confirmed', reported: 'reported, not confirmed', unknown: 'unknown', confirmed_absent: 'not available' };
const METHOD: Record<string, string> = { api: 'API', ui: 'Screens', file: 'File', database: 'Database', event: 'Events', email: 'Email' };
const ORDER = ['confirmed', 'reported', 'unknown', 'confirmed_absent'] as const;
/** One line per access method with counts by status: "API: 2 confirmed, 2 not available. Screens: 11 confirmed". */
export function accessSummary(s: SystemRef): string {
  if (!s.access.length) return NOT_PROVIDED;
  const methods = [...new Set(s.access.map(a => a.method))];
  return methods.map(m => {
    const list = s.access.filter(a => a.method === m);
    const counts = ORDER.map(st => [st, list.filter(a => a.access === st).length] as const).filter(([, n]) => n > 0);
    if (list.length === 1) return `${METHOD[m]}: ${ACCESS_TEXT[list[0].access]}`;
    const COUNT: Record<string, string> = { confirmed: 'confirmed', reported: 'reported', unknown: 'unknown', confirmed_absent: 'not available' };
    return `${METHOD[m]}: ${counts.map(([st, n]) => `${n} ${COUNT[st]}`).join(', ')}`;
  }).join('. ');
}

export function accessText(s: SystemRef): string {
  if (!s.access.length) return NOT_PROVIDED;
  return s.access.map(a => `${a.method.toUpperCase()}${a.name ? ` (${a.name})` : ''}: ${ACCESS_TEXT[a.access]}`).join('; ');
}

export const MODE_LABEL: Record<Approach, string> = { ...APPROACH_LABEL };
export const HUMAN_POINT: Record<string, string> = { none: 'None', review: 'Reviews the output', approve: 'Approves before it takes effect', decide: 'Decides', does_it: 'Does the work' };

/** The approach in effect for a step, with whether a person overrode the scoring. */
export function modeOf(input: DocInput, step: Step): { score: StepScore | undefined; approach: Approach | null; overridden: boolean; by: string | null; why: string } {
  const score = input.assessment.steps.find(s => s.stepId === step.id);
  if (!score || score.alreadyAutomated) return { score, approach: null, overridden: false, by: null, why: score?.reason ?? '' };
  const eff = effectiveApproach(score, input.decisions);
  return { score, approach: eff.approach, overridden: Boolean(eff.override), by: eff.override ? whoChose(eff.override, input.names) : null, why: eff.override ? `Overridden: ${eff.override.rationale}` : score.reason };
}

/**
 * Where the sources disagree and no person has said which is right, as the open items the PDD and the BRD list with
 * their gaps. Before, an unresolved conflict was in no document at all: the PDD and the BRD showed one of the values
 * as if the sources agreed (found by the walk "nothing a person confirmed is missing", 13 December 2026).
 */
export const disagreements = (m: ProcessModel): { text: string; target: ProcessModel['conflicts'][number]['target'] }[] =>
  m.conflicts.filter(c => !c.resolution).map(c => ({ text: `The sources disagree: ${c.summary.replace(/\.?\s*$/, '.')} Which is right?`, target: c.target }));
