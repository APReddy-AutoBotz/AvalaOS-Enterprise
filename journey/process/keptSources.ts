// The sources a reading in the browser may send to the AI (#383, review of 11 December 2026): with the workspace's
// setting on, a person's own words and answers kept as sources are left out and the uploaded documents are read
// (`sourcesForAi`, domain/ai/keepFromAi.ts). When the setting cannot be read, they are left out too: the safer side,
// since the server refuses a call that holds them whenever the setting is on.
import type { JourneyStore } from '../store/types.ts';
import { sourcesForAi } from '../../domain/ai/keepFromAi.ts';

export async function sourcesToRead<T extends { key: string }>(store: Pick<JourneyStore, 'getKeepFromAi'>, workspaceId: string, sources: readonly T[]): Promise<T[]> {
  const keep = await store.getKeepFromAi(workspaceId).then(k => k.on, () => true);
  return sourcesForAi(sources, keep);
}

/** When every source is a person's own words and the setting keeps them all away: there is nothing to read. */
export const KEPT_ONLY_LINE = 'Every source here is a person\'s own words, which this workspace keeps away from the AI, so there is nothing to read the brief from.';
