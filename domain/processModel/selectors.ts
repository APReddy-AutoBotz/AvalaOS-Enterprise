// Read-only views of a Process Model used by the assessment, documents, flows and the review UI.
import { sameMatter } from '../questions/matter.ts';
import { asksQuestion } from '../plan/purpose.ts';
import type { Fact, Metric, MetricKind, ElementTarget, Flow, ProcessModel, Step, TypicalTraits } from './types.ts';

export const outgoing = (m: ProcessModel, id: string): Flow[] => m.flows.filter(f => f.from === id);
export const incoming = (m: ProcessModel, id: string): Flow[] => m.flows.filter(f => f.to === id);

/** Finds the element a target points at; for meta, the meta object itself. */
export function getElement(m: ProcessModel, t: ElementTarget): unknown {
  switch (t.kind) {
    case 'meta': return m.meta;
    case 'role': return m.roles.find(x => x.id === t.id);
    case 'system': return m.systems.find(x => x.id === t.id);
    case 'step': return m.steps.find(x => x.id === t.id);
    case 'gateway': return m.gateways.find(x => x.id === t.id);
    case 'rule': return m.rules.find(x => x.id === t.id);
    case 'exception': return m.exceptions.find(x => x.id === t.id);
    case 'metric': return m.meta.metrics.find(x => x.id === t.id);
    case 'data': return m.dataObjects.find(x => x.id === t.id);
  }
}

/**
 * Steps in reading order: breadth-first from the start events, taking the main path before
 * exception paths, then any steps that the flow does not reach, in their stored order.
 */
export function orderedSteps(m: ProcessModel): Step[] {
  const stepById = new Map(m.steps.map(s => [s.id, s]));
  const order: Step[] = [];
  const seen = new Set<string>();
  const walk = (roots: string[]) => {
    const queue = [...roots];
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const step = stepById.get(id);
      if (step) order.push(step);
      const next = outgoing(m, id).sort((a, b) => Number(!!a.isException) - Number(!!b.isException));
      queue.push(...next.map(f => f.to));
    }
  };
  walk(m.events.filter(e => e.kind === 'start').map(e => e.id));
  // Steps the start does not reach (for example a model built by hand without events): begin
  // at those nothing unvisited leads into, so the flow still decides the order.
  for (let changed = true; changed;) {
    changed = false;
    for (const s of m.steps) {
      if (seen.has(s.id)) continue;
      if (incoming(m, s.id).every(f => seen.has(f.from))) { walk([s.id]); changed = true; }
    }
  }
  for (const s of m.steps) if (!seen.has(s.id)) order.push(s);
  return order;
}

export const stepsForRole = (m: ProcessModel, roleId: string) => m.steps.filter(s => s.roleIds.includes(roleId));
export const stepsForSystem = (m: ProcessModel, systemId: string) => m.steps.filter(s => s.systemIds.includes(systemId));

export interface Gap {
  target: ElementTarget;
  kind: 'unknown_value' | 'step_without_role' | 'step_without_system' | 'system_access_unknown' | 'decision_one_path' | 'unsourced_assumption';
  /** What is missing, as the documents note it among their open items. */
  label: string;
  /** The same, asked as a question: what the question list, Discovery, Closing the gaps and the call ask. */
  question: string;
}

/**
 * A gap's label and its question, for the targets whose label is a statement (review chat's walk, 28 November 2026:
 * "Process owner is unknown." on a card). Also used to ask a stored question whose text is exactly that label
 * (questions/triage.ts), so a figure's question stored by a reading is asked as a question too.
 */
/**
 * An application's name inside a question. A name of two or more words read in lower case ("accounting system") is a
 * description, not a proper name, so it reads "the accounting system" (guide chat's notes, 29 November 2026: "Does
 * accounting system have an API …"). A single word stays as typed ("salesforce"), and so do "SAP", "Coupa" and "iPhone".
 */
export function appInText(name: string): string {
  const n = name.trim();
  return /^[a-z]{2}/.test(n) && /\s/.test(n) && !/^the\s/i.test(n) ? `the ${n}` : n;
}

