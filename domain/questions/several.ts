// "Answer several from notes" and the one-question card's "Or say it" in Closing the gaps: their failure lines, their
// limit, and their notes kept on the device (plan `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, items
// 1.1, 1.2, 1.3, 5.1 and 5.3; tranche 1, approved by the owner on 6 December 2026). Pure: no I/O, no React.

/** The box's limit: the same as a description in one's own words (`OWN_WORDS_LIMIT`), well inside one request's. */
export const SEVERAL_LIMIT = 20_000;

/** Where the words typed into "Answer several" are kept on this device until they are saved or discarded. */
export const SEVERAL_KEPT = 'avala:answers:';
export const severalKey = (processId: string): string => `${SEVERAL_KEPT}${processId}`;

/** What is said when reading the words with AI fails: the server's own code decides; the words stay in the box. */
export const SEVERAL_WORDS = {
  allowance: 'This workspace has used its AI allowance for the month. Answering the questions one by one, by choice or typing, still works, and what you typed stays in the box.',
  tooLong: 'These notes are too long to read at once. Split them, or answer fewer questions at a time. What you typed stays in the box.',
  kept: 'Kept on this device until you save the answers or discard it.',
  discard: 'Discard what I typed',
} as const;

/**
 * The line for a failed reading. The monthly allowance (`BUDGET_EXCEEDED`) and a request or answer too large for one
 * reading (`TOO_LARGE`, `TRUNCATED`) get plain words that say what still works; anything else keeps its own message
 * (a refused key or a provider's error is the subject of `claude/ai-key-refused-plan-6-dec.md`).
 */
export function readingFailedLine(code: string | undefined, message: string): string {
  if (code === 'BUDGET_EXCEEDED') return SEVERAL_WORDS.allowance;
  if (code === 'TOO_LARGE' || code === 'TRUNCATED') return SEVERAL_WORDS.tooLong;
  return message;
}

/**
 * The source the answers are saved with. The notes are saved as a source first, then the answers; when the answers'
 * save fails and is tried again with the same words, that source is used again, not saved a second time (as the
 * call's Save does, `saveCall`). Words changed since mean a new source.
 */
export function sourceToReuse(saved: { key: string; notes: string } | null, notes: string): string | null {
  return saved && saved.notes === notes ? saved.key : null;
}

/**
 * How many questions one reading of "Answer several" asks about (readiness plan, item 5.2): the call's end reading's
 * batch (`READING_LIMITS.endBatch`). A long list is read in parts, one request each, so no one answer is cut off and
 * no request passes the gateway's limits; each part is counted against the allowance as it is read.
 */
export const SEVERAL_BATCH = 30;

/** The list in parts of at most `size`, in its order. */
export function severalBatches<T>(items: readonly T[], size = SEVERAL_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** What the screen says while it reads: the part only when there is more than one. */
export function readingLine(total: number, part: number, parts: number): string {
  const what = `Reading your answer against ${total} ${total === 1 ? 'question' : 'questions'}`;
  return parts > 1 ? `${what}, part ${part} of ${parts}…` : `${what}…`;
}

/** When a later part fails: how many questions were read, how many were not, then why in the usual words. */
export function partlyReadLine(read: number, total: number, why: string): string {
  return `Read ${read} of ${total} questions; the other ${total - read} were not read. ${why}`;
}

/**
 * Reads the list part by part with `read`, one part at a time. The answers found are joined, each question once, in
 * the list's order. A part that fails stops the reading (the next would most likely fail the same way, and the
 * allowance is not spent on it): what the parts before found is kept, with how many questions they covered.
 */
export async function readInBatches<I extends { key: string }, P extends { itemKey: string }>(
  items: readonly I[],
  read: (part: I[], index: number, parts: number) => Promise<P[]>,
  size = SEVERAL_BATCH,
): Promise<{ found: P[]; read: number; failure: unknown }> {
  const parts = severalBatches(items, size);
  const found = new Map<string, P>();
  let done = 0;
  const ordered = () => [...found.values()].sort((a, b) => items.findIndex(i => i.key === a.itemKey) - items.findIndex(i => i.key === b.itemKey));
  for (const [i, part] of parts.entries()) {
    try {
      for (const p of await read(part, i + 1, parts.length)) if (!found.has(p.itemKey) && part.some(x => x.key === p.itemKey)) found.set(p.itemKey, p);
    } catch (failure) {
      return { found: ordered(), read: done, failure };
    }
    done += part.length;
  }
  return { found: ordered(), read: done, failure: null };
}
