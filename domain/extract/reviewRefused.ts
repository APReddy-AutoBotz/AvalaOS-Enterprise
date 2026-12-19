// When applying a reading's review is refused (second chat, block 4 of the evening of 12 December 2026): every way it
// can be refused, said in plain words, what to do next, and the ticked line that caused it where it can be named. No
// technical line reaches a person: before, the Sources stage and Discovery showed the merge's own check ("The merged
// model is invalid: /conflicts/2/values/0/sources …") or the database's ("the draft is at edit 7, not 6"). Nothing is
// saved by a refused apply, and the review keeps what was ticked. Pure: no I/O, no React.
//
// Where it can be refused, in order:
// - putting the reading together with the draft (`applyChanges`): the result would not be a whole process model;
// - starting or reading the working draft (`model_start_draft`): the process gone, the role taken away, the network,
//   the session;
// - saving it (`model_save_patch`): someone else saved first (EDIT_CONFLICT, tried again once before this line), the
//   draft approved meanwhile (NOT_EDITABLE, the same), the draft changed under the save (PATCH_TEST_FAILED,
//   PATCH_PATH_NOT_FOUND, PATCH_INVALID), more than one save holds (PATCH_TOO_LARGE: 2,000 edits or 2 MB), the result
//   refused by the database's own check (MODEL_INVALID), the revision gone (NOT_FOUND), the role (FORBIDDEN).
import type { ProcessModel } from '../processModel/types.ts';
import { troubleKind } from '../site/trouble.ts';
import { applyChanges, proposeChanges, type ProposedChange } from './rebase.ts';
import { errorsOf, validateModel } from '../processModel/validate.ts';

/** The name of the element a validation path points into (`/rules/9/sources` → that rule's name), where it has one. */
function nameAt(m: ProcessModel, path: string): string | null {
  const [list, index] = path.split('/').filter(Boolean);
  const LISTS: Record<string, (x: Record<string, unknown>) => unknown> = {
    steps: x => x.name, roles: x => x.name, systems: x => x.name, rules: x => x.name, exceptions: x => x.name, gateways: x => x.question ?? x.name,
    events: x => x.name, dataObjects: x => x.name, openQuestions: x => x.question, conflicts: x => x.summary,
  };
  const items = (m as unknown as Record<string, unknown>)[list ?? ''];
  if (!LISTS[list ?? ''] || !Array.isArray(items) || index === undefined) return null;
  const v = LISTS[list!]!(items[Number(index)] as Record<string, unknown> ?? {});
  return typeof v === 'string' && v ? v : null;
}

export type RefusalKind = 'incomplete' | 'busy' | 'changed' | 'tooLarge' | 'gone' | 'role' | 'unreachable' | 'session' | 'other';

const CHANGED = new Set(['PATCH_TEST_FAILED', 'PATCH_PATH_NOT_FOUND', 'PATCH_INVALID', 'CHANGED_MEANWHILE', 'VERSION_CONFLICT', 'PGRST116']);

/** The kind of a refused apply, from the error: the server's code where it has one, else its status, else a local throw. */
export function refusalKind(e: unknown): RefusalKind {
  const trouble = troubleKind(e);
  if (trouble === 'unreachable' || trouble === 'session') return trouble;
  const x = (e ?? {}) as { status?: unknown; code?: unknown };
  // No status: thrown here, by the merge itself (its check, or an edit operation it uses, whose codes are its own).
  if (typeof x.status !== 'number') return 'incomplete';
  const code = typeof x.code === 'string' ? x.code : '';
  if (code === 'EDIT_CONFLICT' || code === 'NOT_EDITABLE') return 'busy';
  if (code === 'PATCH_TOO_LARGE') return 'tooLarge';
  if (code === 'MODEL_INVALID') return 'incomplete';
  if (CHANGED.has(code) || trouble === 'changed') return 'changed';
  if (code === 'NOT_FOUND' || x.status === 404) return 'gone';
  if (code === 'FORBIDDEN' || x.status === 403 || trouble === 'access') return 'role';
  if (x.status === 409) return 'busy';
  if (x.status === 422) return 'incomplete';
  return 'other';
}