export function gapWording(m: ProcessModel, t: ElementTarget): { label: string; question: string } | null {
  if (t.kind === 'meta' && t.field === 'objective') return { label: 'Process objective is unknown.', question: 'What is the objective of this process as a whole?' };
  if (t.kind === 'meta' && t.field === 'owner') return { label: 'Process owner is unknown.', question: 'Who owns this process as a whole?' };
  if (t.kind === 'metric' && t.field === 'value') {
    const x = m.meta.metrics.find(y => y.id === t.id);
    return x ? { label: `${x.label} is unknown.`, question: `What is the figure for "${x.label}"?` } : null;
  }
  if (t.kind === 'system' && t.field === 'access') {
    // The documents keep the name as read; the question names a described application with "the".
    const sys = m.systems.find(y => y.id === t.id);
    return sys ? { label: `How can ${sys.name} be accessed (API, UI, file)?`, question: `How can ${appInText(sys.name)} be accessed (API, UI, file)?` } : null;
  }
  if (t.kind === 'gateway' && !t.field) {
    const g = m.gateways.find(y => y.id === t.id);
    return g ? { label: `Decision "${g.question}" has only one outcome.`, question: `What other outcomes does the decision "${g.question}" have?` } : null;
  }
  return null;
}

/**
 * What is missing, found by rule rather than by a model. The extraction pipeline turns these into
 * open questions; the review UI lists them.
 */
export function gaps(m: ProcessModel): Gap[] {
  const out: Gap[] = [];
  const worded = (target: ElementTarget, kind: Gap['kind']) => { const w = gapWording(m, target)!; out.push({ target, kind, ...w }); };
  const asked = (target: ElementTarget, kind: Gap['kind'], label: string) => out.push({ target, kind, label, question: label });
  if (m.meta.objective.status === 'unknown') worded({ kind: 'meta', field: 'objective' }, 'unknown_value');
  if (m.meta.owner.status === 'unknown') worded({ kind: 'meta', field: 'owner' }, 'unknown_value');
  for (const x of m.meta.metrics) {
    if (x.value === null && !x.range) worded({ kind: 'metric', id: x.id, field: 'value' }, 'unknown_value');
  }
  for (const s of m.steps) {
    if (s.roleIds.length === 0) asked({ kind: 'step', id: s.id, field: 'roleIds' }, 'step_without_role', `Who does "${s.name}"?`);
    if (s.systemIds.length === 0 && s.taskType !== 'manual') asked({ kind: 'step', id: s.id, field: 'systemIds' }, 'step_without_system', `Which system is used for "${s.name}"?`);
    // Never asked: an assumption is confirmed in the Process stage.
    if (s.status === 'assumed') asked({ kind: 'step', id: s.id }, 'unsourced_assumption', `"${s.name}" is an assumption to confirm.`);
  }
  for (const sys of m.systems.filter(x => x.inScope)) {
    if (sys.access.length === 0 || sys.access.every(a => a.access === 'unknown')) {
      worded({ kind: 'system', id: sys.id, field: 'access' }, 'system_access_unknown');
    }
  }
  for (const g of m.gateways) {
    if (g.type === 'exclusive' && outgoing(m, g.id).length < 2) worded({ kind: 'gateway', id: g.id }, 'decision_one_path');
  }
  return out;
}

// ---------------------------------------------------------------- selections for dependency hashing

/**
 * A part of the model an output depends on. A document section or a recommendation records the
 * selectors it read and their hash; when the hash changes, the output needs review.
 */
export type Selector =
  | { section: 'meta' | 'roles' | 'systems' | 'events' | 'steps' | 'gateways' | 'flows' | 'rules' | 'exceptions' | 'dataObjects' | 'painPoints' | 'controls' | 'risks' | 'openQuestions' | 'conflicts' }
  | { element: ElementTarget };

export function select(m: ProcessModel, selector: Selector): unknown {
  if ('section' in selector) return selector.section === 'meta' ? m.meta : (m as any)[selector.section];
  const el = getElement(m, selector.element) as Record<string, unknown> | undefined;
  if (el === undefined) return null;
  return selector.element.field ? (el[selector.element.field] ?? null) : el;
}

export const selectorKey = (s: Selector): string =>
  'section' in s ? s.section : [s.element.kind, s.element.id ?? '', s.element.field ?? ''].join(':');

const sameTarget = (a: ElementTarget, b: ElementTarget) => a.kind === b.kind && (a.id ?? '') === (b.id ?? '') && (a.field ?? '') === (b.field ?? '');

