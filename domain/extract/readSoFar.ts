// What a failed reading had read before it stopped (`docs/next-plan.md`, "A failed extraction keeps no detail of
// what it had read"; overnight plan of 9 December 2026, second chat, item 2). A reading stores each stage's output
// as a part (`pass:<facts|steps>:<sourceId>`, `merge:flow`, `facts:<part>`, `merge:facts`, `review:flow`); when it
// fails, the server keeps, with the failure, which sources were read through and which stages were done, by id and
// by part name only: never a passage, a quote or anything the AI answered. The screens name the sources from the
// process's own list. Pure: no I/O.

/** Kept on a failed run as `result.failure.readSoFar`. */
export interface ReadSoFar {
  /** Every source the run was asked to read, in its order, and whether both its passes were done. */
  sources: { id: string; read: boolean }[];
  /** The steps of all sources combined (`merge:flow`). */
  stepsCombined: boolean;
  /** The facts of all sources combined (`merge:facts`). */
  factsCombined: boolean;
  /** The combined steps checked (`review:flow`). */
  checked: boolean;
}

/** The two passes each source is read with. */
export const PASSES = ['facts', 'steps'] as const;

/** From the parts stored so far and the sources the run was asked to read. */
export function readSoFar(partNames: readonly string[], sourceIds: readonly string[]): ReadSoFar {
  const parts = new Set(partNames);
  return {
    sources: sourceIds.map(id => ({ id, read: PASSES.every(p => parts.has(`pass:${p}:${id}`)) })),
    stepsCombined: parts.has('merge:flow'),
    factsCombined: parts.has('merge:facts'),
    checked: parts.has('review:flow'),
  };
}

/** A stored value read back, or null when it is not one (a run from before this, or a value changed by hand). */
export function readSoFarOf(value: unknown): ReadSoFar | null {
  const v = value as Partial<ReadSoFar> | null;
  if (!v || typeof v !== 'object' || !Array.isArray(v.sources)) return null;
  if (!v.sources.every(s => s && typeof s.id === 'string' && typeof s.read === 'boolean')) return null;
  return { sources: v.sources.map(s => ({ id: s.id, read: s.read })), stepsCombined: v.stepsCombined === true, factsCombined: v.factsCombined === true, checked: v.checked === true };
}

const list = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/**
 * The line under a failed reading: which sources it had read through, which not, and how far it had combined them.
 * A source the process no longer lists is counted, not named. Nothing read says so.
 */
export function readSoFarLine(r: ReadSoFar, titleOf: (id: string) => string | null): string {
  const named = (ids: string[]) => {
    const titles = ids.map(titleOf).filter((t): t is string => Boolean(t)).map(t => `"${t}"`);
    const gone = ids.length - titles.length;
    return gone ? [...titles, `${gone} source${gone === 1 ? '' : 's'} no longer listed`] : titles;
  };
  const read = r.sources.filter(s => s.read).map(s => s.id), notRead = r.sources.filter(s => !s.read).map(s => s.id);
  if (!read.length) return 'Before it stopped, no source had been read through.';
  const first = notRead.length
    ? `Before it stopped, ${read.length} of ${r.sources.length} sources had been read through: ${list(named(read))}. Not read through: ${list(named(notRead))}.`
    : `Before it stopped, every source had been read through (${r.sources.length}).`;
  const stage = r.checked ? 'The steps had been combined and checked; the process had not been put together.'
    : r.stepsCombined && r.factsCombined ? 'The steps and the facts had been combined; the steps had not been checked.'
    : r.stepsCombined ? 'The steps had been combined; the facts had not.'
    : r.factsCombined ? 'The facts had been combined; the steps had not.'
    : notRead.length ? '' : 'Nothing had been combined yet.';
  return stage ? `${first} ${stage}` : first;
}

/**
 * A recorded reading that ends as failed may say what it had read (`readSoFar`), as the server keeps it. The test does
 * not know the sources' ids, so it says how many of the run's sources, first to last, were read through.
 */
export function standInReadSoFar(value: unknown, sourceIds: readonly string[]): ReadSoFar | null {
  const v = value as { readFirst?: unknown; stepsCombined?: unknown; factsCombined?: unknown; checked?: unknown } | null;
  if (!v || typeof v !== 'object' || typeof v.readFirst !== 'number') return null;
  const n = v.readFirst;
  return { sources: sourceIds.map((id, i) => ({ id, read: i < n })), stepsCombined: v.stepsCombined === true, factsCombined: v.factsCombined === true, checked: v.checked === true };
}
