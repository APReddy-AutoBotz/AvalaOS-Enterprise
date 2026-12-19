// Bringing an extraction into a model that people may already have edited.
//
// proposeChanges compares the current model with a freshly extracted one and lists what would
// change; applyChanges builds the next model from the changes a person selected. The rules:
// - a person's decisions are never overwritten: where the sources now say something different
//   about a confirmed element, the change records a conflict for the person to resolve;
// - new elements are added, and updated elements take the extraction's values and sources;
// - an element the extraction no longer finds is offered for removal, unselected, and only if no
//   person confirmed it;
// - into a model with nothing in it yet, the extraction is taken as it is;
// - an answer a person gave about one way into an application (for example "no API", set in the
//   assessment's inputs) is kept even when the application itself was only read from the sources:
//   a new reading changes the other ways in, never that one (found on the owner's documents,
//   16 November 2026, where a re-reading would have removed every API answer).

import type { Conflict, ElementTarget, Flow, ProcessModel, SourceRef } from '../processModel/types.ts';
import { newId, removeElement, removeStep } from '../processModel/patch.ts';
import { errorsOf, validateModel } from '../processModel/validate.ts';
import { nameSimilarity } from './assemble.ts';

export type ChangeKind = 'add' | 'update' | 'remove' | 'conflict';
export type ElementKind = 'role' | 'system' | 'step' | 'gateway' | 'event' | 'rule' | 'exception' | 'metric' | 'data' | 'question' | 'conflict' | 'meta';

export interface ProposedChange {
  id: string;
  kind: ChangeKind;
  element: ElementKind;
  /** The element in the current model (update, remove, conflict). */
  currentId?: string;
  /** The element in the extracted model (add, update, conflict). */
  extractedId?: string;
  label: string;
  detail: string;
  defaultSelected: boolean;
  /**
   * A conflict whose confirmed value quotes nothing (a person's word in The brief or "Tell us in your own words"):
   * ticked, it keeps the value and asks which is right, since a conflict quotes both sides.
   */
  asks?: true;
}

