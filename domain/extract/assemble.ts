// Builds a Process Model from the candidates and the two merge results, by rule:
// - anything without a candidate behind it is dropped (the merge passes cannot add facts);
// - every element cites the quotes of its candidates;
// - an interface is only "confirmed" when every candidate behind it says so;
// - missing information becomes open questions (merge questions plus the deterministic gap pass);
// - the result must pass validateModel.
import { memberReader, type MemberCounts } from './members.ts';
import type { AccessMethod, AccessMethodKind, AccessStatus, BusinessRule, Conflict, ElementTarget, ExceptionPath, Flow, Gateway, Metric, OpenQuestion, ProcessEvent, ProcessModel, Role, SourceRef, Step, SystemRef } from '../processModel/types.ts';
import { PROCESS_MODEL_SCHEMA_VERSION } from '../processModel/types.ts';
import { validateModel, errorsOf } from '../processModel/validate.ts';
import { gaps } from '../processModel/selectors.ts';
// The one rule for two wordings of one question (night of 10 December 2026, block 3), in its own file since round 2
// so this file loads it without the rest of triage.
import { sameQuestion } from '../questions/same.ts';
import { sameMatter } from '../questions/matter.ts';
import { formatMetric, type Candidate, type CandidateSet } from './candidates.ts';
import { withSourceTitles } from '../processModel/conflictSummary.ts';
import { conflictAsking, notOneWayIn, plainStatusWords, wayInValue } from './conflictWords.ts';

export interface MergeFlowOutput {
  roles: { key: string; name: string; kind: Role['kind']; members: string[] }[];
  systems: { key: string; name: string; kind: SystemRef['kind']; members: string[] }[];
  steps: { key: string; name: string; description: string; taskType: Step['taskType']; roles: string[]; systems: string[]; members: string[] }[];
  gateways: { key: string; question: string; members: string[] }[];
  events: { key: string; kind: 'start' | 'end'; name: string; members: string[] }[];
  flows: { from: string; to: string; label: string }[];
}

export interface MergeFactsOutput {
  rules: { name: string; condition: string; action: string; members: string[] }[];
  exceptions: { name: string; kind: ExceptionPath['kind']; trigger: string; handling: string; routedTo: string; members: string[] }[];
  interfaces: { system: string; method: AccessMethod['method']; name: string; operations: string[]; access: AccessStatus; members: string[] }[];
  metrics: { label: string; chosen: string; members: string[] }[];
  conflicts: { summary: string; about: 'rule' | 'metric' | 'interface' | 'other'; members: string[] }[];
  questions: { question: string; whyItMatters: string; members: string[] }[];
  /** What the process is for: at most one (19 December 2026). Absent from a reading merged before then. */
  objective?: { text: string; members: string[] }[];
}

/** A way in recorded as not available that one of its own passages says exists but is not switched on. */
export interface AccessCorrection {
  system: string;
  /** The interface's name, else its method. */
  interface: string;
  method: AccessMethodKind;
  before: AccessStatus;
  after: AccessStatus;
  /** The passage that decided it, as the source has it. */
  passage: string;
  sourceId: string;
}

export interface AssembleReport {
  dropped: string[];
  questionsFromGaps: number;
  /** Ways in whose status assembly corrected (notSwitchedOn), each with the passage that decided it. */
  corrected: AccessCorrection[];
  /** Members read by the place the listing prints in place of the id, and members that named no candidate (members.ts). */
  members: MemberCounts;
  /** Questions not stored because an earlier one is the same question (`repeatOf`), each with the one kept. */
  repeated: RepeatedQuestion[];
  /** Conflicts joined into an earlier one as the same disagreement (`joinSameDisagreements`), each with the one kept. */
  joined: JoinedConflict[];
  /** Conflicts left out because their members were different ways in of one application (`notOneWayIn`), by summary. */
  waysIn?: string[];
  /** Questions not stored because a listed conflict is the same disagreement (`conflictAsking`), each with its conflict. */
  askedAsConflict?: { question: string; conflict: string }[];
}

/** A conflict joined into an earlier one, by its summary, and the summary of the one kept. */
export interface JoinedConflict { summary: string; keptAs: string }

/** A value as compared for "the same disagreement": lower case, single spaces, no closing full stop. */
const valueKey = (v: string) => v.toLowerCase().replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();
const targetKey = (t: ElementTarget) => `${t.kind}|${t.id ?? ''}|${t.field ?? ''}`;