/** Gaps that no open question already covers. */
export function untrackedGaps(m: ProcessModel): Gap[] {
  const open = m.openQuestions.filter(q => q.status === 'open');
  // A question asking only for the objective (or the owner) in its own words covers that gap (questions/matter.ts).
  return gaps(m).filter(g => !open.some(q => sameTarget(q.target, g.target) || sameMatter({ target: q.target, text: q.question }, { target: g.target, text: g.label }))
    && asksQuestion(m, { target: g.target, question: g.label }));
}

/** The open questions asked of this process: for one documented as it is, not those that serve an assessment (they stay on the record). */
export const askedOpenQuestions = (m: ProcessModel) => m.openQuestions.filter(q => q.status === 'open' && asksQuestion(m, q));

/** Open questions plus untracked gaps: what is still unknown. */
export const openItemCount = (m: ProcessModel): number => askedOpenQuestions(m).length + untrackedGaps(m).length;

// ---------------------------------------------------------------- whole-process numbers

const PERIOD_NAMES = ['day', 'week', 'month', 'quarter', 'year'] as const;
/** The period a metric is counted over ("invoices per month" gives "month"), or null when it has none. */
export function periodOf(v: Metric): string | null {
  const t = `${v.unit} ${v.period ?? ''}`.toLowerCase();
  for (const p of PERIOD_NAMES) if (t.includes(`/${p}`) || t.includes(`per ${p}`) || t.includes(`a ${p}`) || t.includes(`${p}ly`) || (p === 'day' && t.includes('daily'))) return p;
  return null;
}
const hasValue = (x: Metric) => x.status !== 'unknown' && (x.value !== null || Boolean(x.range));
export const isProcessLevel = (x: Metric) => !x.appliesTo || x.appliesTo === 'process';
const FITS: Partial<Record<MetricKind, (x: Metric) => boolean>> = {
  volume: x => periodOf(x) !== null,
  handling_time: x => /min|hour|sec/i.test(x.unit) && periodOf(x) === null,
  exception_rate: x => /%|percent/i.test(x.unit),
};
/**
 * Figures in the model that could be the whole-process number of a kind. Extraction records what a
 * figure applies to in the source's own words, so several can qualify (a clean case and an
 * exception case each have a handling time); a person then chooses.
 */
export function processMetricCandidates(m: ProcessModel, kind: MetricKind): Metric[] {
  return m.meta.metrics.filter(x => x.kind === kind && hasValue(x) && !m.steps.some(s => s.id === x.appliesTo) && (FITS[kind]?.(x) ?? true));
}
/** The metric that holds the whole-process number: the one marked for the process, else the only candidate. */
export function processMetricSlot(m: ProcessModel, kind: MetricKind): Metric | undefined {
  const explicit = m.meta.metrics.find(x => x.kind === kind && isProcessLevel(x));
  if (explicit) return explicit;
  const candidates = processMetricCandidates(m, kind);
  return candidates.length === 1 ? candidates[0] : undefined;
}
/** The whole-process number of a kind when it is known. */
export function processMetric(m: ProcessModel, kind: MetricKind): Metric | undefined {
  const slot = processMetricSlot(m, kind);
  return slot && hasValue(slot) ? slot : undefined;
}
/** A metric's value as one number: the value, or the middle of its range. */
export const metricNumber = (x: Metric): number | null => x.value ?? (x.range ? (x.range[0] + x.range[1]) / 2 : null);

// ---------------------------------------------------------------- step facts answered for the whole process

export const TYPICAL_TRAITS = ['rulesComplete', 'input', 'judgment', 'physical', 'language', 'write'] as const;
const isKnown = (f: Fact<unknown> | undefined) => Boolean(f) && f!.status !== 'unknown' && f!.value !== null && f!.value !== undefined;
/** The answer given for the whole process, when there is one. */
export const typicalTrait = (m: ProcessModel, key: keyof TypicalTraits): Fact<unknown> | undefined => {
  const f = m.meta.profile?.typical?.[key] as Fact<unknown> | undefined;
  return isKnown(f) ? f : undefined;
};
/** A step's fact: its own where it has one, else the answer given for the whole process. */
export function stepTrait(m: ProcessModel, step: Step, key: keyof TypicalTraits): Fact<unknown> | undefined {
  const own = step.traits?.[key] as Fact<unknown> | undefined;
  return isKnown(own) ? own : typicalTrait(m, key) ?? own;
}