export interface ChangeSet {
  /** The current model had no content: the extraction is taken whole. */
  first: boolean;
  changes: ProposedChange[];
  /** Elements that matched and agree; their new sources are added without asking. */
  unchanged: number;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const sameName = (a: string, b: string) => norm(a) === norm(b);
/** A person's note that they took this out (`meta.takenOut`, `takeOut` in patch.ts), or undefined. */
const takenOutEntry = (m: ProcessModel, element: string, name: string) => m.meta.takenOut?.find(x => x.kind === element && sameName(x.name, name));
/** The line beside such an item in a later reading's review. */
export const takenOutLine = (at: string) =>
  `You took this out on ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}; the sources still name it. Tick it to bring it back.`;
const isEmpty = (m: ProcessModel) =>
  !m.steps.length && !m.roles.length && !m.systems.length && !m.rules.length && !m.exceptions.length && !m.meta.metrics.length &&
  !m.dataObjects.length && !m.gateways.length && !m.openQuestions.length && m.meta.objective.status === 'unknown' && m.meta.owner.status === 'unknown';
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const mergeRefs = (a: SourceRef[], b: SourceRef[]) => {
  const seen = new Set(a.map(r => `${r.sourceId}|${r.excerpt}`));
  return [...a, ...b.filter(r => !seen.has(`${r.sourceId}|${r.excerpt}`))];
};

interface Kind<T> {
  element: ElementKind;
  list(m: ProcessModel): T[];
  name(x: T): string;
  /** Similarity of two elements, 0 to 1. */
  same(a: T, b: T): number;
  /** The fields compared and copied, after mapping references. */
  fields: string[];
}

type Any = Record<string, any> & { id: string; status: string; sources: SourceRef[] };
const byName = (a: string, b: string) => (norm(a) === norm(b) ? 1 : nameSimilarity(a, b));

const KINDS: Kind<Any>[] = [
  { element: 'role', list: m => m.roles as Any[], name: x => x.name, same: (a, b) => byName(a.name, b.name), fields: ['name', 'kind', 'inScope'] },
  { element: 'system', list: m => m.systems as Any[], name: x => x.name, same: (a, b) => byName(a.name, b.name), fields: ['name', 'kind', 'access'] },
  { element: 'rule', list: m => m.rules as Any[], name: x => x.name, same: (a, b) => Math.max(byName(a.name, b.name), byName(a.condition, b.condition)), fields: ['name', 'condition', 'action'] },
  { element: 'exception', list: m => m.exceptions as Any[], name: x => x.name, same: (a, b) => byName(a.name, b.name), fields: ['name', 'kind', 'trigger', 'handling', 'routedToRoleId'] },
  { element: 'metric', list: m => m.meta.metrics as Any[], name: x => x.label, same: (a, b) => (norm(a.unit) === norm(b.unit) || !a.unit || !b.unit ? byName(a.label, b.label) : 0), fields: ['label', 'value', 'range', 'unit', 'period'] },
  { element: 'data', list: m => m.dataObjects as Any[], name: x => x.name, same: (a, b) => byName(a.name, b.name), fields: ['name', 'format', 'structured', 'classification'] },
  { element: 'event', list: m => m.events as Any[], name: x => x.name, same: (a, b) => (a.kind === b.kind ? (a.kind === 'start' ? 1 : byName(a.name, b.name)) : 0), fields: ['name'] },
  { element: 'gateway', list: m => m.gateways as Any[], name: x => x.question, same: (a, b) => byName(a.question, b.question), fields: ['question', 'type'] },
  { element: 'step', list: m => m.steps as Any[], name: x => x.name, same: (a, b) => byName(a.name, b.name), fields: ['name', 'description', 'roleIds', 'systemIds', 'taskType', 'ruleIds', 'exceptionIds'] },
];
const THRESHOLD = 0.75;
const PREFIX: Record<string, string> = { role: 'r', system: 'sys', rule: 'br', exception: 'x', metric: 'm', data: 'd', event: 'e', gateway: 'g', step: 's' };

/** Pairs extracted elements with current ones, best match first, each used once. */
function match<T extends Any>(kind: Kind<T>, current: T[], extracted: T[]): Map<string, string> {
  const pairs: [number, string, string][] = [];
  // Two elements that quote the same source text are the same element, whatever they are called now.
  const quotes = (x: T) => new Set(x.sources.map(r => `${r.sourceId}|${r.excerpt}`));
  for (const e of extracted) {
    const eq = quotes(e);
    for (const c of current) {
      const shared = c.sources.some(r => eq.has(`${r.sourceId}|${r.excerpt}`));
      const s = Math.max(kind.same(c, e), shared ? 0.9 : 0);
      if (s >= THRESHOLD) pairs.push([s, e.id, c.id]);
    }
  }
  pairs.sort((a, b) => b[0] - a[0]);
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const [, e, c] of pairs) if (!out.has(e) && !taken.has(c)) { out.set(e, c); taken.add(c); }
  return out;
}

interface Plan {
  first: boolean;
  /** extracted id -> current id, for every matched element of every kind. */
  map: Map<string, string>;
  changes: ProposedChange[];
  unchanged: number;
}

/** Maps reference fields of an extracted element into current ids (unmapped references are dropped). */
function mapRefs(x: Any, map: Map<string, string>): Any {
  const y = clone(x);
  for (const f of ['roleIds', 'systemIds', 'ruleIds', 'exceptionIds', 'stepIds']) if (Array.isArray(y[f])) y[f] = y[f].map((id: string) => map.get(id)).filter(Boolean);
  if (y.routedToRoleId) { const r = map.get(y.routedToRoleId); if (r) y.routedToRoleId = r; else delete y.routedToRoleId; }
  return y;
}