/**
 * Each disagreement once, with no AI call (owner, night of 18 to 19 December 2026): conflicts on the same target that
 * share a value are the same disagreement listed again, and become one. The first keeps its place and its summary; it
 * takes every value and every source of the others, so nothing either side said is lost. Conflicts on different
 * targets, or that share no value, stay apart. One already resolved is never joined. A chain (A shares a value with
 * B, B with C) is one disagreement.
 */
export function joinSameDisagreements(list: Conflict[]): { conflicts: Conflict[]; joined: JoinedConflict[] } {
  const kept: Conflict[] = [];
  const joined: JoinedConflict[] = [];
  for (const k of list) {
    const keys = new Set(k.values.map(v => valueKey(v.value)));
    const into = k.resolution ? undefined : kept.find(c => !c.resolution && targetKey(c.target) === targetKey(k.target) && c.values.some(v => keys.has(valueKey(v.value))));
    if (!into) { kept.push({ ...k, values: k.values.map(v => ({ ...v, sources: [...v.sources] })) }); continue; }
    for (const v of k.values) {
      const same = into.values.find(x => valueKey(x.value) === valueKey(v.value));
      if (same) same.sources = dedupeRefs([...same.sources, ...v.sources]);
      else into.values.push({ value: v.value, sources: [...v.sources] });
    }
    joined.push({ summary: k.summary, keptAs: into.summary });
  }
  // A conflict kept apart may now share a value with one that grew: join again until nothing changes.
  if (joined.length) {
    const again = joinSameDisagreements(kept);
    if (again.joined.length) return { conflicts: again.conflicts, joined: [...joined, ...again.joined] };
  }
  return { conflicts: kept, joined };
}

/** A question left out of the stored list, and the question already there that asks the same. */
export interface RepeatedQuestion { question: string; keptAs: string }

/**
 * The question already listed that asks the same as this one, or null. Only when it is the same question by the one
 * rule triage uses (`sameQuestion` in domain/questions/same.ts: the same words that carry meaning, the same numbers,
 * no "not" on one side only, no word put in place of another) or the same matter (`sameMatter`: both ask only for the
 * objective, or only for the owner). When unsure, both stay. Before 10 December 2026 a looser likeness (0.8 of all
 * words) left out different questions here, such as the volume of price variance cases against the volume of
 * missing-GR cases.
 */
export function repeatOf(listed: readonly { target: ElementTarget; question: string }[], target: ElementTarget, question: string): string | null {
  const q = question.trim();
  const hit = listed.find(x => sameQuestion(x.question, q) || sameMatter({ target: x.target, text: x.question }, { target, text: q }));
  return hit ? hit.question : null;
}

// ---- small helpers --------------------------------------------------------------------------

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1));
export function nameSimilarity(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return (2 * common) / (x.size + y.size);
}

const dedupeRefs = (refs: SourceRef[]) => {
  const seen = new Set<string>();
  return refs.filter(r => { const k = `${r.sourceId}|${r.excerpt}`; if (seen.has(k)) return false; seen.add(k); return true; });
};

const CAUTION: AccessStatus[] = ['unknown', 'reported', 'confirmed'];
/** The least claimed status: confirmed only if every candidate says confirmed. */
export function cautiousAccess(statuses: AccessStatus[], proposed: AccessStatus): AccessStatus {
  if (statuses.length === 0) return 'unknown';
  if (statuses.every(s => s === 'confirmed_absent')) return 'confirmed_absent';
  if (statuses.includes('confirmed_absent')) return 'unknown';
  const least = statuses.reduce((a, b) => (CAUTION.indexOf(a) <= CAUTION.indexOf(b) ? a : b));
  return CAUTION.indexOf(proposed) < CAUTION.indexOf(least) ? proposed : least;
}

// ---- a way in that exists but is not switched on -------------------------------------------------
//
// The instructions file "not activated" under "reported", but the reading of one source sometimes files it
// under "confirmed_absent", the same status as an interface that does not exist (found on the sample's
// supplier invoice API in 5 of 23 scored checks, 21 November 2026). The status cannot tell the two apart;
// the quoted passages can. A machine way in recorded as not available is recorded as "reported" when one of
// its own passages says it exists but is not switched on and none says it is a policy. Screens and the
// email are left out: a screen route that is switched off is a policy the assessment reads (robots blocked).
// A status of its own for this ("not_enabled") is a later item: it needs the instructions to set it.

