// The line a person reads when an approval did not happen and the page has read everything again (overnight plan of
// 16 December 2026, third chat, block 1). The database's refusals carry words for the log, such as "the draft is at
// edit 5, not 4" or "reload and approve again"; shown as they are, they give numbers the person never saw and ask
// for a reload that has already happened. Someone changing the process first, and approval rights and a process gone, read the same
// on the demo and online. Any other refusal keeps the server's words, as a sentence.
import { troubleKind, TROUBLE_WORDS } from '../site/trouble.ts';

export const NOT_APPROVED_WORDS = {
  changed: 'Not approved: Someone changed this process while the window was open. The page now shows their change; approve again if it still reads right.',
  rights: 'Not approved: Approving needs approval rights in this workspace. An admin of the workspace can give them to you.',
  gone: 'Not approved: This process or its draft is no longer there. The page has been reloaded.',
} as const;

interface Refusal { status?: unknown; code?: unknown; message?: unknown }

/** "Not approved: …", for any refusal of an approval, after the page has read everything again. */
export function notApprovedWords(e: unknown): string {
  const f = (e && typeof e === 'object' ? e : {}) as Refusal;
  const code = typeof f.code === 'string' ? f.code : null;
  const kind = troubleKind(e);
  // A refusal for a stale page: the database's codes, or the in-browser store's 409 that carries none.
  if (kind === 'changed' || (f.status === 409 && (code === null || code === 'CONFLICT'))) return NOT_APPROVED_WORDS.changed;
  if (f.status === 403 || code === 'FORBIDDEN' || kind === 'access') return NOT_APPROVED_WORDS.rights;
  if (f.status === 404 || code === 'NOT_FOUND') return NOT_APPROVED_WORDS.gone;
  if (kind) return `Not approved: ${TROUBLE_WORDS[kind]}`;
  const message = typeof f.message === 'string' && f.message.trim() ? f.message.trim().replace(/[.\s]*$/, '') : 'something went wrong';
  return `Not approved: ${message.charAt(0).toUpperCase()}${message.slice(1)}. The page has been reloaded.`;
}