const ACCESS_WORDS: Record<string, string> = { confirmed: 'confirmed available', reported: 'reported, not confirmed', unknown: 'unknown', confirmed_absent: 'not available' };
/** One item of a list in words: an access route as "API API_X: confirmed available", a named thing by its name. Never raw data. */
function showItem(v: unknown): string {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.method === 'string' && typeof o.access === 'string') {
      const what = [o.method === 'api' || o.method === 'ui' ? o.method.toUpperCase() : o.method, typeof o.name === 'string' ? o.name : ''].filter(Boolean).join(' ');
      return `${what}: ${ACCESS_WORDS[o.access] ?? o.access}`;
    }
    for (const k of ['name', 'label', 'question', 'text', 'value']) if (typeof o[k] === 'string' && o[k]) return o[k] as string;
    return 'details';
  }
  return v === null || v === undefined ? 'unknown' : String(v);
}
const show = (v: unknown) => (Array.isArray(v) ? v.map(showItem).join('; ') || 'none' : showItem(v));

/** One way into an application, by its method and name, for matching across readings. */
const accessKey = (a: Any) => `${a.method}|${norm(String(a.name ?? ''))}`;
/** Ways in a person stated or recorded as an assumption: never replaced by a reading. */
const keptAccess = (a: Any) => a.status === 'user-confirmed' || a.status === 'assumed';
/** A person's answer that the API does named steps' work (`answerApiCoverage`), not an answer about the API as a whole. */
const stepCoverage = (a: Any) => a.method === 'api' && !a.name && a.status === 'user-confirmed' && Array.isArray(a.operations) && a.operations.length > 0 && !(a.sources ?? []).length;
/**
 * The extracted element as it would land on the current one: for an application, the ways in a person
 * gave stay as they are and the reading's same ways in are left out. Other kinds are unchanged.
 */
function landing(element: ElementKind, current: Any, extracted: Any): Any {
  if (element !== 'system' || !Array.isArray(current.access)) return extracted;
  const kept = (current.access as Any[]).filter(keptAccess);
  if (!kept.length) return extracted;
  // A person's answer that the API does certain steps' work (answerApiCoverage: no name, the steps' names as its
  // operations) is about those steps only: it is not the same way in as an unnamed API the sources name, and it is not
  // an answer about every API. Before, re-reading the same sources dropped every API they name (found by the walk of
  // a later reading, 12 December 2026).
  const said = kept.filter(a => !stepCoverage(a));
  const keys = new Set(said.map(accessKey));
  // A person's answer about the API covers every API way in (setSystemApi sets them all), named or not.
  const apiKept = said.some(a => a.method === 'api');
  const fresh = ((extracted.access ?? []) as Any[]).filter(a => !keys.has(accessKey(a)) && !(apiKept && a.method === 'api'));
  // In the current order: a kept way in stays where it is, a read one takes the place of its match, new ones go last.
  const used = new Set<Any>();
  const access: Any[] = [];
  for (const a of current.access as Any[]) {
    if (keptAccess(a)) { access.push(a); continue; }
    const same = fresh.find(x => !used.has(x) && accessKey(x) === accessKey(a));
    if (same) { used.add(same); access.push(same); }
  }
  access.push(...fresh.filter(x => !used.has(x)));
  return { ...extracted, access };
}

/**
 * What changed in one field, in words. For a list, only what was added and what went, never the whole
 * list twice (the owner's re-reading printed seventeen ways into SAP before and after).
 */
