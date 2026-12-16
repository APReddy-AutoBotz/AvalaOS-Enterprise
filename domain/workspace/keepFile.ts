// Keeping a file's reading as a source when someone else is adding sources to the same process (found by #519, 16 December
// 2026; rule 24). A source's key ("doc-2") is the next free one on the list as the page last read it. Two people adding
// files at once read the same list, so both take the same key; the store keeps the first and refuses the second, and
// the second person's file was not added. The key is now chosen again from the list as it is, and the file is kept
// under it. Nothing else of the file changes. Pure: the store's two calls are passed in.
import type { IngestSegment } from '../ingest/segment.ts';

/** The store's code for a source refused because another source of the process has its key. */
export const SOURCE_KEY_TAKEN = 'SOURCE_KEY_TAKEN';
/** Its words, for a screen that does not choose another key. */
export const SOURCE_KEY_TAKEN_WORDS = 'A source with this key exists.';

/** How many keys are tried: each refusal means someone else added a source in that moment. */
const TRIES = 8;

const keyTaken = (e: unknown) => (e as { code?: unknown } | null)?.code === SOURCE_KEY_TAKEN;

/** The next free key of the same kind: "doc-2" taken gives "doc-3" where that is free. Keys are never reused. */
export function nextKeyLike(key: string, taken: Iterable<string>): string {
  const used = new Set([...taken, key]);
  const kind = key.replace(/-\d+$/, '');
  for (let n = 1; ; n++) { const k = `${kind}-${n}`; if (!used.has(k)) return k; }
}

/** The same source under another key: each passage names its source and is numbered under it, and is otherwise as it was. */
export function underKey<S extends { key: string; segments: IngestSegment[] }>(source: S, key: string): S {
  return { ...source, key, segments: source.segments.map((s, i) => ({ ...s, id: `${key}:${i + 1}`, sourceId: key })) };
}

/**
 * Keeps the source under its key, or under the next free one when someone else took it first. Gives the source as it
 * was kept. `keys` reads the process's keys as they are now, archived sources' among them. Any other refusal is thrown.
 */
export async function keepUnderFreeKey<S extends { key: string; segments: IngestSegment[] }>(
  source: S, store: { add: (s: S) => Promise<unknown>; keys: () => Promise<readonly string[]> },
): Promise<S> {
  let s = source;
  for (let tries = 1; ; tries++) {
    try { await store.add(s); return s; } catch (e) {
      if (!keyTaken(e) || tries === TRIES) throw e;
      s = underKey(s, nextKeyLike(s.key, await store.keys()));
    }
  }
}
