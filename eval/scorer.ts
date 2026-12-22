// Scores an extracted Process Model against a hand-checked gold model.
// Pure: no file or network access. eval/run.ts loads the files.
import type { ProcessModel } from '../domain/processModel/types.ts';

export interface Targets {
  stepRecall: number;
  stepPrecision: number;
  roleAccuracy: number;
  systemAccuracy: number;
  verifiedExcerptRate: number;
  openQuestionRecall: number;
  apiOverclaims: number; // maximum allowed
}

export const DEFAULT_TARGETS: Targets = {
  stepRecall: 0.9,
  stepPrecision: 0.9,
  roleAccuracy: 0.85,
  systemAccuracy: 0.85,
  verifiedExcerptRate: 1,
  openQuestionRecall: 0.8,
  apiOverclaims: 0,
};

export interface Scorecard {
  stepRecall: number;
  stepPrecision: number;
  roleAccuracy: number;
  systemAccuracy: number;
  ruleRecall: number;
  exceptionRecall: number;
  metricRecall: number;
  openQuestionRecall: number;
  conflictRecall: number;
  /**
   * The process owner (18 December 2026): "found" when the reading names the gold's owner, "in a conflict" when it names
   * them among others it could not settle, "missed" when it names none, "wrong" when it names another, or any where the
   * gold has none. Reported, not a target.
   */
  ownerFound: OwnerFound;
  /**
   * The objective (19 December 2026): "found" when the reading's objective holds every keyword of the gold's
   * (`matchKeywords`, written by the case's generator), "asked" when it set none and asks what the process is for,
   * "missed" when it has none, "wrong" when it has another. Reported, not a target.
   */
  objectiveFound: ObjectiveFound;
  /** Candidate elements with at least one source excerpt. */
  provenanceRate: number;
  /** Excerpts found verbatim in the source text, of those whose source text was supplied. */
  verifiedExcerptRate: number;
  excerptsChecked: number;
  /** An access method marked 'confirmed' where the gold says it is not. */
  apiOverclaims: number;
  /** Roles and systems with no counterpart in the gold. Review them: invented or legitimately extra. */
  unmatchedEntities: string[];
  missedSteps: string[];
  extraSteps: string[];
  unverifiedExcerpts: { sourceId: string; excerpt: string }[];
  overclaims: string[];
  targetResults: { name: keyof Targets; value: number; target: number; pass: boolean }[];
  pass: boolean;
}

export type OwnerFound = 'found' | 'in a conflict' | 'missed' | 'wrong' | 'none named, rightly';
/** A name's first part, lower case: "Meera Iyer, Manager - Accounts Payable" and "Meera Iyer" are one owner. */
const ownerHead = (name: string) => name.split(/,|\(|\s[-–—]\s/)[0]!.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

export type ObjectiveFound = 'found' | 'asked' | 'missed' | 'wrong' | 'none named, rightly';
/** How the reading did on the process objective, against the gold's (`objectiveFound` above). */
export function objectiveFound(candidate: Pick<ProcessModel, 'meta' | 'openQuestions'>, gold: Pick<ProcessModel, 'meta'>): ObjectiveFound {
  const want = gold.meta.objective as { value: string | null; matchKeywords?: string[] };
  const got = candidate.meta.objective.status !== 'unknown' ? candidate.meta.objective.value : null;
  if (!want.value) return got ? 'wrong' : 'none named, rightly';
  const keywords = want.matchKeywords ?? tokens(want.value).slice(0, 2);
  if (got) return containsAll(got, keywords) ? 'found' : 'wrong';
  return candidate.openQuestions.some(q => q.target.kind === 'meta' && q.target.field === 'objective') ? 'asked' : 'missed';
}

/** How the reading did on the process owner, against the gold's (`ownerFound` above). */
export function ownerFound(candidate: Pick<ProcessModel, 'meta' | 'conflicts'>, gold: Pick<ProcessModel, 'meta'>): OwnerFound {
  const want = gold.meta.owner.value ? ownerHead(gold.meta.owner.value) : null;
  const named = candidate.meta.owner.value ? ownerHead(candidate.meta.owner.value) : null;
  const conflict = candidate.conflicts.find(k => k.target.kind === 'meta' && k.target.field === 'owner');
  const inConflict = (conflict?.values ?? []).map(v => ownerHead(v.value));
  if (!want) return named || inConflict.length ? 'wrong' : 'none named, rightly';
  if (named === want) return 'found';
  if (!named && inConflict.includes(want)) return 'in a conflict';
  return named || inConflict.length ? 'wrong' : 'missed';
}

const containsAll = (text: string, kws: string[]) => kws.every(k => text.toLowerCase().includes(k.toLowerCase()));
/** A hyphen read as a space ("department-head" is "department head"), for the expected questions' keywords only. */
const unhyphenated = (s: string) => s.replace(/[-\u2010\u2011]/g, ' ');

/**
 * Which expected open questions a list of questions finds: an expected question is found when one question, with why
 * it matters, holds all its keywords (`matchKeywords`, else the first two words of the question). A hyphen counts as a
 * space on both sides (22 December 2026: "department-head mapping" was not counted as the "department head" question).
 * The scorer's open question recall, and the facts replay's (eval/facts-replay), use this one rule.
 */
export function questionsFound(questions: readonly { question: string; whyItMatters?: string | null }[], gold: readonly { id: string; question: string; matchKeywords?: string[] }[]): { found: string[]; missed: string[] } {
  const texts = questions.map(q => unhyphenated(`${q.question} ${q.whyItMatters ?? ''}`));
  const found: string[] = [], missed: string[] = [];
  for (const q of gold) {
    const keywords = (q.matchKeywords ?? tokens(q.question).slice(0, 2)).map(unhyphenated);
    (texts.some(t => containsAll(t, keywords)) ? found : missed).push(q.id);
  }
  return { found, missed };
}

// ---- text similarity ---------------------------------------------------------------------
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'for', 'on', 'with', 'by', 'from', 'as', 'at', 'is', 'be', 'into', 'per']);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(t => t && !STOP.has(t))
    .map(t => (t.length > 5 && t.endsWith('ing') ? t.slice(0, -3) : t.length > 4 && t.endsWith('es') ? t.slice(0, -2) : t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t));
}

