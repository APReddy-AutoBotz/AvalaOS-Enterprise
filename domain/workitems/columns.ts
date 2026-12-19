// The team's own status columns on a board (third chat, block 3 of the review of 12 December 2026; the plan is
// `claude/plan-board-columns-13-dec.md` in the project). A board has the eight columns of `COLUMNS` until its team
// sets its own: renamed, put in another order, fewer, or new ones. Each column has a kind, and only the kind decides
// what the rest of Avala OS counts: "Done" for progress, the sprint's completion, the burndown, My work and Ask
// Avala; started work for the cycle time; held work (Blocked, On hold) apart. So a team's "Accepted by the business"
// can be its done column, and "Waiting for the vendor" a held one, and every count follows.
//
// A column is never deleted, only retired: the board's history names columns by their key, and a burndown read
// later must still know whether an old status was done. A retired column takes no item. New work goes to the first
// column in use, which is a "not started" one. Pure rules here; the database holds the same
// (migration board_columns, not applied: `delivery_projects.board_columns`, `app_private.board_columns_ok`).
import { BoardError, COLUMNS, type WorkStatus } from './board.ts';

/** What a column means for the counts. */
export type ColumnKind = 'todo' | 'working' | 'done' | 'held';
export const COLUMN_KINDS: readonly ColumnKind[] = ['todo', 'working', 'done', 'held'];
/** The kinds in words, for the screen that sets them (for the owner). */
export const KIND_LABEL: Record<ColumnKind, string> = {
  todo: 'Not started',
  working: 'Started, not finished',
  done: 'Done: counts as finished',
  held: 'Held: neither started nor finished, shown apart',
};

export interface BoardColumn {
  /** Stable: the board's history names a status by it. Lower case, letters, digits and _. */
  key: string;
  label: string;
  kind: ColumnKind;
  /** Kept for the history; takes no item and is not shown as a column. */
  retired?: boolean;
}

/** The eight columns every board has until its team sets its own, with their kinds as Avala OS has always counted them. */
export const DEFAULT_COLUMNS: readonly BoardColumn[] = COLUMNS.map(c => ({
  key: c.id, label: c.label,
  kind: c.id === 'todo' ? 'todo' : c.id === 'done' ? 'done' : c.id === 'blocked' || c.id === 'on_hold' ? 'held' : 'working',
}));

export const COLUMN_LIMITS = { inUse: 12, all: 30, label: 40 } as const;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** The words a refusal says (for the owner). */
export const COLUMN_WORDS = {
  tooFew: 'A board needs at least two columns.',
  tooMany: `A board can show at most ${COLUMN_LIMITS.inUse} columns.`,
  tooManyAll: `A board can keep at most ${COLUMN_LIMITS.all} columns, retired ones included.`,
  noLabel: 'Every column needs a name.',
  longLabel: `A column's name can be at most ${COLUMN_LIMITS.label} characters.`,
  sameLabel: (label: string) => `Two columns are called "${label}". Give each its own name.`,
  badKey: 'A column could not be saved: its key is not one Avala OS writes.',
  sameKey: 'A column could not be saved: two have the same key.',
  firstNotTodo: 'The first column must be a "Not started" one: new work goes there.',
  noDone: 'One column at least must count as done.',
  removed: (label: string) => `"${label}" cannot be removed, only retired: the board's history names it.`,
  holdsItems: (label: string, n: number) => `"${label}" still holds ${n} ${n === 1 ? 'item' : 'items'}. Move ${n === 1 ? 'it' : 'them'} to another column first.`,
};

/** The columns a board has: its own, or the eight when it has none or what is stored cannot be read. */
export function columnsOf(stored: unknown): BoardColumn[] {
  if (!Array.isArray(stored)) return DEFAULT_COLUMNS.map(c => ({ ...c }));
  try { return checkColumns(stored.map(x => ({ key: String(x?.key ?? ''), label: String(x?.label ?? ''), kind: x?.kind, ...(x?.retired ? { retired: true } : {}) }))); } catch { return DEFAULT_COLUMNS.map(c => ({ ...c })); }
}

/** The columns shown, in their order. */
export const inUse = (cols: readonly BoardColumn[]) => cols.filter(c => !c.retired);

/**
 * The columns as they may be saved, or a refusal in plain words. `before` is what the board had (the eight when it
 * had none), `statuses` every item's status on the board now: a column is never removed, and one retired holds none.
 */
