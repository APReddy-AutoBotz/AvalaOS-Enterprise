// The team's own status columns on a Delivery board (third chat, 19 December 2026; plan
// `claude/plan-board-columns-13-dec.md`; the rule is domain/workitems/columns.ts, the database's is migration
// board_columns). The board's columns are given to everything drawn inside the board through `BoardColumnsContext`, so a
// status shows by its team's name and colour; the Columns setting lets editors and admins name the columns, give each
// its kind, put them in order, add one, retire one and bring one back. A column is never deleted.
import React from 'react';
import { BoardError, type WorkItem, type WorkStatus } from '../../domain/workitems/board.ts';
import {
  addColumn, checkColumns, COLUMN_KINDS, COLUMN_LIMITS, DEFAULT_COLUMNS, inUse, keysFromNames, KIND_LABEL, kindOf, labelOf, moveColumn, setRetired,
  type BoardColumn, type ColumnKind,
} from '../../domain/workitems/columns.ts';
import { Button, cx, troubleOf, useModalFocus } from '../ui.tsx';

/** The columns of the board on screen; the eight outside a board. */
export const BoardColumnsContext = React.createContext<readonly BoardColumn[]>(DEFAULT_COLUMNS);
export const useBoardColumns = () => React.useContext(BoardColumnsContext);

// One colour per status, as the eight have always had; a team's own column takes its kind's.
const EIGHT_DOT: Record<WorkStatus, string> = { todo: 'bg-slate-400', in_progress: 'bg-sky-600', in_review: 'bg-violet-500', testing: 'bg-amber-500', ready_for_release: 'bg-teal-500', done: 'bg-emerald-600', blocked: 'bg-red-600', on_hold: 'bg-slate-500' };
const KIND_DOT: Record<ColumnKind, string> = { todo: 'bg-slate-400', working: 'bg-sky-600', done: 'bg-emerald-600', held: 'bg-slate-500' };
export const dotOf = (cols: readonly BoardColumn[], status: string) => EIGHT_DOT[status as WorkStatus] ?? KIND_DOT[kindOf(cols, status) ?? 'todo'];

/** A status with its dot, by the board's name for it. */
export function StatusLabel({ status, className }: { status: string; className?: string }) {
  const cols = useBoardColumns();
  return <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600', className)}><span className={cx('h-1.5 w-1.5 rounded-full', dotOf(cols, status))} aria-hidden />{labelOf(cols, status)}</span>;
}

/** Whether a board has columns of its own rather than the eight. */
export const ownColumns = (cols: readonly BoardColumn[]) => JSON.stringify(cols) !== JSON.stringify(DEFAULT_COLUMNS);

/** What the burndown and cycle time read on a board with its own columns (choice for the owner: the plan's advice). */
export const KINDS_TODAY_LINE = 'This board has its own columns: the burndown and cycle time read every status by its column\'s kind today, so a column whose kind was changed counts by its new kind on every day.';

/** The words of the Columns setting (for the owner). */
export const COLUMNS_WORDS = {
  intro: 'Name the columns as your team works. Each column has a kind, and only the kind decides what Avala OS counts: progress, a sprint\'s completion, the burndown, My work and Ask Avala count work in a "Done" column as finished; started work counts towards the cycle time; held work is shown apart.',
  never: 'A column is never deleted, only retired: the board\'s history names it. A retired column holds no work; move its work to another column first.',
  first: 'New work goes to the first column, so it must be a "Not started" one.',
};

