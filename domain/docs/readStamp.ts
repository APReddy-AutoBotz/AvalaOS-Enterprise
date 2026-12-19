// Two people saving at once on Documents, Flows and Work items (overnight plan of 10 December 2026, block 1). Before
// this the last save won and the first person's work was lost without a word. A person's save now names when the row
// it changes was last written, as they read it (the row's `updated_at`, or null when nothing was stored yet), and is
// refused when the row has moved on since. The database already stamps each of these rows, so no migration: the
// stores write only when the stamp still matches (journey/store). A refusal carries the code `CHANGED_MEANWHILE`,
// which `domain/site/trouble.ts` turns into its words for "someone else changed this first". Saves made by Avala OS
// itself (derived work items brought up to date) name nothing and are not checked. Pure.

/** What a save says it read: when the row was last written, null when there was no row, undefined to check nothing. */
export type ReadAt = string | null | undefined;

/** The code a store gives a save refused because the row changed since it was read. */
export const CHANGED_MEANWHILE = 'CHANGED_MEANWHILE';

/** Whether a row has moved on since it was read: written since, created since, or removed since. */
export function movedOn(read: ReadAt, now: string | null): boolean {
  if (read === undefined) return false;
  return read !== now;
}

/** The keys of the rows a save names whose stamp has moved on (several work items saved at once). */
export function movedKeys(read: Readonly<Record<string, string | null>> | undefined, now: (key: string) => string | null): string[] {
  if (!read) return [];
  return Object.keys(read).filter(k => movedOn(read[k], now(k)));
}

/** The words that say a save was refused this way, shown under the plain line: what the screen now holds is theirs. */
export const THEIRS_WORDS = {
  section: 'Their version of this section:',
  removedSection: 'They took the generated text back.',
  item: 'Their version of this work item:',
  /** Above the choice: the page already shows theirs, so there is nothing to reload (walk of the twenty-third release). */
  choose: 'Someone else changed this first, so yours is not saved yet. Choose which to keep.',
  /** Above a refusal with no choice (several work items at once): the line below says what to do. */
  refused: 'Someone else changed this first.',
  saveMine: 'Save mine over it',
  takeTheirs: 'Take theirs',
  // Not "nothing was saved": on the live database a save of several work items that meets a change halfway keeps the
  // rows written before it (supabase/tests/two_saves_stamps.sql, group 8), so the line says only what is true either way.
  several: 'This change was not saved in full: someone else changed some of these work items first. The list now shows what is saved; make your change again where it still applies.',
} as const;
