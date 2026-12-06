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
