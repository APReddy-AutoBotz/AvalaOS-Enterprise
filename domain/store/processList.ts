// My work, Processes and the Portfolio in one read (plan `claude/plan-12-to-13-dec.md`, third chat, block 2; #431's
// finding 1). The database function `process_list_facts` (migration of the same name, not applied) returns, for every
// process of a workspace, what the three lists read today one process at a time. Pure rules here, shared by the
// in-browser store and the tests: the history the effort counts need, and the joined row read back.
import type { ProcessModel } from '../processModel/types.ts';

export interface HistoryEdit { origin: string; summary: string; createdAt: string }

/** The edit kinds the effort counts look for (`effortOf` in domain/work/effort.ts), in the order the function returns them. */
const KINDS: ((e: HistoryEdit) => boolean)[] = [
  e => /^Started from a typical/.test(e.summary),
  e => e.origin === 'extraction' || e.origin === 'import' || e.origin === 'diagram',
  e => e.origin === 'user',
];

/**
 * The earliest edit of each kind the effort counts look for: the first start from a typical process, the first
 * reading (extraction, import or diagram) and the first edit by a person. `edits` in History's order (newest first,
 * then the higher number first), as `model_history` gives them; among edits at the same time, the one History lists
 * first, as `effortOf`'s stable sort keeps it. `effortOf` gives the same with these as with every edit.
 */
export function firstEdits(edits: readonly HistoryEdit[]): HistoryEdit[] {
  const byTime = [...edits].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const out: HistoryEdit[] = [];
  for (const kind of KINDS) {
    const e = byTime.find(kind);
    if (e) out.push({ origin: e.origin, summary: e.summary, createdAt: e.createdAt });
  }
  return out;
}

/** A process's row of `process_list_facts` as PostgREST gives it. */
export interface ProcessListRow {
  revisions: Record<string, unknown>[];
  model: ProcessModel | null;
  /** Null when the latest revision is the one `model` came from. */
  latest_model: ProcessModel | null;
  proposal_states: string[];
  assessment: { overrides: unknown } | null;
  look: { look: unknown; dismissed: unknown; version: unknown } | null;
  comments: Record<string, unknown>[];
  sources: { source_key: string; created_at: string }[];
  first_edits: HistoryEdit[];
}
