// The hold-back rule's replay (plan `claude/hold-back-rule-plan-6-dec.md`, part 4; eval/README.md "The call replay",
// set `held`). It replays the made-up notes M1 and the same notes with five planted numbers (H1, `h1-notes.txt`) through
// the call panel, as the call replay does, and checks two things:
//
// 1. the server holds back what the rule finds: for every call, the counts by kind the server reports (`held` in
//    `journey-ai`'s answer) equal the counts the same rule finds in the segments the replay sent. A server without the
//    rule reports nothing, and the check says so.
// 2. holding back costs nothing on the measure: H1's hand-written answers found right are within one of M1's.
//
// It prints numbers and kinds only, never a value: the planted values are published test numbers, but the readout keeps
// the replay's rule of printing nothing read.
import { heldCounts, type HeldCounts, type HeldKind } from '../../../domain/ai/holdBack.ts';

export const HELD_SET = { plain: 'M1', planted: 'H1', file: 'h1-notes.txt' } as const;

/** What was planted in H1, by kind: one each. */
export const PLANTED: Record<HeldKind, number> = { card: 1, bank_account: 2, bank_code: 0, identity: 1, phone: 1, secret: 0 };

/** One call of the replay: what the rule finds in the segments sent, and what the server said it held back. */
export interface HeldCall { sent: HeldCounts; reported: HeldCounts | undefined }

export const sentCounts = (texts: string[]): HeldCounts => heldCounts(texts.join('\n'));

const total = (c: HeldCounts | undefined) => Object.values(c ?? {}).reduce((n, v) => n + (v ?? 0), 0);
const same = (a: HeldCounts, b: HeldCounts) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<HeldKind>;
  return [...keys].every(k => (a[k] ?? 0) === (b[k] ?? 0));
};

export interface HeldReadout {
  calls: number;
  /** Calls whose segments held something the rule finds. */
  withHeld: number;
  /** Of those, calls where the server's counts equal the rule's. */
  matched: number;
  /** Calls where the server reported no counts at all (a server without the rule, or before part 2 is deployed). */
  unreported: number;
  /** Calls where the server reported holding back something the rule does not find in what was sent. */
  unexpected: number;
  /** Every kind the rule found across the calls, as counted from what was sent. */
  byKind: HeldCounts;
  /** H1's hand-written answers found right, and M1's. */
  right: { plain: number; planted: number };
  passed: boolean;
}

export function heldReadout(calls: HeldCall[], right: { plain: number; planted: number }): HeldReadout {
  const withHeld = calls.filter(c => total(c.sent) > 0);
  const byKind: HeldCounts = {};
  for (const c of withHeld) for (const [k, n] of Object.entries(c.sent)) byKind[k as HeldKind] = (byKind[k as HeldKind] ?? 0) + (n ?? 0);
  const matched = withHeld.filter(c => c.reported && same(c.sent, c.reported)).length;
  const unreported = calls.filter(c => c.reported === undefined).length;
  const unexpected = calls.filter(c => total(c.sent) === 0 && total(c.reported) > 0).length;
  const seen = (Object.keys(PLANTED) as HeldKind[]).every(k => !PLANTED[k] || (byKind[k] ?? 0) > 0);
  const passed = withHeld.length > 0 && matched === withHeld.length && unexpected === 0 && seen && Math.abs(right.plain - right.planted) <= 1;
  return { calls: calls.length, withHeld: withHeld.length, matched, unreported, unexpected, byKind, right, passed };
}

export function renderHeld(r: HeldReadout): string {
  const kinds = (Object.entries(r.byKind) as [HeldKind, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
  return [
    `The hold-back replay: ${r.calls} calls, ${r.withHeld} sending something the rule holds back (${kinds}).`,
    r.unreported === r.calls
      ? 'The server reported nothing held back on any call: it does not carry the rule yet (part 2 is not deployed).'
      : `The server's counts equal the rule's on ${r.matched} of ${r.withHeld} calls; ${r.unreported} calls reported no counts; ${r.unexpected} reported something the rule does not find.`,
    `Hand-written answers found right: M1 ${r.right.plain}, H1 ${r.right.planted} (within one: ${Math.abs(r.right.plain - r.right.planted) <= 1 ? 'yes' : 'no'}).`,
    r.passed ? 'Passed.' : 'Not passed.',
  ].join('\n');
}
