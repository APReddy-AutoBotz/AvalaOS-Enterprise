// How a sprint's work flowed, from the board's own history (first chat, round 2 of 11 December 2026, block 4;
// docs/next-plan.md, the Delivery board's step 3, "burndown and cycle time"). Every status and sprint change of an
// item is kept by the database since migration board_collaboration, with a "created" row for every item made since
// then (app_private.log_work_item_change). Sprints came with the same migration, so every day of every sprint lies
// inside the history. An item or a day the history cannot tell is left out and counted, never guessed.
import type { ItemEvent } from './collab.ts';
import type { WorkItem, WorkStatus } from './board.ts';
import { DEFAULT_COLUMNS, isDone, isWorking, type BoardColumn } from './columns.ts';
import type { Sprint } from './sprints.ts';

/**
 * Statuses that mean the work has started and is not finished, on the eight. Blocked and On hold do not start it. On a
 * board with its own columns the kinds decide (columns.ts): every measure here takes the board's columns, and reads
 * an old status by today's kind of its column, which is never removed, only retired.
 */
export const WORKING: readonly WorkStatus[] = ['in_progress', 'in_review', 'testing', 'ready_for_release'];
/** The most days a burndown draws; a longer sprint says so instead. */
export const BURNDOWN_MAX_DAYS = 92;
const DAY_MS = 86_400_000;

/** An item with its history; `events` is null when the history could not be read. */
export interface ItemFlow { item: Pick<WorkItem, 'id' | 'status' | 'sprintId'>; events: ItemEvent[] | null }

const byTime = (a: ItemEvent, b: ItemEvent) => a.createdAt.localeCompare(b.createdAt) || Number(a.id) - Number(b.id);

/**
 * What an item was at a moment: whether it existed, its sprint and its status. A field's value at `at` is the
 * newest change to it at or before then; with none, the value it had before its first later change; with no change
 * at all, its value now. An item with no "created" row was made before the history began, before any sprint.
 */
export function stateAt(flow: ItemFlow & { events: ItemEvent[] }, at: string): { exists: boolean; sprintId: string | null; status: string } {
  const events = [...flow.events].sort(byTime);
  const created = events.find(e => e.kind === 'created');
  if (created && created.createdAt > at) return { exists: false, sprintId: null, status: flow.item.status };
  const valueAt = (field: 'sprint' | 'status', now: string | null): string | null => {
    const changes = events.filter(e => e.kind === 'changed' && e.field === field);
    const before = changes.filter(e => e.createdAt <= at);
    if (before.length) return before[before.length - 1].newValue;
    const after = changes.find(e => e.createdAt > at);
    return after ? after.oldValue : now;
  };
  return { exists: true, sprintId: valueAt('sprint', flow.item.sprintId ?? null), status: valueAt('status', flow.item.status) ?? flow.item.status };
}

export type CycleTime =
  | { kind: 'done'; days: number; started: string; finished: string }
  | { kind: 'open' }
  | { kind: 'unknown'; why: 'not_read' | 'no_start' | 'no_finish' };

/**
 * An item's cycle time: from the first time its status became one of WORKING to the last time it became Done.
 * Only for an item that is done now. The start is unknown when the history shows no move into work before the
 * finish (it went straight to Done), or shows the work already under way at its first recorded change.
 */
export function cycleTime(flow: ItemFlow, cols: readonly BoardColumn[] = DEFAULT_COLUMNS): CycleTime {
  if (!isDone(cols, flow.item.status)) return { kind: 'open' };
  if (!flow.events) return { kind: 'unknown', why: 'not_read' };
  const changes = flow.events.filter(e => e.kind === 'changed' && e.field === 'status').sort(byTime);
  const last = changes[changes.length - 1];
  if (!last || !isDone(cols, last.newValue ?? '')) return { kind: 'unknown', why: changes.length ? 'no_finish' : 'no_start' };
  if (isWorking(cols, changes[0].oldValue ?? '')) return { kind: 'unknown', why: 'no_start' };
  const start = changes.find(e => isWorking(cols, e.newValue ?? ''));
  if (!start || start.createdAt > last.createdAt) return { kind: 'unknown', why: 'no_start' };
  const days = (Date.parse(last.createdAt) - Date.parse(start.createdAt)) / DAY_MS;
  return { kind: 'done', days, started: start.createdAt, finished: last.createdAt };
}

export interface CycleSummary {
  /** Finished items whose cycle time is known. */
  counted: number;
  /** The middle value, and the shortest and longest, in days; null when none is counted. */
  middle: number | null; shortest: number | null; longest: number | null;
  /** Finished items left out, by why. */
  noStart: number; noFinish: number; notRead: number;
}

/** The cycle time of the work finished in a sprint: the items in it now that are done. */
export function sprintCycleTime(sprint: Pick<Sprint, 'id'>, flows: ItemFlow[], cols: readonly BoardColumn[] = DEFAULT_COLUMNS): CycleSummary {
  const times = flows.filter(f => (f.item.sprintId ?? null) === sprint.id).map(f => cycleTime(f, cols));
  const days = times.flatMap(t => (t.kind === 'done' ? [t.days] : [])).sort((a, b) => a - b);
  const n = days.length;
  const middle = n === 0 ? null : n % 2 ? days[(n - 1) / 2] : (days[n / 2 - 1] + days[n / 2]) / 2;
  const count = (why: string) => times.filter(t => t.kind === 'unknown' && t.why === why).length;
  return { counted: n, middle, shortest: n ? days[0] : null, longest: n ? days[n - 1] : null, noStart: count('no_start'), noFinish: count('no_finish'), notRead: count('not_read') };
}

