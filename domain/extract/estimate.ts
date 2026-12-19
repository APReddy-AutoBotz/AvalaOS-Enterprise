// About how many tokens a reading of sources will use, said before it starts (night of 10 December 2026, second
// chat, block 2). On the owner's walk of 26 November 2026 a reading of two short sources cost about 51,000 tokens
// where 10,000 to 35,000 was expected, and a person on a monthly allowance could not tell beforehand.
//
// A rule, not a measurement: it never stops a reading and asks nothing of the server. It counts what journey-extract
// does: two passes for every source (facts and steps), then four merges and the review (2s + 5 calls), the passes'
// cost growing with the passages and their length, and the merges' with what the passes found.
//
// Calibrated on the figures the project records for the platform key (gpt-5.5), see READING_COST below and the
// report claude/overnight-second-chat-11-dec.md:
// - the extraction check `ap-invoice` (5 sources, 276 passages, 30,790 characters): 115,492 to 120,276 tokens in
//   five runs after the reading split (23 November to 7 December 2026), about 118,000 on average;
// - the smallest calls on record: a pass of one tiny source about 1,700 to 2,100 tokens (steps 1,272 in and 419
//   out, facts 1,730 and 353), the merges about 6,500 to 13,500 each and the review about 4,600 to 7,300;
// - the owner's walk: a short spoken description and one PDF, about 51,000 (their length was not recorded).
// Another provider can use much more: Anthropic's one check on `ap-invoice` used about 179,000.

/** A source as the reading sees it: its passages and their length. */
export interface SourceSize { passages: number; characters: number }

/** The rule's figures. Change them only with a new recorded run, and the test that names it. */
export const READING_COST = {
  /** The four merges and the review, at their smallest. */
  fixed: 30_000,
  /** Two passes of a source, at their smallest (instructions and the answer's frame). */
  perSource: 3_800,
  /** Each passage's place and its share of what the merges list. */
  perPassage: 40,
  /** Each character of text: read twice by the passes, then what they found read again by the merges. */
  perCharacter: 1.88,
  /** The range around the middle: recorded runs of the same sources differ by a few per cent, readings that are cut off and asked again by more. */
  low: 0.85,
  high: 1.35,
} as const;

export interface ReadingEstimate { low: number; middle: number; high: number }

/** The size of a source from its passages. */
export function sizeOf(segments: readonly { text: string }[]): SourceSize {
  return { passages: segments.length, characters: segments.reduce((n, s) => n + (s.text ?? '').length, 0) };
}

/** Rounded the way a person reads a figure: to 1,000 under 100,000, else to 5,000. */
export function roundTokens(n: number): number {
  const step = n < 100_000 ? 1_000 : 5_000;
  return Math.max(step, Math.round(n / step) * step);
}

/** The estimate for reading these sources together; null when there is nothing to read. */
export function readingEstimate(sources: readonly SourceSize[]): ReadingEstimate | null {
  if (!sources.length) return null;
  const c = READING_COST;
  const passages = sources.reduce((n, s) => n + Math.max(0, s.passages), 0);
  const characters = sources.reduce((n, s) => n + Math.max(0, s.characters), 0);
  const middle = c.fixed + c.perSource * sources.length + c.perPassage * passages + c.perCharacter * characters;
  return { low: roundTokens(middle * c.low), middle: Math.round(middle), high: roundTokens(middle * c.high) };
}

const n = (x: number) => Math.round(x).toLocaleString('en-US');

/** What is left of this month's allowance, or null when there is none to count (a workspace's own key) or the server did not say. */
export function allowanceLeft(a: { budget: number | null; used: number | null } | null | undefined): number | null {
  if (!a || a.budget === null || a.used === null) return null;
  return Math.max(0, a.budget - a.used);
}

export type EstimateTone = 'plain' | 'may' | 'will' | 'none';

/** The line shown before a reading starts, and how it reads against what is left. */
export function estimateLine(e: ReadingEstimate, left: number | null): { text: string; tone: EstimateTone } {
  const use = `This reading will use about ${n(e.low)} to ${n(e.high)} tokens.`;
  if (left === null) return { text: use, tone: 'plain' };
  if (left <= 0) return { text: `${use} None is left of this month's allowance, so the reading cannot start until next month.`, tone: 'none' };
  const leftLine = left < 1_000 ? 'Less than 1,000 are left of this month\'s allowance.' : `About ${n(roundTokens(left))} are left of this month's allowance.`;
  const after = 'A reading that has started always finishes; once the allowance is used up, other AI work in this workspace stops until next month.';
  if (e.low > left) return { text: `${use} ${leftLine} That is more than is left. ${after}`, tone: 'will' };
  if (e.high > left) return { text: `${use} ${leftLine} It may use more than is left. ${after}`, tone: 'may' };
  return { text: `${use} ${leftLine}`, tone: 'plain' };
}
