// Two people on one board item at once (the review of the evening of 12 December 2026, third chat, block 3). A save
// writes the fields it names and no others (the database's update and the in-browser store alike), so two people who
// change different fields both keep their change, as long as the panel names only what the person changed: its Save
// used to send the title, description, estimate and dates every time, which wrote the other fields back as the panel
// had read them. And what the save brings back says what else changed meanwhile (another field moved, the sprint
// completed and the item sent back to the backlog), so the person is told rather than left looking at the old item.
// What one save cannot know is a field both changed: the second writes over the first (listed in the report). Pure.
import { STATUS_LABEL, type WorkItem, type WorkItemEdit, type WorkStatus } from './board.ts';

const FIELDS: [keyof WorkItemEdit, string][] = [
  ['title', 'the title'], ['description', 'the description'], ['status', 'the status'], ['priority', 'the priority'], ['ownerId', 'the owner'],
  ['estimateHours', 'the estimate'], ['startDate', 'the start date'], ['dueDate', 'the due date'], ['parentId', 'the parent'], ['labels', 'the labels'],
  ['sprintId', 'the sprint'],
];
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The fields of `edit` that differ from what the person saw (`base`): the only ones a save should write. */
export function onlyChanged(base: WorkItemEdit, edit: WorkItemEdit): WorkItemEdit {
  const out: WorkItemEdit = {};
  for (const [k] of FIELDS) if (edit[k] !== undefined && !same(edit[k], base[k])) (out as Record<string, unknown>)[k] = edit[k];
  return out;
}

/** The fields the person did not change that are not as they saw them in what the save brought back. */
export function changedMeanwhile(shown: WorkItem, saved: WorkItem, edit: WorkItemEdit): (keyof WorkItemEdit)[] {
  return FIELDS.map(([k]) => k).filter(k => edit[k] === undefined && !same(shown[k as keyof WorkItem], saved[k as keyof WorkItem]));
}

/** What the person is told after such a save: what moved, and what it is now where that is short to say. */
export function changedMeanwhileLine(fields: readonly (keyof WorkItemEdit)[], shown: WorkItem, saved: WorkItem, sprintName: (id: string) => string | null | undefined, statusName?: (key: string) => string): string {
  if (!fields.length) return '';
  const words = fields.map(k => {
    const label = FIELDS.find(f => f[0] === k)![1];
    if (k === 'status') return `${label} (now ${statusName ? statusName(saved.status) : STATUS_LABEL[saved.status as WorkStatus] ?? saved.status})`;
    if (k === 'sprintId') return shown.sprintId && !saved.sprintId ? `the sprint (it is no longer in ${sprintName(shown.sprintId) ?? 'its sprint'})` : `the sprint (now ${saved.sprintId ? sprintName(saved.sprintId) ?? 'another sprint' : 'the backlog'})`;
    return label;
  });
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return `Your change is saved. Someone else changed this item meanwhile: ${list}. It is shown as it is now.`;
}

/**
 * The fields this person's save writes that someone else changed to something else since the page read the item:
 * the save is not written over them without a word (review of the late evening of 12 December 2026). A field only
 * one of them changed is not here: the save goes on over the newer item, and `changedMeanwhile` says what moved.
 */
export function sameFieldChanged(shown: WorkItem, theirs: WorkItem, edit: WorkItemEdit): (keyof WorkItemEdit)[] {
  return FIELDS.map(([k]) => k).filter(k => edit[k] !== undefined && !same(theirs[k as keyof WorkItem], shown[k as keyof WorkItem]) && !same(theirs[k as keyof WorkItem], edit[k]));
}

/** What to call things when a field's value is shown in words. */
export interface ItemNames {
  sprint: (id: string) => string | null | undefined; person: (id: string) => string | null | undefined; item: (id: string) => string | null | undefined;
  /** A status's name on this board; the eight's names when not given. */
  status?: (key: string) => string;
}

/** A field's value in words, as the panel shows it: "Status: In review". */
export function fieldLine(k: keyof WorkItemEdit, v: unknown, names: ItemNames): string {
  const label = FIELDS.find(f => f[0] === k)![1].replace(/^the /, '');
  const Label = label[0]!.toUpperCase() + label.slice(1);
  const none = 'Not set';
  const text = (() => {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return k === 'sprintId' ? 'Backlog (no sprint)' : k === 'ownerId' ? 'Nobody' : none;
    if (k === 'status') return names.status ? names.status(String(v)) : STATUS_LABEL[v as WorkStatus] ?? String(v);
    if (k === 'priority') return String(v)[0]!.toUpperCase() + String(v).slice(1);
    if (k === 'sprintId') return names.sprint(String(v)) ?? 'Another sprint';
    if (k === 'ownerId') return names.person(String(v)) ?? 'A former member';
    if (k === 'parentId') return names.item(String(v)) ?? 'Another item';
    if (k === 'estimateHours') return `${v} h`;
    if (Array.isArray(v)) return v.join(', ');
    const s = String(v);
    return s.length > 160 ? `${s.slice(0, 157)}…` : s;
  })();
  return `${Label}: ${text}`;
}

/**
 * The board read again when its page comes back into view (review of the late evening of 12 December 2026): the
 * newly read cards, in their order, except that the item the person has open stays exactly as it is (its panel and
 * whatever is typed in it are not moved; a later save of it is checked by its stamp), and an item already read whole
 * stays whole while its stamp has not moved. An open item someone else deleted meanwhile stays too, at the end, until
 * its panel is closed. Returns the items and the ids held whole.
 */
export function refreshed(current: readonly WorkItem[], cards: readonly WorkItem[], whole: ReadonlySet<string>, open: string | null): { items: WorkItem[]; whole: Set<string> } {
  const had = new Map(current.map(i => [i.id, i]));
  const keep = new Set<string>();
  const items = cards.map(c => {
    const was = had.get(c.id);
    if (was && (c.id === open || (whole.has(c.id) && (was.updatedAt ?? null) === (c.updatedAt ?? null)))) { if (whole.has(c.id)) keep.add(c.id); return was; }
    return c;
  });
  const gone = open ? had.get(open) : undefined;
  if (gone && !cards.some(c => c.id === open)) { items.push(gone); if (whole.has(gone.id)) keep.add(gone.id); }
  return { items, whole: keep };
}