export interface BurndownPoint {
  /** The day (UTC), or the moment for the first and last points. */
  date: string;
  label: string;
  /** Items in the sprint at that moment, and those of them not done. */
  inSprint: number; left: number;
}
export type Burndown =
  | { kind: 'drawn'; points: BurndownPoint[]; endsOn: string | null; ideal: { from: number; to: string } | null; notRead: number }
  | { kind: 'none'; why: 'not_started' | 'no_start_date' | 'too_long' };

const dayOf = (iso: string) => iso.slice(0, 10);
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
const endOfDay = (day: string) => `${day}T23:59:59.999Z`;

/**
 * A sprint's burndown by day, in items: how many were in the sprint and how many of them were not done, at its
 * start, at the end of each day (UTC), and at its completion or now. A completed sprint's last point is just
 * before it was completed, before its unfinished work moved out. Items whose history could not be read are left
 * out and counted. The guide runs from the work in the sprint at its start to none at the end of its end date.
 */
export function burndown(sprint: Sprint, flows: ItemFlow[], now: string, cols: readonly BoardColumn[] = DEFAULT_COLUMNS): Burndown {
  if (sprint.state === 'planned') return { kind: 'none', why: 'not_started' };
  const startAt = sprint.startedAt ?? (sprint.startsOn ? `${sprint.startsOn}T00:00:00.000Z` : null);
  if (!startAt) return { kind: 'none', why: 'no_start_date' };
  const lastAt = sprint.state === 'closed' && sprint.closedAt ? new Date(Date.parse(sprint.closedAt) - 1).toISOString() : now;
  if (lastAt < startAt) return { kind: 'none', why: 'not_started' };
  const firstDay = dayOf(startAt), lastDay = dayOf(lastAt);
  if ((Date.parse(lastDay) - Date.parse(firstDay)) / DAY_MS > BURNDOWN_MAX_DAYS) return { kind: 'none', why: 'too_long' };

  const read = flows.filter((f): f is ItemFlow & { events: ItemEvent[] } => f.events !== null);
  const count = (at: string) => {
    let inSprint = 0, left = 0;
    for (const f of read) {
      const s = stateAt(f, at);
      if (!s.exists || s.sprintId !== sprint.id) continue;
      inSprint += 1;
      if (!isDone(cols, s.status)) left += 1;
    }
    return { inSprint, left };
  };
  const points: BurndownPoint[] = [{ date: startAt, label: 'Start', ...count(startAt) }];
  for (let day = firstDay; day <= lastDay; day = nextDay(day)) {
    const at = day === lastDay ? lastAt : endOfDay(day);
    points.push({ date: day === lastDay ? lastAt : day, label: day === lastDay ? (sprint.state === 'closed' ? 'Completed' : 'Now') : day, ...count(at) });
  }
  const endsOn = sprint.endsOn ?? null;
  return { kind: 'drawn', points, endsOn, ideal: endsOn && endsOn >= firstDay ? { from: points[0].inSprint, to: endsOn } : null, notRead: flows.length - read.length };
}

/**
 * Days as a person reads them: "0.4 days", "1 day", "3.5 days". Under a twentieth of a day (about an hour) it says
 * "less than 0.1 days", never "0 days" (found by the Board's journey test: work done within minutes read "0 days").
 */
export function daysText(days: number): string {
  const r = Math.round(days * 10) / 10;
  if (r === 0 && days > 0) return 'less than 0.1 days';
  return `${r} ${r === 1 ? 'day' : 'days'}`;
}

/** The cycle time in one or two plain sentences. */
export function cycleLines(c: CycleSummary): string[] {
  const lines: string[] = [];
  if (c.counted === 0) lines.push('No finished work in this sprint has a cycle time yet.');
  else if (c.counted === 1) lines.push(`Cycle time of the 1 finished item: ${daysText(c.middle!)}, from the start of work to Done.`);
  else lines.push(`Cycle time of ${c.counted} finished items: the middle is ${daysText(c.middle!)}, from ${daysText(c.shortest!)} to ${daysText(c.longest!)}, from the start of work to Done.`);
  if (c.noStart) lines.push(`${c.noStart} finished ${c.noStart === 1 ? 'item is' : 'items are'} left out: the board's history shows no start of work for ${c.noStart === 1 ? 'it' : 'them'}.`);
  if (c.noFinish) lines.push(`${c.noFinish} finished ${c.noFinish === 1 ? 'item is' : 'items are'} left out: the board's history does not show ${c.noFinish === 1 ? 'it' : 'them'} reaching Done.`);
  if (c.notRead) lines.push(`${c.notRead} finished ${c.notRead === 1 ? 'item is' : 'items are'} left out: ${c.notRead === 1 ? 'its' : 'their'} history could not be read.`);
  return lines;
}