function changeText(f: string, before: unknown, after: unknown, showField: (f: string, v: unknown) => string): string {
  const label = f.replace(/Ids$/, 's');
  if (Array.isArray(before) && Array.isArray(after)) {
    const words = (v: unknown[]) => (/Ids$/.test(f) ? showField(f, v).split(', ').filter(x => x && x !== 'none') : v.map(showItem));
    const was = words(before), now = words(after);
    const added = now.filter(x => !was.includes(x)), gone = was.filter(x => !now.includes(x));
    if (!added.length && !gone.length) return `${label}: reordered`;
    return [`${label}:`, added.length ? `added ${added.join('; ')}` : '', gone.length ? `${added.length ? '; ' : ''}no longer ${gone.join('; ')}` : ''].join(' ').replace(/\s+/g, ' ').trim();
  }
  return `${label}: ${showField(f, before)} → ${showField(f, after)}`;
}

// ---- A re-reading must not pile up reworded questions (package B, pull request 5a; owner, 25 November 2026) -------
// Keyed on the draft, never on where the reading was started: once the draft has steps, every reading (Discovery's
// update or the Sources stage) follows these rules. A first reading (no steps yet) is unchanged: all its questions.
//   (a) A question on a field (who does a step, its application, an application's access, a figure's value, an
//       exception's route, the objective or the owner, …) is not added when a stored question, open, left with
//       someone or answered, is on the same field: one stored question per field, and a closed one stays closed.
//   (b) A question about the process as a whole is listed, not ticked: words alone cannot tell a rewording from a
//       new question, so the person ticks the ones to keep.
//   (c) A question about an element as a whole (a step, a rule, an exception…) is added when nothing is asked about
//       that element yet, and listed, not ticked, when a stored question already is.

/** What a re-reading does with one of its new questions. */
export type QuestionOffer = 'add' | 'offer-whole' | 'offer-element' | 'skip';

export const QUESTION_DETAIL: Record<Exclude<QuestionOffer, 'skip'>, string> = {
  add: 'New question from the reading',
  'offer-whole': 'New question from the reading, about the process as a whole: not ticked',
  'offer-element': 'New question from the reading; a question about this is already recorded: not ticked',
};

const sameTarget = (a: ElementTarget, b: ElementTarget) => a.kind === b.kind && (a.id ?? '') === (b.id ?? '') && (a.field ?? '') === (b.field ?? '');

export function questionOffer(current: ProcessModel, target: ElementTarget, map: ReadonlyMap<string, string>): QuestionOffer {
  if (!current.steps.length) return 'add';
  if (target.kind === 'meta' && !target.field) return 'offer-whole';
  // A target on an element the reading adds is new: nothing can be stored on it yet.
  if (target.id && !map.has(target.id)) return 'add';
  const here: ElementTarget = { ...target, ...(target.id ? { id: map.get(target.id)! } : {}) };
  const asked = current.openQuestions.some(x => sameTarget(x.target, here));
  if (target.field) return asked ? 'skip' : 'add';
  return asked ? 'offer-element' : 'add';
}

/** The review's line for what is listed and not ticked: "3 new questions about the process as a whole are not ticked: tick the ones to keep." */
export function notTickedLine(set: Pick<ChangeSet, 'changes'>): string | null {
  const whole = set.changes.filter(c => c.element === 'question' && c.detail === QUESTION_DETAIL['offer-whole']).length;
  const element = set.changes.filter(c => c.element === 'question' && c.detail === QUESTION_DETAIL['offer-element']).length;
  const parts = [
    whole ? `${whole} new ${whole === 1 ? 'question' : 'questions'} about the process as a whole` : '',
    element ? `${element} new ${element === 1 ? 'question' : 'questions'} about something already asked about` : '',
  ].filter(Boolean);
  if (!parts.length) return null;
  return `${parts.join(' and ')} ${whole + element === 1 ? 'is' : 'are'} not ticked: tick the ones to keep.`;
}