const MACHINE_WAYS: AccessMethodKind[] = ['api', 'file', 'database', 'event'];
/**
 * Words in a passage that say an interface exists but is not switched on. English only. "Not available in our
 * landscape" alone is not enough (review, 21 November 2026): it can also mean the interface does not exist, so a
 * passage counts only with words like these ("Available in the product, not available in our landscape." does).
 */
export const NOT_SWITCHED_ON = /\bnot (?:yet )?(?:been )?(?:activated|enabled|switched on|turned on|exposed|deployed|live|released|rolled out|set up)\b|\bdeactivated\b|\binactive\b|\bswitched off\b|\bturned off\b|\b(?:available|exists?|included) in the (?:standard )?(?:product|platform|package|suite)\b/i;
/** Words in a passage that make the matter a policy, not a switch. */
export const BY_POLICY = /\b(?:by|per) policy\b|\bnot (?:allowed|permitted)\b|\bforbidden\b|\bprohibited\b/i;

/** The passage that says this way in exists but is not switched on, when the status is to be corrected; else null. */
export function notSwitchedOn(a: AccessMethod): SourceRef | null {
  if (a.access !== 'confirmed_absent' || !MACHINE_WAYS.includes(a.method)) return null;
  if (a.sources.some(s => BY_POLICY.test(s.excerpt ?? ''))) return null;
  return a.sources.find(s => NOT_SWITCHED_ON.test(s.excerpt ?? '')) ?? null;
}

/** Records each such way in as "reported", in place; returns the corrections and the entries changed. */
export function correctNotSwitchedOn(systems: SystemRef[]): { corrections: AccessCorrection[]; corrected: Set<AccessMethod> } {
  const corrections: AccessCorrection[] = [];
  const corrected = new Set<AccessMethod>();
  for (const s of systems) {
    for (const a of s.access) {
      const passage = notSwitchedOn(a);
      if (!passage) continue;
      corrections.push({ system: s.name, interface: a.name ?? a.method, method: a.method, before: a.access, after: 'reported', passage: passage.excerpt, sourceId: passage.sourceId });
      a.access = 'reported';
      corrected.add(a);
    }
  }
  return { corrections, corrected };
}

const IDENTIFIER = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/;
// "when" alone is not enough: "What should happen when X returns an error?" does not ask whether X can be used.
const AVAILABILITY = /\b(?:available|availability|activ\w*|enabl\w*|expos\w*|live|usable)\b/i;
/**
 * Whether a question already asks if this interface can be used: it names the interface (its technical
 * identifier when the name holds one, else the whole name) and asks about availability. Used only for a
 * corrected way in, where a question that merely names it ("which interface if X is absent?") is not enough.
 */
export function asksAvailabilityOf(question: string, a: AccessMethod): boolean {
  const name = a.name?.match(IDENTIFIER)?.[0] ?? a.name?.trim();
  return !!name && question.toLowerCase().includes(name.toLowerCase()) && AVAILABILITY.test(question);
}

// ---- assemble -------------------------------------------------------------------------------