/**
 * The ticked changes that alone stop the apply: with any one of them unticked, the rest applies. Tried one at a time,
 * at most `tries` of them; empty when none alone is the cause, or when the apply would not be refused.
 */
export function blockingChanges(current: ProcessModel, extracted: ProcessModel, picked: ReadonlySet<string>, changes: readonly ProposedChange[], tries = 80): ProposedChange[] {
  const works = (ids: ReadonlySet<string>) => { try { applyChanges(current, extracted, new Set(ids)); return true; } catch { return false; } };
  if (works(picked)) return [];
  // A first reading is taken whole, whatever is ticked: what stops it is in the reading itself.
  if (proposeChanges(current, extracted).first) {
    const names = new Set(errorsOf(validateModel(extracted)).map(i => nameAt(extracted, i.path)).filter((x): x is string => Boolean(x)));
    return changes.filter(c => names.has(c.label));
  }
  const out: ProposedChange[] = [];
  for (const c of changes.filter(x => picked.has(x.id)).slice(0, tries)) {
    const without = new Set(picked);
    without.delete(c.id);
    if (works(without)) out.push(c);
  }
  return out;
}

const quoted = (labels: readonly string[]) => {
  const q = labels.map(l => `"${l}"`);
  return q.length <= 1 ? q.join('') : `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}`;
};

/**
 * The line a person reads. `ticks`: the review has ticks to keep (a later reading on the Sources stage); a first reading
 * and Discovery's start have none, and their reading is kept instead. `blocking`: the labels of `blockingChanges`.
 */
export function refusalLine(kind: RefusalKind, opts: { ticks: boolean; blocking?: readonly string[] }): string {
  const kept = opts.ticks ? 'Your ticks are kept' : 'The reading is kept';
  const blocking = opts.blocking ?? [];
  switch (kind) {
    case 'incomplete':
      if (opts.ticks && blocking.length === 1) return `Not applied: with ${quoted(blocking)} ticked, the process would not hold together, so nothing was saved. ${kept}: untick it and apply again.`;
      if (opts.ticks && blocking.length > 1) return `Not applied: ${quoted(blocking)} cannot all be ticked together, so nothing was saved. ${kept}: untick one of them and apply again.`;
      if (opts.ticks) return `Not applied: these changes would not hold together with the draft, so nothing was saved. ${kept}: apply them a few at a time, or read the sources again.`;
      return `Not started: this reading would not hold together with what the process already holds${blocking.length ? ` (${quoted(blocking)})` : ''}, so nothing was saved. ${kept}. Read the sources again; if this line comes back, change what was said about the process before the reading, then start again.`;
    case 'busy':
      return `Not applied: someone else was saving this process at the same moment, so nothing was saved. ${kept}: ${opts.ticks ? 'apply' : 'start'} again.`;
    case 'changed':
      return `Not applied: the draft changed while this was being saved, so nothing was saved. ${kept}: ${opts.ticks ? 'apply' : 'start'} again.`;
    case 'tooLarge':
      return opts.ticks
        ? `Not applied: these changes are more than one save can hold, so nothing was saved. ${kept}: untick about half, apply, then come back to Sources for the rest.`
        : `Not started: this reading is more than one save can hold, so nothing was saved. Read fewer sources at a time, then add the rest with a second reading.`;
    case 'gone':
      return 'Not applied: this process, or its working draft, was removed while you were reviewing, so nothing was saved. Open the process again from Processes.';
    case 'role':
      return 'Not applied: your role in this workspace no longer lets you edit this process, so nothing was saved. An admin can give you the editor role.';
    case 'unreachable':
      return `Not applied: Avala OS cannot be reached, so nothing was saved. ${kept}: check your connection, then ${opts.ticks ? 'apply' : 'start'} again.`;
    case 'session':
      return `Not applied: your session has ended, so nothing was saved. ${kept}: sign in again in another tab, then ${opts.ticks ? 'apply' : 'start'} again here.`;
    default:
      return `Not applied: something went wrong while saving, so nothing was saved. ${kept}: ${opts.ticks ? 'apply' : 'start'} again.`;
  }
}
