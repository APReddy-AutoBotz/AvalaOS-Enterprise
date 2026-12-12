// A workspace that keeps Discovery answers and notes away from the AI (readiness 2.3 of
// claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md; night 2, item 9; plan claude/keep-from-ai-plan-10-dec.md).
// AWAITS THE OWNER'S DECISION. Off by default: a workspace with no setting, or a database without the setting's
// column, reads as today, so nothing changes for anyone until the owner decides and the setting is switched on.
//
// When it is on, the server functions refuse to send a person's own words to an AI provider:
// - journey-ai: a task whose segments hold a person's words (notes, answers, a call's notes, Discovery's own words
//   and answers kept as sources), and every recording to be written down;
// - journey-extract: a reading whose sources include a person's own words or answers (`own-N`, `ans-N`).
// The sources a person uploads (documents, transcripts of meetings) are read as today. No I/O of its own: the
// server functions pass their database lookup in (`keptRefusal`).
import type { Segment } from './gateway.ts';

/** The server's code for a refusal under this setting. */
export const KEPT_FROM_AI = 'KEPT_FROM_AI';

/** The words a person sees when the setting refuses a call. Typing and choosing keep working. */
export const KEPT_FROM_AI_WORDS = 'This workspace keeps Discovery answers and notes away from the AI, so this was not read. Choosing and typing the answer still work.';

/** Whether a segment's source is a person's own words: notes or answers typed now, a call's notes, or `own-N` and `ans-N` kept as sources. */
export const personsWords = (sourceId: string | undefined | null): boolean =>
  sourceId === 'answers' || sourceId === 'call-notes' || /^(?:own|ans)-\d+$/.test(sourceId ?? '');

/**
 * The sources a reading may send to the AI (review of 11 December 2026): with the setting on, a person's own words
 * and answers kept as sources (`own-N`, `ans-N`) are left out, and the uploaded documents are read. The brief's
 * reading, the look in the sources, the step and profile facts and Ask Avala's Ask tab use it, so a process with
 * Discovery's words or a saved call is still read from its documents instead of the whole call being refused. The
 * server still refuses a call that holds any (`keptFromAi`).
 */
export const sourcesForAi = <T extends { key: string }>(sources: readonly T[], keep: boolean): T[] =>
  keep ? sources.filter(s => !personsWords(s.key)) : [...sources];

/** The one line on the Sources stage when the setting leaves a person's own sources unticked. */
export const KEPT_SOURCES_LINE = 'Sources made of a person\'s own words are not ticked: this workspace keeps them away from the AI.';

/** The setting as the server reads it: true only when the workspace's row says so; anything else is off. */
export function keepSettingFrom(rows: unknown): boolean {
  return Array.isArray(rows) && rows.length === 1 && (rows[0] as { keep_from_ai?: unknown } | null)?.keep_from_ai === true;
}

export type KeptRequest =
  | { action: 'run'; segments: readonly Pick<Segment, 'sourceId'>[] }
  | { action: 'transcribe' }
  | { action: 'read'; sourceKeys: readonly string[] };

/** Why the setting refuses this request, or null when it may go (the setting off, or no person's words in it). */
export function keptFromAi(keep: boolean, r: KeptRequest): { code: typeof KEPT_FROM_AI; message: string } | null {
  if (!keep) return null;
  const refuse = { code: KEPT_FROM_AI, message: KEPT_FROM_AI_WORDS } as const;
  if (r.action === 'transcribe') return refuse;
  if (r.action === 'run') return r.segments.some(s => personsWords(s.sourceId)) ? refuse : null;
  return r.sourceKeys.some(k => personsWords(k)) ? refuse : null;
}

/** What a server function's REST lookup of the setting answers with (a fetch Response will do). */
export interface SettingLookup { status: number; ok: boolean; json(): Promise<unknown>; body?: { cancel(): Promise<void> } | null }

export const SETTINGS_UNAVAILABLE = 'The workspace\'s AI settings could not be read just now. Try again in a minute.';

/**
 * The one call each server function makes (round 1, rule 9: one import and one call in a function's index.ts): reads
 * the setting only for a request that may hold a person's words, and gives the refusal to send, or null to go on. Any
 * failed read refuses, as the other settings lookups do, a 400 included: the column is on the live database since
 * 11 December 2026 (migration `keep_from_ai`), so a 400 is no longer "not there yet", and reading it as off could
 * send what a workspace asked to keep (fault 4 of the review of 11 December 2026).
 */
export async function keptRefusal(lookup: () => Promise<SettingLookup>, r: KeptRequest | { action: string }): Promise<{ status: number; code: string; message: string } | null> {
  if (r.action !== 'run' && r.action !== 'transcribe' && r.action !== 'read') return null;
  let keep = false;
  try {
    const res = await lookup();
    if (!res.ok) { await res.body?.cancel(); throw new Error(`settings lookup failed (${res.status})`); }
    keep = keepSettingFrom(await res.json());
  } catch {
    // Nothing is logged here (domain code does no I/O); the caller's reply says the settings could not be read.
    return { status: 500, code: 'AI_SETTINGS_UNAVAILABLE', message: SETTINGS_UNAVAILABLE };
  }
  const kept = keptFromAi(keep, r as KeptRequest);
  return kept ? { status: 422, ...kept } : null;
}

/**
 * The browser store's read of the setting (`getKeepFromAi`): on only when the row says so, off when the workspace has
 * no settings row, and any error thrown, so the screens leave a person's own sources out as they do for any failed
 * read (`sourcesToRead`). Since the column is applied, no error means "off".
 */
export function keepFromStoreRead(data: unknown, error: unknown): boolean {
  if (error) throw error instanceof Error ? error : Object.assign(new Error('The workspace\'s AI settings could not be read.'), { cause: error });
  return (data as { keep_from_ai?: unknown } | null)?.keep_from_ai === true;
}

/** The REST path of the lookup, for the server functions. */
export const keepSettingPath = (workspaceId: string) => `workspace_settings?workspace_id=eq.${workspaceId}&select=keep_from_ai`;