export function checkColumns(cols: readonly BoardColumn[], before?: readonly BoardColumn[], statuses?: readonly string[]): BoardColumn[] {
  const out = cols.map(c => ({ key: c.key, label: (c.label ?? '').trim().replace(/\s+/g, ' '), kind: c.kind, ...(c.retired ? { retired: true as const } : {}) }));
  const shown = inUse(out);
  if (shown.length < 2) throw new BoardError(COLUMN_WORDS.tooFew);
  if (shown.length > COLUMN_LIMITS.inUse) throw new BoardError(COLUMN_WORDS.tooMany);
  if (out.length > COLUMN_LIMITS.all) throw new BoardError(COLUMN_WORDS.tooManyAll);
  const keys = new Set<string>(), labels = new Set<string>();
  for (const c of out) {
    if (!KEY.test(c.key) || !COLUMN_KINDS.includes(c.kind)) throw new BoardError(COLUMN_WORDS.badKey);
    if (keys.has(c.key)) throw new BoardError(COLUMN_WORDS.sameKey);
    keys.add(c.key);
    if (!c.label) throw new BoardError(COLUMN_WORDS.noLabel);
    if (c.label.length > COLUMN_LIMITS.label) throw new BoardError(COLUMN_WORDS.longLabel);
    if (c.retired) continue;
    if (labels.has(c.label.toLowerCase())) throw new BoardError(COLUMN_WORDS.sameLabel(c.label));
    labels.add(c.label.toLowerCase());
  }
  if (shown[0]!.kind !== 'todo') throw new BoardError(COLUMN_WORDS.firstNotTodo);
  if (!shown.some(c => c.kind === 'done')) throw new BoardError(COLUMN_WORDS.noDone);
  if (before) for (const b of before) if (!keys.has(b.key)) throw new BoardError(COLUMN_WORDS.removed(b.label));
  if (statuses) for (const c of out.filter(x => x.retired)) {
    const n = statuses.filter(s => s === c.key).length;
    if (n) throw new BoardError(COLUMN_WORDS.holdsItems(c.label, n));
  }
  return out;
}

/** A key for a new column, from its name, not taken by any column (retired ones included). */
export function newColumnKey(label: string, cols: readonly BoardColumn[]): string {
  const base = (label.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'c_$1') || 'column').slice(0, 32);
  const taken = new Set(cols.map(c => c.key));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}

/** What a status counts as on this board; null for a status the board does not know. */
export function kindOf(cols: readonly BoardColumn[], status: string): ColumnKind | null {
  return cols.find(c => c.key === status)?.kind ?? null;
}
/** Finished, for progress, the sprint's completion, the burndown, My work and Ask Avala. */
export const isDone = (cols: readonly BoardColumn[], status: string) => kindOf(cols, status) === 'done';
/** Started and not finished, for the cycle time (`WORKING` in flow.ts on the eight). */
export const isWorking = (cols: readonly BoardColumn[], status: string) => kindOf(cols, status) === 'working';
/** Where new work goes: the first column shown. */
export const firstColumn = (cols: readonly BoardColumn[]) => inUse(cols)[0]!.key;
/** A status's name on this board; a status it does not know is shown as it is stored. */
export const labelOf = (cols: readonly BoardColumn[], status: string) => cols.find(c => c.key === status)?.label ?? status;

/** Jira's status categories, as its export names them. */
const CATEGORY_KIND: Record<string, ColumnKind> = { 'to do': 'todo', 'in progress': 'working', done: 'done' };
const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ');

/**
 * The column an imported item goes to: the team's column of that name; else, where the name is one Avala OS knows
 * (`known`, the import's own list), that column if the board still shows it; else the first column shown of the kind
 * Jira's status category gives. Null when none fits: the import says so and uses the first column.
 */
export function importColumn(cols: readonly BoardColumn[], name: string, category: string, known?: WorkStatus): string | null {
  const shown = inUse(cols);
  const n = norm(name);
  const byName = n ? shown.find(c => norm(c.label) === n) : undefined;
  if (byName) return byName.key;
  if (known && shown.some(c => c.key === known)) return known;
  const kind = CATEGORY_KIND[norm(category)] ?? (known ? DEFAULT_COLUMNS.find(c => c.key === known)?.kind : undefined);
  return kind ? shown.find(c => c.kind === kind)?.key ?? null : null;
}

// ---- Editing a board's columns (the Columns setting, journey/pages/BoardColumns.tsx): plain steps on a draft ----

/** Moves a shown column one place left (-1) or right (1) among the shown ones; retired ones keep their place. */
export function moveColumn(cols: readonly BoardColumn[], key: string, by: -1 | 1): BoardColumn[] {
  const out = cols.map(c => ({ ...c }));
  const shown = out.flatMap((c, i) => (c.retired ? [] : [i]));
  const at = shown.findIndex(i => out[i]!.key === key);
  const to = at + by;
  if (at < 0 || to < 0 || to >= shown.length) return out;
  const a = shown[at]!, b = shown[to]!;
  [out[a], out[b]] = [out[b]!, out[a]!];
  return out;
}

/** Retires a column, or brings a retired one back where it was. */
export const setRetired = (cols: readonly BoardColumn[], key: string, retired: boolean): BoardColumn[] =>
  cols.map(c => (c.key !== key ? { ...c } : retired ? { ...c, retired: true } : { key: c.key, label: c.label, kind: c.kind }));

/** A new column, after the last one shown, "Started, not finished" until the team says otherwise. */
export function addColumn(cols: readonly BoardColumn[], label = 'New column', kind: ColumnKind = 'working'): BoardColumn[] {
  const out = cols.map(c => ({ ...c }));
  const last = out.reduce((n, c, i) => (c.retired ? n : i), -1);
  out.splice(last + 1, 0, { key: newColumnKey(label, out), label, kind });
  return out;
}

/** A column added in this draft takes its key from the name it is saved with; one the board had keeps its key. */
export function keysFromNames(draft: readonly BoardColumn[], before: readonly BoardColumn[]): BoardColumn[] {
  const had = new Set(before.map(c => c.key));
  const out: BoardColumn[] = [];
  for (const [i, c] of draft.entries()) {
    if (had.has(c.key)) { out.push({ ...c }); continue; }
    const others = [...out, ...draft.slice(i + 1)];
    out.push({ ...c, key: newColumnKey(c.label.trim() || 'column', [...before, ...others]) });
  }
  return out;
}