export function assembleModel(processName: string, set: CandidateSet, flow: MergeFlowOutput, facts: MergeFactsOutput): { model: ProcessModel; report: AssembleReport } {
  const dropped: string[] = [];
  /** Members that name a candidate of an allowed kind: by id, or by the place the listing prints (members.ts). */
  const reader = memberReader(set);
  const membersOf = (ids: string[], kinds: Candidate['kind'][]) => reader.readAll(ids, kinds);
  const refs = (cs: Candidate[]) => dedupeRefs(cs.map(c => c.ref));
  const used = new Set<string>();
  const nextId = (prefix: string) => { let n = 1; while (used.has(`${prefix}-${n}`)) n++; used.add(`${prefix}-${n}`); return `${prefix}-${n}`; };

  // Roles and systems.
  const roleKey = new Map<string, string>();
  const roles: Role[] = [];
  const roleMembers = new Map<string, Candidate[]>();
  for (const r of flow.roles) {
    const ms = membersOf(r.members, ['role']);
    if (!ms.length) { dropped.push(`role "${r.name}": no candidates`); continue; }
    const id = nextId('r');
    roleKey.set(r.key, id);
    roleMembers.set(id, ms);
    roles.push({ id, name: r.name, kind: r.kind, inScope: r.kind !== 'external', status: 'stated', sources: refs(ms) });
  }
  const systemKey = new Map<string, string>();
  const systems: SystemRef[] = [];
  const systemMembers = new Map<string, Candidate[]>();
  for (const s of flow.systems) {
    const ms = membersOf(s.members, ['system']);
    if (!ms.length) { dropped.push(`system "${s.name}": no candidates`); continue; }
    const id = nextId('sys');
    systemKey.set(s.key, id);
    systemMembers.set(id, ms);
    systems.push({ id, name: s.name, kind: s.kind, inScope: true, access: [], status: 'stated', sources: refs(ms) });
  }
  const findSystem = (name: string): SystemRef | undefined => {
    let best: SystemRef | undefined, score = 0;
    for (const s of systems) {
      const names = [s.name, ...(systemMembers.get(s.id) ?? []).map(c => String(c.data.name))];
      const v = Math.max(...names.map(n => nameSimilarity(name, n)));
      if (v > score) { score = v; best = s; }
    }
    return score >= 0.5 ? best : undefined;
  };
  const findRole = (name: string): Role | undefined => {
    let best: Role | undefined, score = 0;
    for (const r of roles) {
      const names = [r.name, ...(roleMembers.get(r.id) ?? []).map(c => String(c.data.name))];
      const v = Math.max(...names.map(n => nameSimilarity(name, n)));
      if (v > score) { score = v; best = r; }
    }
    return score >= 0.5 ? best : undefined;
  };

  // Interfaces become access methods on their system.
  for (const itf of facts.interfaces) {
    const ms = membersOf(itf.members, ['interface']);
    if (!ms.length) { dropped.push(`interface "${itf.name || itf.method}": no candidates`); continue; }
    let sys = findSystem(itf.system) ?? ms.map(c => findSystem(String(c.data.system))).find(Boolean);
    if (!sys) {
      const id = nextId('sys');
      sys = { id, name: itf.system, kind: 'other', inScope: true, access: [], status: 'stated', sources: refs(ms) };
      systems.push(sys);
    }
    const access = cautiousAccess(ms.map(c => c.data.access as AccessStatus), itf.access);
    const m: AccessMethod = { method: itf.method, operations: itf.operations.filter(Boolean), access, status: 'stated', sources: refs(ms) };
    if (itf.name.trim()) m.name = itf.name.trim();
    sys.access.push(m);
  }
  // A way in a passage says exists but is not switched on is "reported", not "not available".
  const { corrections, corrected } = correctNotSwitchedOn(systems);

  // Steps, gateways and events.
  const nodeKey = new Map<string, string>();
  const steps: Step[] = [];
  for (const s of flow.steps) {
    const ms = membersOf(s.members, ['step']);
    if (!ms.length) { dropped.push(`step "${s.name}": no candidates`); continue; }
    const id = nextId('s');
    nodeKey.set(s.key, id);
    steps.push({
      id, name: s.name, description: s.description, taskType: s.taskType,
      roleIds: [...new Set(s.roles.map(k => roleKey.get(k)).filter((x): x is string => !!x))],
      systemIds: [...new Set(s.systems.map(k => systemKey.get(k)).filter((x): x is string => !!x))],
      inputs: [], outputs: [], ruleIds: [], exceptionIds: [], status: 'stated', sources: refs(ms),
    });
  }
  const gateways: Gateway[] = [];
  for (const g of flow.gateways) {
    const ms = membersOf(g.members, ['decision']);
    if (!ms.length) { dropped.push(`decision "${g.question}": no candidates`); continue; }
    const id = nextId('g');
    nodeKey.set(g.key, id);
    gateways.push({ id, type: 'exclusive', question: g.question, status: 'stated', sources: refs(ms) });
  }
  const pendingEvents: { key: string; event: ProcessEvent }[] = [];
  for (const e of flow.events) {
    const ms = membersOf(e.members, ['step', 'decision', 'rule', 'exception']);
    const id = nextId('e');
    nodeKey.set(e.key, id);
    pendingEvents.push({ key: e.key, event: { id, kind: e.kind, name: e.name, status: ms.length ? 'stated' : 'inferred', sources: refs(ms) } });
  }
  const kindOf = new Map<string, 'start' | 'end'>(pendingEvents.map(p => [p.event.id, p.event.kind]));
  const flows: Flow[] = [];
  const pairs = new Set<string>();
  for (const f of flow.flows) {
    const from = nodeKey.get(f.from), to = nodeKey.get(f.to);
    if (!from || !to || from === to) continue;
    if (kindOf.get(to) === 'start' || kindOf.get(from) === 'end') continue;
    if (pairs.has(`${from}>${to}`)) continue;
    pairs.add(`${from}>${to}`);
    const flowRow: Flow = { id: nextId('f'), from, to };
    if (f.label.trim()) flowRow.label = f.label.trim();
    flows.push(flowRow);
  }
  // An event with no candidates of its own cites the element it connects to; one with nothing at all is dropped.
  const nodeSources = new Map<string, SourceRef[]>([...steps, ...gateways].map(n => [n.id, n.sources]));
  const events: ProcessEvent[] = [];
  for (const { event } of pendingEvents) {
    if (!event.sources.length) {
      const neighbour = flows.find(f => f.from === event.id || f.to === event.id);
      const other = neighbour && (neighbour.from === event.id ? neighbour.to : neighbour.from);
      event.sources = (other && nodeSources.get(other)?.slice(0, 1)) || [];
    }
    if (!event.sources.length) { dropped.push(`event "${event.name}": not connected`); continue; }
    events.push(event);
  }
  const live = new Set([...events, ...steps, ...gateways].map(n => n.id));
  const keptFlows = flows.filter(f => live.has(f.from) && live.has(f.to));

  // Rules, exceptions, metrics.
  const rules: BusinessRule[] = [];
  const ruleOfCandidate = new Map<string, string>();
  for (const r of facts.rules) {
    const ms = membersOf(r.members, ['rule']);
    if (!ms.length) { dropped.push(`rule "${r.name}": no candidates`); continue; }
    const id = nextId('br');
    ms.forEach(c => ruleOfCandidate.set(c.id, id));
    rules.push({ id, name: r.name, condition: r.condition, action: r.action, status: 'stated', sources: refs(ms) });
  }
  const exceptions: ExceptionPath[] = [];
  for (const x of facts.exceptions) {
    const ms = membersOf(x.members, ['exception']);
    if (!ms.length) { dropped.push(`exception "${x.name}": no candidates`); continue; }
    const e: ExceptionPath = { id: nextId('x'), kind: x.kind, name: x.name, trigger: x.trigger, stepIds: [], handling: x.handling, status: 'stated', sources: refs(ms) };
    const role = x.routedTo.trim() ? findRole(x.routedTo) : undefined;
    if (role) e.routedToRoleId = role.id;
    exceptions.push(e);
  }
  const metrics: Metric[] = [];
  const metricOfCandidate = new Map<string, string>();
  for (const g of facts.metrics) {
    const ms = membersOf(g.members, ['metric']);
    if (!ms.length) { dropped.push(`metric "${g.label}": no candidates`); continue; }
    const rangeOf = (c: Candidate): [number, number] | undefined => (c.data.low !== null && c.data.high !== null && c.data.low <= c.data.high ? [c.data.low, c.data.high] : undefined);
    const hasNumber = (c: Candidate) => c.data.value !== null || !!rangeOf(c);
    // The candidate the merge chose, when it gives a number; else the first that does (a figure said
    // only in words by one source and as a number by another keeps the number). Decided before the
    // metric takes an id: a metric left out must leave nothing pointing at it.
    const preferred = ms.find(c => c.id === g.chosen) ?? ms[0];
    const chosen = hasNumber(preferred) ? preferred : ms.find(hasNumber);
    if (!chosen) { dropped.push(`metric "${g.label}": no number`); continue; }
    const d = chosen.data;
    const range = rangeOf(chosen);
    const id = nextId('m');
    ms.forEach(c => metricOfCandidate.set(c.id, id));
    const m: Metric = { id, kind: d.kind, label: g.label || d.label, value: d.value, unit: d.unit || '', status: 'stated', sources: refs(ms) };
    if (range) m.range = range;
    if (d.period) m.period = d.period;
    if (d.appliesTo) m.appliesTo = d.appliesTo;
    metrics.push(m);
  }

  // Conflicts: two or more distinct stated values, never resolved here. One whose values cannot be told apart is not a
  // conflict, but the sources still disagree: it is asked as a question below, so the disagreement does not vanish now
  // that the facts merge no longer also asks it (plan claude/plan-fewer-questions-11-dec.md).
  const conflicts: Conflict[] = [];
  const unseen: string[] = [];
  const waysIn: string[] = [];
  for (const k of facts.conflicts) {
    const all = membersOf(k.members, ['rule', 'metric', 'interface', 'step', 'exception']);
    // Different ways in of one application are not a disagreement (walk of the twenty-fourth release, finding 2).
    const keep = notOneWayIn(all.map(c => c.kind !== 'interface' ? null
      : { application: (findSystem(String(c.data.system ?? ''))?.id ?? String(c.data.system ?? '').trim().toLowerCase()) || null, method: String(c.data.method ?? ''), access: String(c.data.access ?? '') }));
    if (!keep.length) { dropped.push(`conflict "${k.summary}": different ways in of one application, not a conflict`); waysIn.push(k.summary); continue; }
    const ms = keep.map(i => all[i]!);
    const values = new Map<string, SourceRef[]>();
    for (const c of ms) {
      const v = c.kind === 'metric' ? `${formatMetric(c.data)}${c.data.period ? ` (${c.data.period})` : ''}`
        : c.kind === 'rule' ? String(c.data.condition)
          : c.kind === 'interface' ? wayInValue(c.data)
            : c.ref.excerpt;
      values.set(v, [...(values.get(v) ?? []), c.ref]);
    }
    if (values.size < 2) { dropped.push(`conflict "${k.summary}": fewer than two distinct values, asked as a question`); unseen.push(k.summary); continue; }
    let target: ElementTarget = { kind: 'meta' };
    const ruleId = ms.map(c => ruleOfCandidate.get(c.id)).find(Boolean);
    const metricId = ms.map(c => metricOfCandidate.get(c.id)).find(Boolean);
    // Only an element that is in the model can be pointed at.
    if (k.about === 'rule' && ruleId && rules.some(r => r.id === ruleId)) target = { kind: 'rule', id: ruleId, field: 'condition' };
    else if (k.about === 'metric' && metricId && metrics.some(m => m.id === metricId)) target = { kind: 'metric', id: metricId, field: 'value' };
    // Codes the merge still wrote into the summary become the titles of their sources (walk of 18 December 2026).
    // The stored status words ("confirmed_absent") are put in words (finding 2).
    const summary = plainStatusWords(withSourceTitles(k.summary, code => { const c = set.items.find(x => x.id === code); return c ? set.sources.find(s => s.sourceId === c.sourceId)?.title ?? null : null; }));
    conflicts.push({ id: nextId('k'), target, summary, values: [...values].map(([value, sources]) => ({ value, sources: dedupeRefs(sources) })), resolution: null });
  }

  // The process owner (walk of the twenty-third release, 18 December 2026, finding 1), with no AI call: one name in every
  // source that names one becomes the owner, as stated; different names become a conflict on the owner, with no winner.
  // Each disagreement once: the same disagreement listed again joins the first, with every value and source.
  const once = joinSameDisagreements(conflicts);
  conflicts.splice(0, conflicts.length, ...once.conflicts);
  const owners = ownersOf(set);
  if (owners.conflict) conflicts.push({ id: nextId('k'), ...owners.conflict });
  // The objective (19 December 2026): the merge's one answer, with the passages of its members. None when the
  // candidates disagree on what the process is for; then it is asked, below, not set as a conflict.
  const objective = objectiveOf(set, facts.objective ?? [], membersOf);

  const model: ProcessModel = {
    schemaVersion: PROCESS_MODEL_SCHEMA_VERSION,
    meta: {
      name: processName,
      objective: objective.fact,
      owner: owners.owner,
      scopeIn: [], scopeOut: [], metrics,
    },
    roles, systems, events, steps, gateways, flows: keptFlows, rules, exceptions,
    dataObjects: [], painPoints: [], controls: [], risks: [], openQuestions: [], conflicts,
  };

  // Questions: from the merge pass, then interfaces nobody has confirmed, then the gap pass.
  const questions: OpenQuestion[] = [];
  const repeated: RepeatedQuestion[] = [];
  const askedAsConflict: { question: string; conflict: string }[] = [];
  const targetWords = (t: ElementTarget) => t.kind === 'rule' ? rules.find(r => r.id === t.id)?.condition ?? ''
    : t.kind === 'metric' ? metrics.find(m => m.id === t.id)?.label ?? '' : '';
  const addQuestion = (target: ElementTarget, question: string, whyItMatters: string, asConflict = true) => {
    if (!question.trim()) return;
    // A disagreement listed as a conflict is not asked again (walk of the twenty-fourth release, finding 3).
    const listed = asConflict ? conflictAsking(question, target, conflicts, targetWords) : null;
    if (listed) { askedAsConflict.push({ question: question.trim(), conflict: listed.summary }); return; }
    const keptAs = repeatOf(questions, target, question);
    if (keptAs !== null) { repeated.push({ question: question.trim(), keptAs }); return; }
    questions.push({ id: nextId('q'), target, question: question.trim(), whyItMatters: whyItMatters.trim(), owner: null, status: 'open' });
  };
  for (const q of facts.questions) addQuestion({ kind: 'meta' }, q.question, q.whyItMatters);
  for (const summary of unseen) addQuestion({ kind: 'meta' }, disagreementQuestion(summary), DISAGREEMENT_WHY, false);
  if (objective.ask) addQuestion({ kind: 'meta', field: 'objective' }, objective.ask, 'The BRD\'s first requirement is the objective; a person says which it is.', false);
  for (const s of systems) {
    for (const a of s.access) {
      if (a.access !== 'unknown' && a.access !== 'reported') continue;
      if (corrected.has(a) ? questions.some(q => asksAvailabilityOf(q.question, a))
        : a.name && questions.some(q => q.question.toLowerCase().includes(a.name!.toLowerCase()))) continue;
      const what = a.name ? `${a.name} (${a.operations.join(', ') || a.method})` : `${a.method} access to ${s.name}${a.operations.length ? ` to ${a.operations.join(', ')}` : ''}`;
      addQuestion({ kind: 'system', id: s.id, field: 'access' }, `Is ${what} available for use from ${s.name}, and when?`, a.access === 'reported' ? 'It is said to exist but is not confirmed for use; an API-first design depends on it.' : 'Nobody has confirmed it; the integration design depends on it.');
    }
  }
  const before = questions.length;
  for (const g of gaps(model)) {
    if (g.kind === 'unknown_value' && g.target.kind === 'meta') continue; // objective and owner are asked once the process page is reviewed
    addQuestion(g.target, g.label, g.kind === 'step_without_role' ? 'Assessment and documents need an owner for each step.' : g.kind === 'step_without_system' ? 'The automation design depends on the systems used.' : 'The assessment depends on it.');
  }
  model.openQuestions = questions;
  downgradeInferred(model, new Set(set.sources.filter(s => s.inferred).map(s => s.sourceId)));

  const v = validateModel(model);
  if (!v.valid) throw new Error(`Assembled model is invalid: ${errorsOf(v).slice(0, 5).map(e => `${e.path} ${e.message}`).join('; ')}`);
  return { model, report: { dropped, questionsFromGaps: questions.length - before, corrected: corrections, members: { ...reader.counts }, repeated, joined: once.joined, waysIn, askedAsConflict } };
}