/** Dice coefficient over token sets. */
export function similarity(a: string, b: string): number {
  const x = new Set(tokens(a));
  const y = new Set(tokens(b));
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const t of x) if (y.has(t)) common++;
  return (2 * common) / (x.size + y.size);
}

type Named = { id: string; name: string; aliases?: string[] };
const names = (g: Named) => [g.name, ...(g.aliases ?? [])];
const best = (text: string, g: Named) => Math.max(...names(g).map(n => similarity(text, n)));

/** One-to-one greedy matching, highest similarity first. Returns gold id -> candidate id. */
export function matchByName(gold: Named[], candidate: { id: string; name: string }[], threshold = 0.5): Map<string, string> {
  const pairs: [number, string, string][] = [];
  for (const g of gold) for (const c of candidate) {
    const s = best(c.name, g);
    if (s >= threshold) pairs.push([s, g.id, c.id]);
  }
  pairs.sort((p, q) => q[0] - p[0]);
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const [, g, c] of pairs) if (!out.has(g) && !used.has(c)) { out.set(g, c); used.add(c); }
  return out;
}

type WithText = { id: string; name: string; text: string; aliases?: string[] };
/**
 * Rules and exceptions (owner, 20 November 2026): a candidate's score against a gold item is the better
 * of its name against the gold's name and aliases, and its name with its condition or trigger against the
 * gold's name with its condition or trigger. So a right name is not lost behind a long trigger. One-to-one
 * greedy matching, highest score first, as matchByName.
 */
export function matchByNameOrText(gold: WithText[], candidate: WithText[], threshold = 0.45): Map<string, string> {
  const pairs: [number, string, string][] = [];
  for (const g of gold) for (const c of candidate) {
    const s = Math.max(...names(g).map(n => similarity(c.name, n)), similarity(`${c.name} ${c.text}`, `${g.name} ${g.text}`));
    if (s >= threshold) pairs.push([s, g.id, c.id]);
  }
  pairs.sort((p, q) => q[0] - p[0]);
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const [, g, c] of pairs) if (!out.has(g) && !used.has(c)) { out.set(g, c); used.add(c); }
  return out;
}

const ratio = (n: number, d: number) => (d === 0 ? 1 : n / d);
const normalize = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();

