// Two people on one board item at once (the review of the evening of 12 December 2026, third chat, block 3). A save
// writes the fields it names and no others (the database's update and the in-browser store alike), so two people who
// change different fields both keep their change, as long as the panel names only what the person changed: its Save
// used to send the title, description, estimate and dates every time, which wrote the other fields back as the panel
// had read them. And what the save brings back says what else changed meanwhile (another field moved, the sprint
// completed and the item sent back to the backlog), so the person is told rather than left looking at the old item.
// What one save cannot know is a field both changed: the second writes over the first (listed in the report). Pure.
import { STATUS_LABEL, type WorkItem, type WorkItemEdit } from './board.ts';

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
export function changedMeanwhileLine(fields: readonly (keyof WorkItemEdit)[], shown: WorkItem, saved: WorkItem, sprintName: (id: string) => string | null | undefined): string {
  if (!fields.length) return '';
  const words = fields.map(k => {
    const label = FIELDS.find(f => f[0] === k)![1];
    if (k === 'status') return `${label} (now ${STATUS_LABEL[saved.status]})`;
    if (k === 'sprintId') return shown.sprintId && !saved.sprintId ? `the sprint (it is no longer in ${sprintName(shown.sprintId) ?? 'its sprint'})` : `the sprint (now ${saved.sprintId ? sprintName(saved.sprintId) ?? 'another sprint' : 'the backlog'})`;
    return label;
  });
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return `Your change is saved. Someone else changed this item meanwhile: ${list}. It is shown as it is now.`;
}