/** The Columns setting of a board: editors and admins. Saves the whole set at once. */
export function ColumnsDialog({ boardName, columns, items, onSave, onClose }: {
  boardName: string; columns: readonly BoardColumn[]; items: readonly WorkItem[];
  onSave: (cols: BoardColumn[]) => Promise<void>; onClose: () => void;
}) {
  const modal = React.useRef<HTMLFormElement>(null);
  useModalFocus(modal);
  const [draft, setDraft] = React.useState<BoardColumn[]>(() => columns.map(c => ({ ...c })));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(columns);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !changed) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changed, onClose]);
  const holds = (key: string) => items.filter(i => i.status === key).length;
  const shown = inUse(draft);
  const retired = draft.filter(c => c.retired);
  const set = (key: string, patch: Partial<BoardColumn>) => setDraft(d => d.map(c => (c.key === key ? { ...c, ...patch } : c)));
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const cols = checkColumns(keysFromNames(draft, columns), columns, items.map(i => i.status));
      await onSave(cols);
    } catch (x) { setError(x instanceof BoardError ? x.message : troubleOf(x)); } finally { setBusy(false); }
  };
  const field = 'block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/20';
  const small = 'rounded-md px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/25 px-4 py-12" onClick={() => { if (!changed) onClose(); }}>
      <form ref={modal} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Columns" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); void save(); }}
        className="w-full max-w-3xl rounded-xl bg-white p-6 shadow-[0_24px_56px_-20px_rgba(15,23,42,0.45)]" data-testid="columns-dialog">
        <h2 className="font-display text-lg font-semibold text-slate-900">Columns of {boardName}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">{COLUMNS_WORDS.intro}</p>
        <ol className="mt-5 space-y-2" aria-label="Columns shown">
          {shown.map((c, n) => {
            const count = holds(c.key);
            return (
              <li key={c.key} className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1.1fr)_auto] items-center gap-2 rounded-lg bg-slate-50 px-2 py-2" data-testid="column-row">
                <span className="text-center text-xs tabular-nums text-slate-500">{n + 1}</span>
                <input aria-label={`Name of column ${n + 1}`} value={c.label} maxLength={COLUMN_LIMITS.label + 10} onChange={e => set(c.key, { label: e.target.value })} className={field} />
                <select aria-label={`Kind of column ${n + 1}`} value={c.kind} onChange={e => set(c.key, { kind: e.target.value as ColumnKind })} className={field}>
                  {COLUMN_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
                <span className="flex items-center gap-1">
                  <button type="button" className={small} aria-label={`Move ${c.label || 'this column'} left`} disabled={n === 0} onClick={() => setDraft(d => moveColumn(d, c.key, -1))}>←</button>
                  <button type="button" className={small} aria-label={`Move ${c.label || 'this column'} right`} disabled={n === shown.length - 1} onClick={() => setDraft(d => moveColumn(d, c.key, 1))}>→</button>
                  {columns.some(b => b.key === c.key)
                    ? <button type="button" className={small} disabled={count > 0 || shown.length <= 2} title={count ? `Holds ${count} ${count === 1 ? 'item' : 'items'}: move ${count === 1 ? 'it' : 'them'} first` : undefined}
                        onClick={() => setDraft(d => setRetired(d, c.key, true))}>Retire</button>
                    : <button type="button" className={small} onClick={() => setDraft(d => d.filter(x => x.key !== c.key))}>Remove</button>}
                </span>
                {count > 0 && <span className="col-start-2 col-end-5 text-xs text-slate-500">{count} {count === 1 ? 'item is' : 'items are'} in this column now.</span>}
              </li>
            );
          })}
        </ol>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" disabled={shown.length >= COLUMN_LIMITS.inUse || draft.length >= COLUMN_LIMITS.all} onClick={() => setDraft(d => addColumn(d))}>Add a column</Button>
          <span className="text-xs text-slate-500">{COLUMNS_WORDS.first}</span>
        </div>
        {retired.length > 0 && (
          <div className="mt-5" data-testid="retired-columns">
            <h3 className="text-sm font-semibold text-slate-800">Retired columns</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {retired.map(c => (
                <li key={c.key} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-sm text-slate-700">
                  {c.label} <span className="text-xs text-slate-500">({KIND_LABEL[c.kind].split(':')[0]})</span>
                  <button type="button" className={small} disabled={shown.length >= COLUMN_LIMITS.inUse} onClick={() => setDraft(d => setRetired(d, c.key, false))}>Bring back</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="mt-5 text-xs leading-5 text-slate-500">{COLUMNS_WORDS.never}</p>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-inset ring-red-200">{error}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !changed}>{busy ? 'Saving…' : 'Save columns'}</Button>
        </div>
      </form>
    </div>
  );
}
