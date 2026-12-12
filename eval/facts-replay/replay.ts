// The facts replay (round 2 of 11 to 12 December 2026, second chat, block 2; eval/README.md "The facts replay"):
// one answer of the extraction, the facts merge's conflicts and questions, asked again on the candidates of the
// made-up sample's stored extraction checks, so a change to that answer's instructions can be measured for about a
// third of what whole checks cost (claude/plan-fewer-questions-11-dec.md).
//
// How it asks, with no change to any server function: for each stored check it makes an extraction check run of its
// own (kind eval, case ap-invoice, ref "replay:conflicts-questions:<stored run>", status "merging"), puts the stored
// check's per-source passes on it as they were stored, and asks journey-extract for that one part of the facts merge,
// as a reading does (action "merge", which "facts", part "conflicts-questions"). journey-extract builds the listing
// from those passes and the sample's passages, sends it with the instructions it carries, holds back what the
// hold-back rule holds back, follows a cut-off answer into its two smaller ones, counts the tokens, and stores the
// answer. The facts merge then waits for its other two answers, which are never asked, so nothing is assembled. The
// replay reads the answer, ends the run with a line that says what it was, and scores it here.
//
// Pure, but for `Http`, which the runner passes in (run.ts). Reading the stored checks uses GET only.
import type { CandidateSet, SourceInfo, SourcePassOutput } from '../../domain/extract/candidates.ts';
import { buildCandidates, factsListing } from '../../domain/extract/candidates.ts';
import { FACTS_PARTS, isSplit, listingKinds } from '../../domain/extract/factsParts.ts';
import type { MergeFactsOutput } from '../../domain/extract/assemble.ts';
import type { IngestSegment } from '../../domain/ingest/segment.ts';
import { questionsFound } from '../scorer.ts';

/** The one answer the replay asks for. */
export const REPLAY_PART = 'conflicts-questions';
export const REPLAY_CASE = 'ap-invoice';
export const REPLAY_REF = (storedRun: string) => `replay:${REPLAY_PART}:${storedRun}`;
/** What a replay run's row says once it is read, so no one takes it for a reading or a check. */
export const REPLAY_ENDED = 'Not a reading: a replay of one answer of the facts merge (conflicts and questions), ended once read.';

export interface StoredRun {
  run: string; date: string; key: 'platform' | 'workspace'; start: 'pairs' | 'kinds';
  questions: number; conflicts: number; missed: string[]; assembledRecall: number;
  answerTokens: { input: number; output: number } | null;
}

/** A stored check's per-source passes, as journey-extract stored them (pass:facts:<source>, pass:steps:<source>). */
export interface StoredPasses { run: string; sources: { sourceId: string; facts: SourcePassOutput['facts']; steps: SourcePassOutput['steps'] }[] }

/** A source of the sample as a run keeps it in its input: the case's title and kind, its passages from this checkout. */
export interface ReplaySource extends SourceInfo { segments: IngestSegment[] }

const KINDS = ['roles', 'systems', 'interfaces', 'rules', 'exceptions', 'metrics', 'unknowns'] as const;

/**
 * What is wrong with a stored check's passes against the sample's passages, in words; empty when every source is the
 * sample's and every candidate cites a passage of it by its id, with its quote in that passage. This is what keeps
 * the replay on made-up text only.
 */
export function checkPasses(passes: StoredPasses, sources: readonly ReplaySource[]): string[] {
  const problems: string[] = [];
  const byId = new Map(sources.map(s => [s.sourceId, new Map(s.segments.map(x => [x.id, x.text]))]));
  for (const s of sources) if (!passes.sources.some(p => p.sourceId === s.sourceId)) problems.push(`${passes.run}: no passes for ${s.sourceId}`);
  for (const p of passes.sources) {
    const segs = byId.get(p.sourceId);
    if (!segs) { problems.push(`${passes.run}: ${p.sourceId} is not a source of the sample`); continue; }
    const items = [...KINDS.flatMap(k => (p.facts?.[k] ?? []) as any[]), ...((p.steps?.steps ?? []) as any[]), ...((p.steps?.decisions ?? []) as any[])];
    for (const x of items) {
      const text = segs.get(String(x?.segmentId));
      if (text === undefined) problems.push(`${passes.run}: ${p.sourceId} cites a passage it does not have`);
      else if (typeof x.excerpt === 'string' && !squash(text).includes(squash(x.excerpt))) problems.push(`${passes.run}: ${p.sourceId} quotes words its passage does not hold`);
    }
  }
  return problems;
}
const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** The candidates the answer is given, numbered as journey-extract numbers them. */
export function candidateSet(passes: StoredPasses, sources: readonly ReplaySource[]): CandidateSet {
  const outputs: SourcePassOutput[] = passes.sources.map(p => ({ sourceId: p.sourceId, facts: p.facts, steps: p.steps }));
  return buildCandidates(sources.map(({ segments: _s, ...info }) => info), outputs, sources.flatMap(s => s.segments));
}

