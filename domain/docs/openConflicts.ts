// Conflicts still open when a version is approved (the owner's word, 17 December 2026): the approval window names
// them and the evidence pack records them. The approval is not refused: an approver may know of one and approve.
// A conflict is open while nobody has chosen between the values (the Process stage's Conflicts tab counts the same).
import type { ProcessModel, SourceRef } from '../processModel/types.ts';

export interface OpenConflict { id: string; summary: string; values: { value: string; sources: SourceRef[] }[] }

export const openConflicts = (m: ProcessModel): OpenConflict[] =>
  m.conflicts.filter(c => !c.resolution).map(c => ({ id: c.id, summary: c.summary.trim(), values: c.values.map(v => ({ value: v.value, sources: v.sources })) }));

const many = (n: number) => `${n} ${n === 1 ? 'conflict' : 'conflicts'}`;

/** Every word of it, in one place (proposed to the owner, 17 December 2026). */
export const CONFLICT_WORDS = {
  /** The window: the heading over the list, and what stands under it. */
  heading: (n: number) => `${many(n)} still open`,
  explain: (n: number, keep = false) =>
    `The sources disagree on ${n === 1 ? 'this' : 'these'} and nobody has chosen yet. You can still ${keep ? 'keep this version' : 'approve'}: the evidence pack kept with the version lists ${n === 1 ? 'it' : 'them'} as open. To settle ${n === 1 ? 'it' : 'one'} first, cancel and go to Conflicts on the Process stage.`,
  /** The evidence pack: one line in section 1 of a pack kept with a version; the count and the table under "What is not evidenced". */
  approvedWith: (n: number) => `Approved with ${many(n)} still open: the sources disagree and nobody had chosen. See "What is not evidenced".`,
  count: 'Conflicts still open',
  table: 'Conflicts still open',
  columns: ['What the sources disagree on', 'What each says'],
} as const;
