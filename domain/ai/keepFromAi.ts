// A workspace that keeps Discovery answers and notes away from the AI (readiness 2.3 of
// claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md; night 2, item 9; plan claude/keep-from-ai-plan-10-dec.md).
// AWAITS THE OWNER'S DECISION. Off by default: a workspace with no setting, or a database without the setting's
// column, reads as today, so nothing changes for anyone until the owner decides and the setting is switched on.
//
// When it is on, the server functions refuse to send a person's own words to an AI provider:
// - journey-ai: a task whose segments hold a person's words (notes, answers, a call's notes, Discovery's own words
//   and answers kept as sources), and every recording to be written down;
// - journey-extract: a reading whose sources include a person's own words or answers (`own-N`, `ans-N`).
// The sources a person uploads (documents, transcripts of meetings) are read as today. Pure: no I/O.
import type { Segment } from './gateway.ts';

/** The server's code for a refusal under this setting. */
export const KEPT_FROM_AI = 'KEPT_FROM_AI';

/** The words a person sees when the setting refuses a call. Typing and choosing keep working. */
export const KEPT_FROM_AI_WORDS = 'This workspace keeps Discovery answers and notes away from the AI, so this was not read. Choosing and typing the answer still work.';

/** Whether a segment's source is a person's own words: notes or answers typed now, a call's notes, or `own-N` and `ans-N` kept as sources. */
export const personsWords = (sourceId: string | undefined | null): boolean =>
  sourceId === 'answers' || sourceId === 'call-notes' || /^(?:own|ans)-\d+$/.test(sourceId ?? '');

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
