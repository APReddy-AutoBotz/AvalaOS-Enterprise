// "Someone else is running a call on this process" (readiness plan 1.4; overnight plan, round 2, item 10). Awaits the
// owner's decision: it puts a call's existence on the server, never its content. When a call starts, the page notes
// who started it and when, for how long it is planned (table running_calls, migration
// 20261210090000_running_calls.sql, written as a file only). The row holds no notes, no questions and no answers.
// It is removed at Save and at Discard, and read as gone after the call's length plus one hour, so a call left
// unfinished does not say "running" for ever. Another analyst preparing a call on the same process sees the line on
// the briefing before starting; nothing is blocked, since #351 already keeps two Saves from overwriting each other
// silently. People are named by the name they set, never by an email address.
import { clock } from './words.ts';

/** A call is read as running until its planned length plus this, unless it was saved or discarded first. */
export const RUNNING_GRACE_MINUTES = 60;

/** One running call, as the store gives it: who started it (their name, never their address), when, for how long. */
export interface RunningCall { userId: string; name: string; startedAt: string; minutes: number }

/** When a call that started at `startedAt` for `minutes` stops being read as running. */
export function runningUntil(startedAt: string, minutes: number): string {
  return new Date(Date.parse(startedAt) + (Math.max(0, minutes) + RUNNING_GRACE_MINUTES) * 60_000).toISOString();
}

/** The calls other people are running on the process now: not mine, not past their time, the earliest first. */
export function othersRunning(rows: readonly RunningCall[], meId: string, now: string): RunningCall[] {
  const t = Date.parse(now);
  return rows
    .filter(r => r.userId !== meId && Number.isFinite(Date.parse(r.startedAt)) && Date.parse(runningUntil(r.startedAt, r.minutes)) > t)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** A person's name for the line: the name they set; "another member" when there is none, or it looks like an address. */
const nameOf = (r: RunningCall) => (r.name.trim() && !r.name.includes('@') && r.name !== 'Unnamed member' ? r.name.trim() : 'another member');

/** The briefing's line, or null when nobody else is running a call on the process. */
export function runningLine(others: readonly RunningCall[], timeZone?: string): string | null {
  if (!others.length) return null;
  const who = others.map(r => `${nameOf(r)}, since ${clock(r.startedAt, timeZone)}`);
  const list = who.length === 1 ? who[0]! : `${who.slice(0, -1).join('; ')} and ${who[who.length - 1]}`;
  return `Someone else is running a call on this process: ${list}. You can still start yours. Each Save keeps its own notes, and the second review shows any answer given since its call started.`;
}