/** A disagreement the reading named but could not show as two values side by side, asked as a question. */
export const disagreementQuestion = (summary: string) => `Which is right? ${summary.trim().replace(/[.\s]+$/, '')}.`;
export const DISAGREEMENT_WHY = 'The sources disagree here, but the reading could not quote the two values side by side, so a person must say which holds.';

/**
 * Who owns the process, as its sources name it (the `owner` candidates). Two names are the same owner when their first
 * part agrees ("Meera Iyer" and "Meera Iyer, Manager - Accounts Payable"); the fullest form is kept. Several owners
 * named: no owner, and a conflict that names each with its sources. None named: unknown, as before.
 */
export function ownersOf(set: CandidateSet): { owner: ProcessModel['meta']['owner']; conflict: Omit<Conflict, 'id'> | null } {
  const groups = new Map<string, { names: string[]; refs: SourceRef[]; inferred: boolean }>();
  const inferred = new Set(set.sources.filter(s => s.inferred).map(s => s.sourceId));
  for (const c of set.items.filter(x => x.kind === 'owner')) {
    const name = String(c.data.name ?? '').replace(/\s+/g, ' ').trim();
    const key = ownerKey(name);
    if (!key) continue;
    const g = groups.get(key) ?? { names: [], refs: [], inferred: true };
    g.names.push(name);
    g.refs.push(c.ref);
    g.inferred &&= inferred.has(c.sourceId);
    groups.set(key, g);
  }
  const named = [...groups.values()].map(g => ({ value: [...g.names].sort((a, b) => b.length - a.length)[0]!, sources: dedupeRefs(g.refs), inferred: g.inferred }));
  if (!named.length) return { owner: { value: null, status: 'unknown', sources: [] }, conflict: null };
  if (named.length === 1) return { owner: { value: named[0]!.value, status: named[0]!.inferred ? 'inferred' : 'stated', sources: named[0]!.sources }, conflict: null };
  return {
    owner: { value: null, status: 'unknown', sources: [] },
    conflict: {
      target: { kind: 'meta', field: 'owner' },
      summary: `Process owner: the sources name ${named.length} different owners (${named.map(n => n.value).join('; ')}).`,
      values: named.map(n => ({ value: n.value, sources: n.sources })),
      resolution: null,
    },
  };
}
/**
 * The process's objective from the facts merge's answer (19 December 2026). Its text is the merge's one sentence; its
 * sources the passages of its members. "Stated" when the sentence is found in a member's passage (the sources' own
 * words), else "inferred"; "inferred" too when only images say it. When the sources state purposes and the merge
 * returned none, they put it differently: no objective, and a question that quotes them.
 */