/** The listing the answer is given: the whole facts listing, as for every answer that finds conflicts or questions. */
export const replayListing = (set: CandidateSet) => factsListing(set, listingKinds(REPLAY_PART) ?? undefined);

/** The replay run's row (extraction_runs), made with the project's server key as an extraction check's is. */
export function replayRow(stored: Pick<StoredRun, 'run'>, sources: readonly ReplaySource[], tokenHash: string, workspaceId?: string) {
  return {
    kind: 'eval', case_id: REPLAY_CASE, ref: REPLAY_REF(stored.run), status: 'merging', token_hash: tokenHash,
    input: { sources, factsStart: 'pairs' },
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
  };
}

/** The stored passes as the replay run's parts, as journey-extract stores a pass (`{ data, dropped }`). */
export const passRows = (runId: string, passes: StoredPasses) => passes.sources.flatMap(p => [
  { run_id: runId, part: `pass:facts:${p.sourceId}`, output: { data: p.facts, dropped: [] } },
  { run_id: runId, part: `pass:steps:${p.sourceId}`, output: { data: p.steps, dropped: [] } },
]);

/** The answer, once journey-extract has stored it: followed through a cut-off answer to the two that replaced it. */
export type Answer =
  | { state: 'answered'; questions: MergeFactsOutput['questions']; conflicts: MergeFactsOutput['conflicts']; usage: { input: number; output: number }; split: boolean }
  | { state: 'waiting' };

export function answerOf(stored: Readonly<Record<string, unknown>>): Answer {
  const usage = { input: 0, output: 0 };
  const leaves: string[] = [];
  let split = false;
  const walk = (name: string, depth: number): boolean => {
    const s = stored[name] as { data?: Partial<MergeFactsOutput>; usage?: { input: number; output: number } } | undefined;
    if (!s) return false;
    usage.input += s.usage?.input ?? 0;
    usage.output += s.usage?.output ?? 0;
    if (isSplit(s)) {
      split = true;
      return depth < 2 && s.splitInto.length > 0 && s.splitInto.every(c => Object.hasOwn(FACTS_PARTS, c) && walk(c, depth + 1));
    }
    if (!s.data) return false;
    leaves.push(name);
    return true;
  };
  if (!walk(REPLAY_PART, 0)) return { state: 'waiting' };
  const pick = <K extends 'questions' | 'conflicts'>(k: K) => leaves.flatMap(l => {
    const list = (stored[l] as { data: Partial<MergeFactsOutput> }).data[k];
    return Array.isArray(list) ? list : [];
  }) as MergeFactsOutput[K];
  return { state: 'answered', questions: pick('questions'), conflicts: pick('conflicts'), usage, split };
}

export interface Replayed { stored: string; questions: number; conflicts: number; found: string[]; missed: string[]; usage: { input: number; output: number }; split: boolean }

/** A replayed answer scored: counts, and the sample's expected questions it finds by the scorer's rule. */
export function scoreAnswer(stored: string, answer: Extract<Answer, { state: 'answered' }>, gold: readonly { id: string; question: string; matchKeywords?: string[] }[]): Replayed {
  const { found, missed } = questionsFound(answer.questions, gold);
  return { stored, questions: answer.questions.length, conflicts: answer.conflicts.length, found, missed, usage: answer.usage, split: answer.split };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const range = (xs: number[]) => (xs.length ? `${Math.min(...xs)} to ${Math.max(...xs)}` : '—');
const one = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : '—');

/** What one replay of the answer costs, from what the stored answers cost on the platform key, one answer each. */
export function answerCost(stored: readonly StoredRun[]): { input: number; output: number; total: number; answers: number } {
  const xs = stored.filter(s => s.key === 'platform' && s.start === 'pairs' && s.answerTokens).map(s => s.answerTokens!);
  const input = Math.round(mean(xs.map(x => x.input)));
  const output = Math.round(mean(xs.map(x => x.output)));
  return { input, output, total: input + output, answers: xs.length };
}

