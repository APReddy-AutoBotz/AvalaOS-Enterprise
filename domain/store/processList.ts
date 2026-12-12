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
  /** The revisions `model` and `latest_model` are of; `latest_revision` null when it is `model_revision`. */
  model_revision?: string | null;
  latest_revision?: string | null;
  /** True when that model was left out because the browser said it holds it with the same hash. */
  model_kept?: boolean;
  latest_kept?: boolean;
  proposal_states: string[];
  assessment: { overrides: unknown } | null;
  look: { look: unknown; dismissed: unknown; version: unknown } | null;
  comments: Record<string, unknown>[];
  sources: { source_key: string; created_at: string }[];
  first_edits: HistoryEdit[];
}

// ------------------------------------------------------------------ models kept in the browser by their hash
// Third chat, block 1 of the review of 12 December 2026 (`claude/review-long-day-first-pass-12-dec.md`): a model that
// has not changed since the last read is not downloaded again. The store holds, in the page's memory only, each model
// it read with its revision's hash (the md5 of the model's own text, written with it on the server); the read sends
// those hashes, and the database leaves out a model whose revision has the same hash. Nothing is written to the
// browser's storage: closing the tab or signing out forgets them.

/** A model the store holds: its revision's hash, and its text (handed out as a new object each time, never shared). */
export interface KeptModel { hash: string; text: string }
/** Revision id to the model held for it. */
export type KeptModels = ReadonlyMap<string, KeptModel>;

/** What the read sends: each held revision's hash. */
export function keptArgument(kept: KeptModels): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, k] of kept) out[id] = k.hash;
  return out;
}

const hashOf = (row: ProcessListRow, id: string | null | undefined): string | null => {
  if (!id) return null;
  const r = (row.revisions ?? []).find(x => x.id === id);
  return r && typeof r.model_hash === 'string' && r.model_hash ? r.model_hash : null;
};

/**
 * The row with the models it left out put back from `kept`, as the read would have sent them. Null when one was left
 * out that `kept` does not hold with the hash the row's revisions give (never expected): that process is then read
 * alone, as without the one read.
 */
export function withKeptModels(row: ProcessListRow, kept: KeptModels): ProcessListRow | null {
  const back = (left: boolean | undefined, id: string | null | undefined, sent: ProcessModel | null): ProcessModel | null | undefined => {
    if (!left) return sent;
    const k = id ? kept.get(id) : undefined;
    const hash = hashOf(row, id);
    if (!k || !hash || k.hash !== hash) return undefined;
    return JSON.parse(k.text) as ProcessModel;
  };
  const model = back(row.model_kept, row.model_revision, row.model);
  const latest = back(row.latest_kept, row.latest_revision, row.latest_model);
  if (model === undefined || latest === undefined) return null;
  return { ...row, model, latest_model: latest, model_kept: false, latest_kept: false };
}

/**
 * What to hold after a read: every model the rows hold (put back or sent) whose revision has a hash, by revision.
 * Only these: a model no longer current is forgotten, so what is held never grows past one read's models.
 */
export function keepFrom(rows: readonly ProcessListRow[]): Map<string, KeptModel> {
  const out = new Map<string, KeptModel>();
  for (const row of rows) {
    for (const [id, model] of [[row.model_revision, row.model], [row.latest_revision, row.latest_model]] as const) {
      const hash = hashOf(row, id);
      if (id && hash && model) out.set(id, { hash, text: JSON.stringify(model) });
    }
  }
  return out;
}