function plan(current: ProcessModel, extracted: ProcessModel): Plan {
  if (isEmpty(current)) {
    const changes: ProposedChange[] = KINDS.flatMap(k => k.list(extracted).map(x => ({ id: `add:${k.element}:${x.id}`, kind: 'add' as const, element: k.element, extractedId: x.id, label: k.name(x), detail: '', defaultSelected: true })));
    return { first: true, map: new Map(), changes, unchanged: 0 };
  }
  const map = new Map<string, string>();
  for (const k of KINDS) for (const [e, c] of match(k, k.list(current), k.list(extracted))) map.set(e, c);
  // Roles that a matched step uses are worth keeping even when renamed slightly; ids map once.
  const changes: ProposedChange[] = [];
  let unchanged = 0;
  const nameOfCurrent = (id: string) => {
    for (const k of KINDS) { const x = k.list(current).find(y => y.id === id); if (x) return k.name(x); }
    return id;
  };
  const showField = (f: string, v: unknown) => (Array.isArray(v) && /Ids$/.test(f) ? (v as string[]).map(nameOfCurrent).join(', ') || 'none' : show(v));

  for (const k of KINDS) {
    const cur = new Map(k.list(current).map(x => [x.id, x]));
    const matched = new Set<string>();
    for (const e of k.list(extracted)) {
      const cid = map.get(e.id);
      if (!cid) {
        // What a person took out and the sources still name is offered unticked, with when it was taken out.
        const out = takenOutEntry(current, k.element, k.name(e));
        changes.push({ id: `add:${k.element}:${e.id}`, kind: 'add', element: k.element, extractedId: e.id, label: k.name(e), detail: out ? takenOutLine(out.at) : 'New in the sources', defaultSelected: !out });
        continue;
      }
      matched.add(cid);
      const c = cur.get(cid)!;
      const mapped = landing(k.element, c, mapRefs(e, map));
      const diffs = k.fields.filter(f => JSON.stringify(c[f] ?? null) !== JSON.stringify(mapped[f] ?? null) && !(f === 'description' && !mapped[f]));
      if (!diffs.length) { unchanged++; continue; }
      const detail = diffs.map(f => changeText(f, c[f], mapped[f], showField)).join('; ');
      if (c.status === 'user-confirmed') {
        changes.push({ id: `conflict:${k.element}:${cid}`, kind: 'conflict', element: k.element, currentId: cid, extractedId: e.id, label: k.name(c), detail: `You confirmed this; the sources now say otherwise. ${detail}`, defaultSelected: true, ...(c.sources?.length ? {} : { asks: true as const }) });
      } else {
        changes.push({ id: `update:${k.element}:${cid}`, kind: 'update', element: k.element, currentId: cid, extractedId: e.id, label: k.name(c), detail, defaultSelected: true });
      }
    }
    for (const c of k.list(current)) {
      if (matched.has(c.id) || c.status === 'user-confirmed' || c.status === 'assumed' || k.element === 'event') continue;
      changes.push({ id: `remove:${k.element}:${c.id}`, kind: 'remove', element: k.element, currentId: c.id, label: k.name(c), detail: 'No longer found in the sources', defaultSelected: false });
    }
  }
  // Meta facts: fill unknowns; a confirmed value that differs becomes a conflict.
  for (const f of ['objective', 'owner'] as const) {
    const c = current.meta[f], e = extracted.meta[f];
    if (e.value === null || norm(String(c.value ?? '')) === norm(String(e.value))) continue;
    // An objective a person confirmed is never set against the sources (19 December 2026): a typed sentence and a read
    // one nearly always differ in words, so comparing them would ask at every reading. A later reading fills an
    // unknown objective, or changes one read before. The owner keeps the comparison.
    if (f === 'objective' && c.status === 'user-confirmed') continue;
    if (c.status === 'user-confirmed') changes.push({ id: `conflict:meta:${f}`, kind: 'conflict', element: 'meta', currentId: f, label: `Process ${f}`, detail: `You confirmed "${show(c.value)}"; the sources say "${show(e.value)}".`, defaultSelected: true, ...(c.sources.length ? {} : { asks: true as const }) });
    else changes.push({ id: `update:meta:${f}`, kind: 'update', element: 'meta', currentId: f, label: `Process ${f}`, detail: `${show(c.value)} → ${show(e.value)}`, defaultSelected: true });
  }
  // Questions and conflicts from the extraction that are new.
  for (const q of extracted.openQuestions) {
    if (current.openQuestions.some(x => nameSimilarity(x.question, q.question) >= 0.8)) continue;
    const offer = questionOffer(current, q.target, map);
    if (offer === 'skip') continue;
    changes.push({ id: `add:question:${q.id}`, kind: 'add', element: 'question', extractedId: q.id, label: q.question, detail: QUESTION_DETAIL[offer], defaultSelected: offer === 'add' });
  }
  for (const x of extracted.conflicts) {
    if (current.conflicts.some(y => nameSimilarity(y.summary, x.summary) >= 0.8)) continue;
    changes.push({ id: `add:conflict:${x.id}`, kind: 'add', element: 'conflict', extractedId: x.id, label: x.summary, detail: 'Sources disagree', defaultSelected: true });
  }
  return { first: false, map, changes, unchanged };
}

