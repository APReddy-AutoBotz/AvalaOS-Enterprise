// The review pass sees the merged step list and returns corrections: merge a step into another,
// or remove one that is not an activity of the process. Corrections are applied here, by rule:
// merged steps pool their candidates and systems; removed steps are bypassed in the flow.
import { procedureSection, type Candidate, type CandidateSet } from './candidates.ts';
import { locatorLabel } from '../ingest/segment.ts';
import type { MergeFlowOutput } from './assemble.ts';
import { memberReader } from './members.ts';

export interface ReviewOutput {
  merges: { step: string; into: string; reason: string }[];
  removals: { step: string; kind: 'outcome' | 'outside_scope' | 'not_an_activity'; reason: string }[];
}

/** At most this share of the steps may be changed by one review; the rest is ignored. */
export const MAX_REVIEW_SHARE = 0.4;

const clip = (s: unknown, n: number) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export function reviewListing(flow: MergeFlowOutput, set: CandidateSet): string {
  // Members by id or by the place the listing prints, as assembly reads them (members.ts).
  const reader = memberReader(set);
  const role = new Map(flow.roles.map(r => [r.key, r.name]));
  const steps = flow.steps.map(s => {
    const from = reader.readAll(s.members, ['step']).map(c => `"${clip(c.data.name, 60)}" (${c.sourceId})`);
    const shown = from.slice(0, 5).join(', ') + (from.length > 5 ? `, and ${from.length - 5} more` : '');
    return `${s.key} ${clip(s.name, 80)} — ${clip(s.description, 160)} | roles: ${s.roles.map(k => role.get(k) ?? k).join(', ') || '—'} | from: ${shown || '—'}`;
  });
  return [
    `STEPS IN PROCESS ORDER (${flow.steps.length})`, ...steps,
    '', 'DECISIONS', ...flow.gateways.map(g => `${g.key} ${clip(g.question, 100)}`),
    '', 'EVENTS', ...flow.events.map(e => `${e.key} ${e.kind}: ${clip(e.name, 80)}`),
  ].join('\n');
}

/** True when every way out of the step goes to an end event: the case ends with it. */
function endsCase(key: string, flow: Pick<MergeFlowOutput, 'events' | 'flows'>): boolean {
  const ends = new Set(flow.events.filter(e => e.kind === 'end').map(e => e.key));
  const outs = flow.flows.filter(f => f.from === key);
  return outs.length > 0 && outs.every(f => ends.has(f.to));
}

/**
 * True when a flowchart draws the step as a task of its own right before the case ends: one of its members is a
 * flowchart's step, and every way out of the step goes to an end event. The flow merge keeps such a task as a step
 * (#616, "Return invoice to vendor"); the review must not take it out again as an outcome. Both ap-invoice checks
 * after the twenty-sixth release lost the step here (20 December 2026); in 33 stored checks this is true of that
 * step and of no step the review removed besides.
 */
export function drawnBeforeEnd(key: string, flow: Pick<MergeFlowOutput, 'steps' | 'events' | 'flows'>, set: CandidateSet): boolean {
  const step = flow.steps.find(s => s.key === key);
  if (!step) return false;
  if (!endsCase(key, flow)) return false;
  const flowchart = new Set(set.sources.filter(s => /^flowchart/i.test(s.kind)).map(s => s.sourceId));
  return memberReader(set).readAll(step.members, ['step']).some(c => flowchart.has(c.sourceId));
}

/**
 * The kinds of source that are a written document, where a procedure stands: what an upload is called (FORMAT_LABEL in
 * domain/workspace/sources.ts: a Word file, a PDF, a text or Markdown file) and the extraction check's own labels. Not a
 * transcript, an email, slides, a spreadsheet, a flowchart, or a person's own words or answers.
 */
const WRITTEN_DOCUMENT = /^(word document|pdf|text|standard operating procedure|policy)$/i;

/**
 * The first procedure paragraph that `key` rests on and no other of these steps does, or null. A procedure paragraph is
 * a passage of a written document that stands under a heading or a numbered section. Notes typed without either are not
 * one. Members of one passage share its place, so the place is the paragraph.
 */
export function onlyStepOnParagraph(key: string, steps: Pick<MergeFlowOutput['steps'][number], 'key' | 'members'>[], set: CandidateSet): Candidate | null {
  const reader = memberReader(set);
  const written = new Set(set.sources.filter(s => WRITTEN_DOCUMENT.test(s.kind.trim())).map(s => s.sourceId));
  const paragraphs = (members: string[]) => new Map(reader.readAll(members, ['step'])
    .filter(c => written.has(c.sourceId) && (c.ref.locator.section || c.ref.locator.heading))
    .map(c => [JSON.stringify([c.sourceId, Object.entries(c.ref.locator).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))]), c]));
  const mine = paragraphs(steps.find(s => s.key === key)?.members ?? []);
  for (const s of steps) if (s.key !== key) for (const p of paragraphs(s.members).keys()) mine.delete(p);
  return [...mine.values()][0] ?? null;
}

