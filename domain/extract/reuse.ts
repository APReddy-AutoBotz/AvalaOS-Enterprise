// A failed reading goes on from where it stopped (night of 10 December 2026, second chat, block 4). A reading that
// fails late has paid for every source's passes; "Read it again" paid for them again. A new reading of a process now
// takes over the passes of the last failed reading of the same process, when nothing about them can differ: the same
// source, passage for passage, read by the same reading code on the same AI model, recently. When in any doubt, it
// reads afresh. Pure: journey-extract reads the failed run and its parts, and stores what this returns.
import { sourceFacts, sourceSteps } from './tasks.ts';

/** Raise by hand when the code around the passes changes (how passages are sent, checked or stored). */
export const PASS_CODE = '2026-12-10.1';

/** How recent a failed reading must be for its passes to be taken over. */
export const REUSE = { maxAgeMs: 24 * 60 * 60 * 1000 } as const;

/**
 * What the reading version is made from, as one string the function hashes: the two pass tasks as the AI is asked
 * them, the pass code above, and the AI provider, model, address and default reasoning effort the run uses (never
 * the key). Any change to one gives another
 * version, so passes read by other instructions or another model are never taken over.
 */
export function readingVersionText(conn: { provider: string; model: string; endpoint: string | null; effort?: string | null }): string {
  const task = (t: typeof sourceFacts) => ({ id: t.id, instructions: t.instructions, schema: t.schema, maxOutputTokens: t.maxOutputTokens, verifyArrays: t.verifyArrays, reasoningEffort: t.reasoningEffort ?? null });
  return JSON.stringify({ pass: PASS_CODE, facts: task(sourceFacts), steps: task(sourceSteps), provider: conn.provider, model: conn.model, endpoint: conn.endpoint ?? null, effort: conn.effort ?? null });
}

/** A source as a run keeps it in its input. */
export interface RunSource { sourceId: string; title: string; kind: string; inferred?: boolean; segments: readonly { id: string; text: string; kind?: string; locator?: unknown }[] }

/** The same source, passage for passage: key, title, kind, the inferred mark, and every passage's id, kind, place and words. */
export function sameSource(a: RunSource, b: RunSource): boolean {
  if (a.sourceId !== b.sourceId || a.title !== b.title || a.kind !== b.kind || Boolean(a.inferred) !== Boolean(b.inferred)) return false;
  if (!Array.isArray(a.segments) || !Array.isArray(b.segments) || a.segments.length !== b.segments.length) return false;
  return a.segments.every((x, i) => {
    const y = b.segments[i]!;
    return x.id === y.id && x.text === y.text && (x.kind ?? null) === (y.kind ?? null) && JSON.stringify(x.locator ?? null) === JSON.stringify(y.locator ?? null);
  });
}

export interface FailedRun {
  id: string; status: string; kind: string; createdAt: string;
  input: { readingVersion?: string; sources?: RunSource[] } | null;
}
export interface StoredPart { part: string; output: any }
export interface Usage { input: number; output: number }

/** A pass taken over: its name, what it stores in the new run, the run it came from and the tokens it saved. */
export interface ReusedPass { part: string; sourceId: string; pass: 'facts' | 'steps'; from: string; saved: Usage; output: Record<string, unknown> }

const PASS = /^pass:(facts|steps):(.+)$/;
const isUsage = (u: any): u is Usage => u && Number.isFinite(u.input) && Number.isFinite(u.output) && u.input >= 0 && u.output >= 0;

/**
 * The passes of a failed reading a new reading may take over. Every condition must hold, else none of that pass:
 * - the earlier run failed, is a process reading, and began within REUSE.maxAgeMs;
 * - it has the same reading version as the new one (a run from before versions has none, so nothing is taken);
 * - the part is a pass that stored its data and the tokens it used (or, taken over itself, what it saved);
 * - its source is among the new reading's sources and is the same source, passage for passage. A source changed
 *   since, or archived since, is not, so its passes are read afresh.
 */
export function reusablePasses(a: { now: Date; version: string; sources: readonly RunSource[]; failed: FailedRun | null; parts: readonly StoredPart[] }): ReusedPass[] {
  const f = a.failed;
  if (!f || f.status !== 'failed' || f.kind !== 'process' || !a.version) return [];
  const age = a.now.getTime() - Date.parse(f.createdAt);
  if (!(age >= 0 && age <= REUSE.maxAgeMs)) return [];
  if (!f.input || f.input.readingVersion !== a.version) return [];
  const before = new Map((f.input.sources ?? []).map(s => [s.sourceId, s]));
  const out: ReusedPass[] = [];
  for (const p of a.parts) {
    const m = PASS.exec(p.part);
    if (!m) continue;
    const pass = m[1] as 'facts' | 'steps', sourceId = m[2]!;
    const now = a.sources.find(s => s.sourceId === sourceId), then = before.get(sourceId);
    if (!now || !then || !sameSource(now, then)) continue;
    const o = p.output;
    if (!o || typeof o !== 'object' || !o.data || typeof o.data !== 'object') continue;
    const saved = isUsage(o.saved) ? o.saved : isUsage(o.usage) ? o.usage : null;
    if (!saved) continue;
    const from = typeof o.reusedFrom === 'string' ? o.reusedFrom : f.id;
    out.push({ part: p.part, sourceId, pass, from, saved, output: { data: o.data, dropped: Array.isArray(o.dropped) ? o.dropped : [], usage: { input: 0, output: 0 }, reusedFrom: from, saved } });
  }
  return out;
}

/** The passes a new reading must still read: two for every source, less those taken over. */
export function passesLeft(sourceIds: readonly string[], reused: readonly ReusedPass[]): { sourceId: string; pass: 'facts' | 'steps' }[] {
  const taken = new Set(reused.map(r => r.part));
  return sourceIds.flatMap(sourceId => (['facts', 'steps'] as const).filter(pass => !taken.has(`pass:${pass}:${sourceId}`)).map(pass => ({ sourceId, pass })));
}

/** For the run's report: each pass taken over, from which run, and the tokens it saved, with the total. */
export function reusedReport(parts: readonly StoredPart[]): { passes: { part: string; from: string; saved: Usage }[]; savedTokens: number } {
  const passes = parts.filter(p => PASS.test(p.part) && typeof p.output?.reusedFrom === 'string' && isUsage(p.output?.saved))
    .map(p => ({ part: p.part, from: p.output.reusedFrom as string, saved: p.output.saved as Usage }));
  return { passes, savedTokens: passes.reduce((n, p) => n + p.saved.input + p.saved.output, 0) };
}