// ---- scoring -----------------------------------------------------------------------------
export function score(gold: ProcessModel, candidate: ProcessModel, sourceTexts: Record<string, string> = {}, targets: Targets = DEFAULT_TARGETS): Scorecard {
  const g = gold as ProcessModel & Record<string, any>;

  // Roles and systems first, so steps can be compared on them.
  const roleMap = matchByName(g.roles, candidate.roles);
  const systemMap = matchByName(g.systems, candidate.systems);
  const candRoleToGold = new Map([...roleMap].map(([gid, cid]) => [cid, gid]));
  const candSysToGold = new Map([...systemMap].map(([gid, cid]) => [cid, gid]));
  const unmatchedEntities = [
    ...candidate.roles.filter(r => !candRoleToGold.has(r.id)).map(r => `role: ${r.name}`),
    ...candidate.systems.filter(s => !candSysToGold.has(s.id)).map(s => `system: ${s.name}`),
  ];

  const stepMap = matchByName(g.steps, candidate.steps);
  const candStep = new Map(candidate.steps.map(s => [s.id, s]));
  let roleHits = 0, systemScore = 0;
  for (const [gid, cid] of stepMap) {
    const gs = g.steps.find((s: any) => s.id === gid)!;
    const cs = candStep.get(cid)!;
    const cRoles = new Set(cs.roleIds.map(r => candRoleToGold.get(r) ?? `?${r}`));
    const gRoles = new Set<string>(gs.roleIds);
    if (gRoles.size === cRoles.size && [...gRoles].every(r => cRoles.has(r))) roleHits++;
    const cSys = new Set(cs.systemIds.map(s => candSysToGold.get(s) ?? `?${s}`));
    const gSys = new Set<string>(gs.systemIds);
    const union = new Set([...cSys, ...gSys]);
    systemScore += union.size === 0 ? 1 : [...gSys].filter(s => cSys.has(s)).length / union.size;
  }

  // Rules and exceptions match on the name (with the gold's aliases), or on the name with the condition or
  // trigger, whichever is closer (matchByNameOrText).
  const withText = <T extends { id: string; name: string; aliases?: string[] }>(xs: T[], extra: (x: T) => string) =>
    xs.map(x => ({ id: x.id, name: x.name, text: extra(x) ?? '', aliases: x.aliases }));
  const ruleMap = matchByNameOrText(withText<any>(g.rules, r => r.condition), withText(candidate.rules, r => r.condition), 0.45);
  const excMap = matchByNameOrText(withText<any>(g.exceptions, x => x.trigger), withText(candidate.exceptions, x => x.trigger), 0.45);

  // Metrics: same kind and a value inside the gold value or range (5% slack).
  let metricHits = 0;
  for (const m of g.meta.metrics) {
    const lo = (m.range?.[0] ?? m.value ?? NaN) * 0.95, hi = (m.range?.[1] ?? m.value ?? NaN) * 1.05;
    const hit = candidate.meta.metrics.some(c => c.kind === m.kind && [c.value, ...(c.range ?? [])].some(v => v !== null && v !== undefined && v >= lo && v <= hi));
    if (hit) metricHits++;
  }

  const qHits = questionsFound(candidate.openQuestions, g.openQuestions).found.length;
  const kTexts = candidate.conflicts.map(k => `${k.summary} ${k.values.map(v => v.value).join(' ')}`);
  const kHits = g.conflicts.filter((k: any) => kTexts.some(t => containsAll(t, k.matchKeywords ?? tokens(k.summary).slice(0, 1)))).length;

  // API overclaims: a named access method the gold does not treat as confirmed.
  const overclaims: string[] = [];
  for (const [gid, cid] of systemMap) {
    const gsys = g.systems.find((s: any) => s.id === gid)!;
    const csys = candidate.systems.find(s => s.id === cid)!;
    for (const ca of csys.access) {
      if (ca.access !== 'confirmed') continue;
      const ga = gsys.access.find((a: any) => a.method === ca.method && ((a.name && ca.name && a.name.toLowerCase() === ca.name.toLowerCase()) || (!a.name && !ca.name && similarity(a.operations.join(' '), ca.operations.join(' ')) >= 0.5)));
      if (ga && ga.access !== 'confirmed') overclaims.push(`${csys.name}: ${ca.name ?? ca.operations.join(', ')} is ${ga.access} in the gold`);
    }
  }

  // Provenance.
  const elements = [...candidate.steps, ...candidate.rules, ...candidate.exceptions, ...candidate.roles, ...candidate.systems];
  const withSource = elements.filter(e => e.sources?.some(s => s.excerpt?.trim())).length;
  const unverified: { sourceId: string; excerpt: string }[] = [];
  let checked = 0;
  const normTexts = Object.fromEntries(Object.entries(sourceTexts).map(([k, v]) => [k, normalize(v)]));
  for (const e of elements) for (const s of e.sources ?? []) {
    const text = normTexts[s.sourceId];
    if (text === undefined || !s.excerpt) continue;
    checked++;
    if (!text.includes(normalize(s.excerpt))) unverified.push({ sourceId: s.sourceId, excerpt: s.excerpt });
  }

  const card = {
    stepRecall: ratio(stepMap.size, g.steps.length),
    stepPrecision: ratio(stepMap.size, candidate.steps.length),
    roleAccuracy: ratio(roleHits, stepMap.size),
    systemAccuracy: ratio(systemScore, stepMap.size),
    ruleRecall: ratio(ruleMap.size, g.rules.length),
    exceptionRecall: ratio(excMap.size, g.exceptions.length),
    metricRecall: ratio(metricHits, g.meta.metrics.length),
    openQuestionRecall: ratio(qHits, g.openQuestions.length),
    conflictRecall: ratio(kHits, g.conflicts.length),
    ownerFound: ownerFound(candidate, g),
    objectiveFound: objectiveFound(candidate, g),
    provenanceRate: ratio(withSource, elements.length),
    verifiedExcerptRate: ratio(checked - unverified.length, checked),
    excerptsChecked: checked,
    apiOverclaims: overclaims.length,
    unmatchedEntities,
    missedSteps: g.steps.filter((s: any) => !stepMap.has(s.id)).map((s: any) => s.name),
    extraSteps: candidate.steps.filter(s => ![...stepMap.values()].includes(s.id)).map(s => s.name),
    unverifiedExcerpts: unverified,
    overclaims,
  };
  const targetResults = (Object.keys(targets) as (keyof Targets)[]).map(name => {
    const value = card[name];
    const target = targets[name];
    return { name, value, target, pass: name === 'apiOverclaims' ? value <= target : value >= target };
  });
  return { ...card, targetResults, pass: targetResults.every(t => t.pass) };
}