/**
 * Applies the review. With the candidate set, a correction is refused when it would make a numbered
 * procedure section disappear: the step is the only one built from that section, and a removal is refused
 * for a task a flowchart draws right before the end of the case (`drawnBeforeEnd`) unless it is outside the scope.
 * A removal as an "outcome" is also refused when the step ends the case and is the only one that rests on a procedure
 * paragraph (`onlyStepOnParagraph`): taking it out would drop that sentence of the procedure from the process. The
 * refunds check of 22 December 2026 lost "Pass the request to the seller" this way; rejecting a duplicate invoice shares
 * its paragraph with the check for duplicates, so it is still removed (owner's yes, 22 December 2026).
 */
export function applyReview(flow: MergeFlowOutput, review: ReviewOutput, set?: CandidateSet): { flow: MergeFlowOutput; applied: string[]; skipped: string[] } {
  const out: MergeFlowOutput = structuredClone(flow);
  const reader = memberReader(set ?? { sources: [], items: [] });
  const sectionsOf = (members: string[]) => new Set(reader.readAll(members, ['step']).map(c => procedureSection(c)).filter((x): x is string => !!x));
  /** True when `key` is the only remaining step built from one of its procedure sections. */
  const ownsSection = (key: string) => {
    const mine = sectionsOf(steps.get(key)?.members ?? []);
    for (const sec of mine) if (![...steps.values()].some(o => o.key !== key && sectionsOf(o.members).has(sec))) return sec;
    return null;
  };
  const applied: string[] = [];
  const skipped: string[] = [];
  const steps = new Map(out.steps.map(s => [s.key, s]));
  let budget = Math.floor(out.steps.length * MAX_REVIEW_SHARE);
  const mergedInto = new Map<string, string>();
  const resolve = (k: string) => { let x = k; for (let i = 0; i < 20 && mergedInto.has(x); i++) x = mergedInto.get(x)!; return x; };

  for (const m of review.merges ?? []) {
    const src = steps.get(m.step);
    const target = steps.get(resolve(m.into));
    if (!src || !target || src === target || mergedInto.has(m.step) || budget <= 0) { skipped.push(`merge ${m.step} into ${m.into}`); continue; }
    const sec = ownsSection(src.key);
    if (sec) { skipped.push(`merge ${m.step} into ${m.into}: it is the only step for procedure section ${sec}`); continue; }
    target.members = [...new Set([...target.members, ...src.members])];
    target.systems = [...new Set([...target.systems, ...src.systems])];
    if (!target.roles.length) target.roles = [...src.roles];
    mergedInto.set(src.key, target.key);
    steps.delete(src.key);
    budget--;
    applied.push(`merged "${src.name}" into "${target.name}": ${m.reason}`);
  }
  out.flows = out.flows.map(f => ({ ...f, from: resolve(f.from), to: resolve(f.to) }));

  for (const r of review.removals ?? []) {
    const s = steps.get(r.step);
    if (!s || budget <= 0) { skipped.push(`remove ${r.step}`); continue; }
    const sec = ownsSection(s.key);
    if (sec) { skipped.push(`remove ${r.step}: it is the only step for procedure section ${sec}`); continue; }
    if (set && r.kind !== 'outside_scope' && drawnBeforeEnd(s.key, out, set)) { skipped.push(`remove ${r.step}: a flowchart draws it as a task before the case ends`); continue; }
    const alone = set && r.kind === 'outcome' && endsCase(s.key, out) ? onlyStepOnParagraph(s.key, [...steps.values()], set) : null;
    if (alone) { skipped.push(`remove ${r.step}: it is the only step for a paragraph of the procedure (${alone.sourceId}, ${locatorLabel(alone.ref.locator)})`); continue; }
    const ins = out.flows.filter(f => f.to === s.key);
    const outs = out.flows.filter(f => f.from === s.key);
    out.flows = out.flows.filter(f => f.to !== s.key && f.from !== s.key);
    for (const i of ins) for (const o of outs) out.flows.push({ from: i.from, to: o.to, label: i.label || o.label });
    steps.delete(s.key);
    budget--;
    applied.push(`removed "${s.name}" (${r.kind}): ${r.reason}`);
  }

  out.steps = out.steps.filter(s => steps.has(s.key));
  const seen = new Set<string>();
  out.flows = out.flows.filter(f => {
    const k = `${f.from}>${f.to}`;
    if (f.from === f.to || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { flow: out, applied, skipped };
}
