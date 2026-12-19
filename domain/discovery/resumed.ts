// A session resumed after the draft changed under it (readiness plan
// `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, item 1.5; overnight plan of 9 December 2026, second
// chat, item 3). A session's cards are worked out from the draft as it is now, so nothing is wrong; the person coming
// back days later is told so in one line. Pure: no I/O.

export const RESUMED_LINE = 'The process changed since this session\'s last answer; the cards follow the draft as it is now.';

/** A save of the session's own runs just after the draft's (an answer, then its count): within this, no change is said. */
export const RESUMED_MARGIN_MS = 5_000;

/**
 * The line when an open session is opened again and the working draft was saved after the session's last write by
 * more than the margin: an edit made elsewhere (the Process stage, Closing the gaps, another person). Null otherwise,
 * and when either time is missing.
 */
export function resumedLine(session: { status: string; updatedAt: string } | null, draftUpdatedAt: string | null | undefined): string | null {
  if (!session || session.status !== 'open' || !draftUpdatedAt) return null;
  const s = Date.parse(session.updatedAt), d = Date.parse(draftUpdatedAt);
  if (!Number.isFinite(s) || !Number.isFinite(d)) return null;
  return d - s > RESUMED_MARGIN_MS ? RESUMED_LINE : null;
}