export function objectiveOf(set: CandidateSet, answer: readonly { text: string; members: string[] }[], membersOf: (ids: string[], kinds: Candidate['kind'][]) => Candidate[]): { fact: ProcessModel['meta']['objective']; ask: string | null } {
  const unknown = { value: null, status: 'unknown' as const, sources: [] };
  const stated = set.items.filter(c => c.kind === 'objective');
  const first = answer.find(a => String(a.text ?? '').trim() && membersOf(a.members, ['objective']).length);
  if (first) {
    const ms = membersOf(first.members, ['objective']);
    const text = String(first.text).replace(/\s+/g, ' ').trim();
    const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const inferred = new Set(set.sources.filter(s => s.inferred).map(s => s.sourceId));
    const ownWords = ms.some(c => flat(c.ref.excerpt).includes(flat(text)) || flat(String(c.data.text ?? '')) === flat(text));
    const onlyImages = ms.every(c => inferred.has(c.sourceId));
    return { fact: { value: text, status: ownWords && !onlyImages ? 'stated' : 'inferred', sources: dedupeRefs(ms.map(c => c.ref)) }, ask: null };
  }
  if (stated.length < 2) {
    // One purpose stated and the merge gave none back: take it as the source says it.
    const c = stated[0];
    if (!c) return { fact: unknown, ask: null };
    const inferred = set.sources.find(s => s.sourceId === c.sourceId)?.inferred;
    return { fact: { value: String(c.data.text ?? c.ref.excerpt).trim(), status: inferred ? 'inferred' : 'stated', sources: [c.ref] }, ask: null };
  }
  const title = (id: string) => set.sources.find(s => s.sourceId === id)?.title ?? id;
  const quotes = stated.map(c => `“${c.ref.excerpt.replace(/\s+/g, ' ').trim().slice(0, 120)}” (${title(c.sourceId)})`).join('; ');
  return { fact: unknown, ask: `What is this process for? The sources put it differently: ${quotes}.`.slice(0, 400) };
}

/** A name's first part, for comparing: before a comma, a bracket or a dash between words; lower case, single spaces. */
const ownerKey = (name: string) => name.split(/,|\(|\s[-–—]\s/)[0]!.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

/** An element supported only by sources read from images is "inferred", not "stated". */
export function downgradeInferred(model: ProcessModel, inferredSources: Set<string>): void {
  if (!inferredSources.size) return;
  const lists: { status: string; sources: SourceRef[] }[][] = [model.roles, model.systems, model.events, model.steps, model.gateways, model.rules, model.exceptions, model.dataObjects, model.painPoints, model.controls, model.risks, model.meta.metrics, model.meta.scopeIn, model.meta.scopeOut];
  for (const s of model.systems) lists.push(s.access);
  for (const list of lists) {
    for (const el of list) {
      if ((el.status === 'stated' || el.status === 'confirmed') && el.sources.length && el.sources.every(r => inferredSources.has(r.sourceId))) el.status = 'inferred';
    }
  }
}