export function proposeChanges(current: ProcessModel, extracted: ProcessModel): ChangeSet {
  const p = plan(current, extracted);
  return { first: p.first, changes: p.changes, unchanged: p.unchanged };
}

/** The next model: the current one with the selected changes applied. It is validated before it is returned. */
export function applyChanges(current: ProcessModel, extracted: ProcessModel, selected: Set<string>): ProcessModel {
  const p = plan(current, extracted);
  if (p.first) {
    const next = clone(extracted);
    next.meta.name = current.meta.name;
    // What a person wants from the process is theirs, given before the first reading: it stays.
    if (current.meta.purpose) next.meta.purpose = clone(current.meta.purpose);
    // With it, the approach already decided and its reason (found by the journey test of 12 December 2026: a process
    // added as "already decided" kept "decided" without its approach, so the first reading was refused as invalid and
    // "Start the process from this" could not start it).
    if (current.meta.decidedApproach) next.meta.decidedApproach = clone(current.meta.decidedApproach);
    // So is the brief as it stood: the lines given in "Tell us in your own words" (whether the work is done
    // today, what the team has in mind) or read when a person asked. A reading brings no brief of its own
    // today; if one ever does, the lines already there win, as adoptBrief keeps a person's lines.
    if (current.meta.brief) next.meta.brief = { ...(next.meta.brief ?? {}), ...clone(current.meta.brief) };
    // And what a person kept as wanted in future, in a discovery session (package B): a reading never brings it.
    if (current.meta.wanted?.length) next.meta.wanted = clone(current.meta.wanted);
    // And what a person said of the process as a whole on the Assessment stage's inputs, which a process with no step
    // shows: the change expected and the answers for a typical step (found by the walk of everything said before a first
    // reading, 12 December 2026). A reading brings none today; if one ever does, a person's answers win.
    if (current.meta.profile) {
      const read = next.meta.profile ?? {}, mine = clone(current.meta.profile);
      next.meta.profile = { ...read, ...mine, ...(read.typical || mine.typical ? { typical: { ...(read.typical ?? {}), ...(mine.typical ?? {}) } } : {}) };
    }
    return checked(next);
  }
  let next = clone(current);
  const map = new Map(p.map);
  const on = (c: ProposedChange) => selected.has(c.id);
  const ex = (k: Kind<Any>, id: string) => k.list(extracted).find(x => x.id === id)!;
  const kindOf = (e: ElementKind) => KINDS.find(k => k.element === e)!;

  // 1. Additions get new ids first, so references between new elements resolve.
  const added: { change: ProposedChange; id: string }[] = [];
  for (const k of KINDS) {
    for (const c of p.changes.filter(x => x.kind === 'add' && x.element === k.element && on(x))) {
      const id = newId(next, PREFIX[k.element]);
      map.set(c.extractedId!, id);
      // Reserve the id so the next call to newId moves on.
      (k.list(next) as Any[]).push({ id, status: 'stated', sources: [] } as Any);
      added.push({ change: c, id });
    }
  }
  for (const { change, id } of added) {
    const k = kindOf(change.element);
    const list = k.list(next) as Any[];
    list[list.findIndex(x => x.id === id)] = { ...mapRefs(ex(k, change.extractedId!), map), id };
    // Ticked, what a person took out comes back, and its note goes.
    if (next.meta.takenOut && takenOutEntry(next, change.element, change.label)) {
      const left = next.meta.takenOut.filter(x => !(x.kind === change.element && sameName(x.name, change.label)));
      if (left.length) next.meta.takenOut = left;
      else delete next.meta.takenOut;
    }
  }

  // 2. Updates take the extraction's values and sources; conflicts are recorded, values kept.
  const conflicts: Conflict[] = [];
  for (const c of p.changes.filter(x => (x.kind === 'update' || x.kind === 'conflict') && x.element !== 'meta' && on(x))) {
    const k = kindOf(c.element);
    const list = k.list(next) as Any[];
    const i = list.findIndex(x => x.id === c.currentId);
    const e = landing(k.element, list[i], mapRefs(ex(k, c.extractedId!), map));
    if (c.kind === 'update') {
      const merged: Any = { ...list[i] };
      for (const f of k.fields) { if (e[f] === undefined) delete merged[f]; else merged[f] = e[f]; }
      merged.status = e.status;
      merged.sources = e.sources;
      list[i] = merged;
    } else {
      const cur = list[i];
      const field = k.fields.find(f => JSON.stringify(cur[f] ?? null) !== JSON.stringify(e[f] ?? null))!;
      const target = { kind: targetKind(c.element), id: cur.id, field } as ElementTarget;
      conflicts.push({ id: '', target, summary: `${k.name(cur)}: confirmed value differs from the sources`, values: [{ value: show(cur[field]), sources: cur.sources }, { value: show(e[field]), sources: e.sources }], resolution: null });
    }
  }
  for (const c of p.changes.filter(x => x.element === 'meta' && on(x))) {
    const f = c.currentId as 'objective' | 'owner';
    const e = extracted.meta[f];
    if (c.kind === 'update') next.meta[f] = clone(e);
    else conflicts.push({ id: '', target: { kind: 'meta', field: f }, summary: `Process ${f}: confirmed value differs from the sources`, values: [{ value: show(next.meta[f].value), sources: next.meta[f].sources }, { value: show(e.value), sources: e.sources }], resolution: null });
  }

  // 3. Flows that touch an added node, where both ends are known; a direct flow the new node now
  //    sits inside is removed so the step is inserted, not put in parallel.
  const addedIds = new Set(added.map(a => a.id));
  for (const f of extracted.flows) {
    const from = map.get(f.from), to = map.get(f.to);
    if (!from || !to || (!addedIds.has(from) && !addedIds.has(to))) continue;
    if (next.flows.some(x => x.from === from && x.to === to)) continue;
    const flow: Flow = { id: newId(next, 'f'), from, to };
    if (f.label !== undefined) flow.label = f.label;
    if (f.isException) flow.isException = true;
    next.flows.push(flow);
  }
  for (const a of added.filter(x => x.change.element === 'step' || x.change.element === 'gateway')) {
    const ins = next.flows.filter(f => f.to === a.id).map(f => f.from);
    const outs = next.flows.filter(f => f.from === a.id).map(f => f.to);
    next.flows = next.flows.filter(f => !(ins.includes(f.from) && outs.includes(f.to) && !extracted.flows.some(x => map.get(x.from) === f.from && map.get(x.to) === f.to)));
  }

  // 4. Questions and conflicts.
  for (const c of p.changes.filter(x => x.element === 'question' && on(x))) {
    const q = clone(extracted.openQuestions.find(x => x.id === c.extractedId)!);
    const t = q.target;
    if (t.id) { const id = map.get(t.id); if (!id) continue; t.id = id; }
    next.openQuestions.push({ ...q, id: newId(next, 'q') });
  }
  for (const c of p.changes.filter(x => x.element === 'conflict' && x.kind === 'add' && on(x))) {
    const k = clone(extracted.conflicts.find(x => x.id === c.extractedId)!);
    if (k.target.id) { const id = map.get(k.target.id); if (!id) continue; k.target.id = id; }
    next.conflicts.push({ ...k, id: newId(next, 'k') });
  }
  for (const k of conflicts) {
    const [mine, read] = k.values;
    if (mine!.sources.length) { next.conflicts.push({ ...k, id: newId(next, 'k') }); continue; }
    // A value a person confirmed with nothing quoted (The brief, the applications typed in "Tell us in your own words")
    // cannot stand in a conflict, which quotes both sides: the model was refused as invalid, and with it the whole
    // reading (found by the walk of everything said before a first reading, 12 December 2026). The value stays, and the
    // difference is asked as a question, as Discovery asks an answer against such a value (`answerAgainstConfirmed`).
    const label = k.summary.replace(/: confirmed value differs from the sources$/, '');
    const question = `${label}: you confirmed "${mine!.value}"; the sources say "${read!.value}". Which is right?`.slice(0, 400);
    const sameTarget = (t: ElementTarget) => t.kind === k.target.kind && t.id === k.target.id && t.field === k.target.field;
    if (next.openQuestions.some(q => q.status === 'open' && sameTarget(q.target) && q.question === question)) continue;
    const quote = read!.sources[0];
    next.openQuestions.push({
      id: newId(next, 'q'), target: k.target, question, whyItMatters: 'A value a person confirmed is never overwritten by a reading.', owner: null, status: 'open',
      ...(quote ? { raisedBy: { excerpt: quote.excerpt, sourceId: quote.sourceId, ...(quote.locator ? { locator: quote.locator } : {}) } } : {}),
    });
  }

  // 5. Agreeing matches gain the new sources without asking.
  for (const k of KINDS) {
    for (const e of k.list(extracted)) {
      const cid = p.map.get(e.id);
      if (!cid || p.changes.some(c => c.currentId === cid && c.element === k.element && c.kind !== 'add')) continue;
      const el = (k.list(next) as Any[]).find(x => x.id === cid);
      if (el && el.status !== 'user-confirmed') el.sources = mergeRefs(el.sources, e.sources);
    }
  }

  // 6. Removals, through the edit operations so references and flows are repaired.
  next = checked(next);
  for (const c of p.changes.filter(x => x.kind === 'remove' && on(x))) {
    if (c.element === 'step') next = removeStep(next, { stepId: c.currentId! }).model;
    else if (['role', 'system', 'rule', 'exception', 'data'].includes(c.element)) next = removeElement(next, { kind: c.element as 'role', id: c.currentId! }).model;
    else if (c.element === 'metric') next.meta.metrics = next.meta.metrics.filter(x => x.id !== c.currentId);
    else if (c.element === 'gateway') {
      next.gateways = next.gateways.filter(x => x.id !== c.currentId);
      next.flows = next.flows.filter(f => f.from !== c.currentId && f.to !== c.currentId);
    }
  }
  return checked(next);
}

function targetKind(e: ElementKind): ElementTarget['kind'] {
  return e === 'event' || e === 'question' || e === 'conflict' ? 'meta' : e as ElementTarget['kind'];
}

function checked(m: ProcessModel): ProcessModel {
  const v = validateModel(m);
  if (!v.valid) throw new Error(`The merged model is invalid: ${errorsOf(v).slice(0, 3).map(e => `${e.path} ${e.message}`).join('; ')}`);
  return m;
}