/** The table printed after a replay: each stored check beside its replay, then the means, ranges and recall. */
export function scorecard(stored: readonly StoredRun[], replayed: readonly Replayed[], expected: number): string[] {
  const lines = ['Check     | stored: questions, conflicts, found | replay: questions, conflicts, found, tokens in/out'];
  for (const s of stored) {
    const rs = replayed.filter(r => r.stored === s.run);
    const shown = rs.length ? rs.map(r => `${r.questions}, ${r.conflicts}, ${r.found.length}/${expected}, ${r.usage.input}/${r.usage.output}${r.split ? ' (split)' : ''}`).join('; ') : 'not replayed';
    lines.push(`${s.run.slice(0, 8)}  | ${s.questions}, ${s.conflicts}, ${expected - s.missed.length}/${expected} | ${shown}`);
  }
  const asked = replayed.length ? stored.filter(s => replayed.some(r => r.stored === s.run)) : [...stored];
  const sq = asked.map(s => s.questions), rq = replayed.map(r => r.questions);
  lines.push('');
  lines.push(`Questions: stored mean ${one(mean(sq))} (${range(sq)}); replayed mean ${one(mean(rq))} (${range(rq)}).`);
  lines.push(`Conflicts: stored ${range(asked.map(s => s.conflicts))}; replayed ${range(replayed.map(r => r.conflicts))}.`);
  lines.push(`Expected questions found by the answer's own questions: stored ${range(asked.map(s => expected - s.missed.length))} of ${expected}; replayed ${range(replayed.map(r => r.found.length))} of ${expected}.`);
  const missedBy = (list: readonly { missed: readonly string[] }[]) => {
    const ids = [...new Set(list.flatMap(r => r.missed))].sort();
    return ids.length ? ids.map(id => `${id} (${list.filter(r => r.missed.includes(id)).length})`).join(', ') : 'none';
  };
  lines.push(`Missed: stored ${missedBy(asked)}${replayed.length ? `; replayed ${missedBy(replayed)}` : ''}.`);
  if (replayed.length) lines.push(`Tokens: ${replayed.reduce((a, r) => a + r.usage.input, 0)} in, ${replayed.reduce((a, r) => a + r.usage.output, 0)} out.`);
  return lines;
}

// ---------- talking to the project ----------

/** The calls the runner makes: the project's REST API with its server key, and journey-extract. */
export interface Http {
  get(path: string): Promise<unknown>;
  post(path: string, body: unknown, prefer?: string): Promise<unknown>;
  patch(path: string, body: unknown): Promise<unknown>;
  extract(body: Record<string, unknown>): Promise<number>;
}

/** Reads a stored check's passes, with GET only. */
export async function readPasses(http: Pick<Http, 'get'>, run: string): Promise<StoredPasses> {
  if (!/^[0-9a-f-]{36}$/.test(run)) throw new Error('A stored check is named by its id.');
  const rows = await http.get(`extraction_run_parts?run_id=eq.${run}&part=like.pass:*&select=part,output`) as { part: string; output: { data: unknown } }[];
  const bySource = new Map<string, StoredPasses['sources'][number]>();
  for (const r of rows) {
    const m = /^pass:(facts|steps):(.+)$/.exec(r.part);
    if (!m) continue;
    const s = bySource.get(m[2]) ?? { sourceId: m[2], facts: undefined as never, steps: undefined as never };
    if (m[1] === 'facts') s.facts = r.output.data as SourcePassOutput['facts'];
    else s.steps = r.output.data as SourcePassOutput['steps'];
    bySource.set(m[2], s);
  }
  return { run, sources: [...bySource.values()].sort((a, b) => a.sourceId.localeCompare(b.sourceId)) };
}

/**
 * One replay: the run, its passes, the one answer asked for, read back, and the run ended. Returns the answer, or
 * a short reason it has none (the answer failed, or did not come within the wait).
 */
export async function replayOnce(http: Http, opts: {
  stored: StoredRun; passes: StoredPasses; sources: readonly ReplaySource[]; token: string; tokenHash: string;
  workspaceId?: string; wait: (ms: number) => Promise<void>; timeoutMs?: number;
}): Promise<{ answer: Extract<Answer, { state: 'answered' }> } | { failed: string }> {
  const [row] = await http.post('extraction_runs', replayRow(opts.stored, opts.sources, opts.tokenHash, opts.workspaceId), 'return=representation') as { id: string }[];
  const runId = row.id;
  try {
    await http.post('extraction_run_parts', passRows(runId, opts.passes), 'return=minimal');
    const status = await http.extract({ action: 'merge', runId, token: opts.token, which: 'facts', part: REPLAY_PART });
    if (status !== 202) return { failed: `journey-extract did not take the request (${status})` };
    const until = Date.now() + (opts.timeoutMs ?? 6 * 60_000);
    for (;;) {
      await opts.wait(10_000);
      const parts = await http.get(`extraction_run_parts?run_id=eq.${runId}&part=like.facts:*&select=part,output`) as { part: string; output: unknown }[];
      const answer = answerOf(Object.fromEntries(parts.map(p => [p.part.slice('facts:'.length), p.output])));
      if (answer.state === 'answered') return { answer };
      const [run] = await http.get(`extraction_runs?id=eq.${runId}&select=status`) as { status: string }[];
      if (run?.status === 'failed') return { failed: 'the answer failed (see the run in extraction_runs)' };
      if (Date.now() > until) return { failed: 'no answer within the wait' };
    }
  } finally {
    // Ended either way, so the run is never taken for a reading under way; a failed one keeps its own line.
    await http.patch(`extraction_runs?id=eq.${runId}&status=eq.merging`, { status: 'failed', error: REPLAY_ENDED });
  }
}
