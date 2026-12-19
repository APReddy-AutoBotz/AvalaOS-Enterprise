// A sprint's burndown and cycle time from the board's history (domain/workitems/flow.ts). Made-up items and times.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ItemEvent } from './collab.ts';
import type { Sprint } from './sprints.ts';
import { burndown, cycleLines, cycleTime, daysText, sprintCycleTime, stateAt, type ItemFlow } from './flow.ts';

let seq = 0;
const created = (item: string, at: string): ItemEvent => ({ id: String(++seq), workItemId: item, actorId: null, kind: 'created', field: null, oldValue: null, newValue: null, createdAt: at });
const change = (item: string, field: 'status' | 'sprint', from: string | null, to: string | null, at: string): ItemEvent =>
  ({ id: String(++seq), workItemId: item, actorId: null, kind: 'changed', field, oldValue: from, newValue: to, createdAt: at });
const flow = (id: string, status: string, sprintId: string | null, events: ItemEvent[] | null): ItemFlow => ({ item: { id, status: status as never, sprintId }, events });

const SPRINT: Sprint = {
  id: 'sp1', projectId: 'p1', name: 'Sprint 1', goal: '', startsOn: '2026-12-01', endsOn: '2026-12-04', state: 'closed',
  startedAt: '2026-12-01T09:00:00.000Z', closedAt: '2026-12-04T17:00:00.000Z',
};

// A: in the sprint from the start, started on day 1, done on day 2.
// B: in the sprint from the start, started on day 2, never done; moved out when the sprint was completed.
// C: added on day 3, straight from To do to Done the same day (no start of work recorded).
// D: made before the history began (no "created" row), in the sprint all along, done on day 3.
// E: on another board's sprint all along.
const FLOWS: ItemFlow[] = [
  flow('A', 'done', 'sp1', [created('A', '2026-11-30T10:00:00.000Z'), change('A', 'sprint', null, 'sp1', '2026-11-30T11:00:00.000Z'),
    change('A', 'status', 'todo', 'in_progress', '2026-12-01T10:00:00.000Z'), change('A', 'status', 'in_progress', 'done', '2026-12-02T22:00:00.000Z')]),
  flow('B', 'in_progress', null, [created('B', '2026-11-30T10:00:00.000Z'), change('B', 'sprint', null, 'sp1', '2026-11-30T11:00:00.000Z'),
    change('B', 'status', 'todo', 'in_progress', '2026-12-02T09:00:00.000Z'), change('B', 'sprint', 'sp1', null, '2026-12-04T17:00:00.000Z')]),
  flow('C', 'done', 'sp1', [created('C', '2026-12-03T08:00:00.000Z'), change('C', 'sprint', null, 'sp1', '2026-12-03T08:00:00.000Z'),
    change('C', 'status', 'todo', 'done', '2026-12-03T12:00:00.000Z')]),
  flow('D', 'done', 'sp1', [change('D', 'status', 'todo', 'testing', '2026-12-02T08:00:00.000Z'), change('D', 'status', 'testing', 'done', '2026-12-03T08:00:00.000Z')]),
  flow('E', 'todo', 'other', [created('E', '2026-11-30T10:00:00.000Z')]),
];

test('stateAt: what an item was at a moment, from its changes', () => {
  const b = FLOWS[1] as ItemFlow & { events: ItemEvent[] };
  assert.deepEqual(stateAt(b, '2026-12-01T12:00:00.000Z'), { exists: true, sprintId: 'sp1', status: 'todo' });
  assert.deepEqual(stateAt(b, '2026-12-03T12:00:00.000Z'), { exists: true, sprintId: 'sp1', status: 'in_progress' });
  assert.equal(stateAt(b, '2026-12-04T17:00:00.000Z').sprintId, null, 'moved out at completion');
  const c = FLOWS[2] as ItemFlow & { events: ItemEvent[] };
  assert.equal(stateAt(c, '2026-12-02T12:00:00.000Z').exists, false, 'not yet made');
  const d = FLOWS[3] as ItemFlow & { events: ItemEvent[] };
  assert.deepEqual(stateAt(d, '2026-12-01T12:00:00.000Z'), { exists: true, sprintId: 'sp1', status: 'todo' }, 'made before the history: its first change tells what it was');
});

test('cycle time: from the first move into work to the last move to Done; unknown when the history cannot tell', () => {
  const a = cycleTime(FLOWS[0]);
  assert.equal(a.kind, 'done');
  assert.equal(a.kind === 'done' && Math.round(a.days * 100) / 100, 1.5);
  assert.deepEqual(cycleTime(FLOWS[1]), { kind: 'open' });
  assert.deepEqual(cycleTime(FLOWS[2]), { kind: 'unknown', why: 'no_start' }, 'straight to Done: no start of work');
  assert.equal(cycleTime(FLOWS[3]).kind, 'done', 'Testing counts as work started');
  assert.deepEqual(cycleTime(flow('X', 'done', 'sp1', null)), { kind: 'unknown', why: 'not_read' });
  assert.deepEqual(cycleTime(flow('Y', 'done', 'sp1', [change('Y', 'status', 'in_review', 'testing', '2026-12-02T08:00:00.000Z'), change('Y', 'status', 'testing', 'done', '2026-12-02T20:00:00.000Z')])),
    { kind: 'unknown', why: 'no_start' }, 'already under way at its first change: the start was earlier than the history shows');
  assert.deepEqual(cycleTime(flow('Z', 'done', 'sp1', [change('Z', 'status', 'todo', 'in_progress', '2026-12-01T08:00:00.000Z')])), { kind: 'unknown', why: 'no_finish' });
  // Reopened and finished again: the cycle runs to the last Done.
  const r = cycleTime(flow('R', 'done', 'sp1', [change('R', 'status', 'todo', 'in_progress', '2026-12-01T00:00:00.000Z'),
    change('R', 'status', 'in_progress', 'done', '2026-12-01T12:00:00.000Z'), change('R', 'status', 'done', 'in_progress', '2026-12-02T00:00:00.000Z'),
    change('R', 'status', 'in_progress', 'done', '2026-12-03T00:00:00.000Z')]));
  assert.equal(r.kind === 'done' && r.days, 2);
});

test('the sprint\'s cycle time: the middle value and the range of what is known, the rest counted', () => {
  const c = sprintCycleTime(SPRINT, [...FLOWS, flow('X', 'done', 'sp1', null)]);
  assert.equal(c.counted, 2);
  assert.equal(c.middle, (1.5 + 1) / 2);
  assert.deepEqual([c.shortest, c.longest], [1, 1.5]);
  assert.deepEqual([c.noStart, c.noFinish, c.notRead], [1, 0, 1]);
  assert.deepEqual(cycleLines(c), [
    'Cycle time of 2 finished items: the middle is 1.3 days, from 1 day to 1.5 days, from the start of work to Done.',
    '1 finished item is left out: the board\'s history shows no start of work for it.',
    '1 finished item is left out: its history could not be read.',
  ]);
  assert.deepEqual(cycleLines(sprintCycleTime(SPRINT, [])), ['No finished work in this sprint has a cycle time yet.']);
  assert.equal(daysText(0.44), '0.4 days');
  // Work done within the hour reads as such, never "0 days"; nothing at all is still 0.
  assert.equal(daysText(0.001), 'less than 0.1 days');
  assert.equal(daysText(0.049), 'less than 0.1 days');
  assert.equal(daysText(0.05), '0.1 days');
  assert.equal(daysText(0), '0 days');
});

test('burndown: by day, with work that joined and work that left; the last point is just before completion', () => {
  const b = burndown(SPRINT, FLOWS, '2026-12-10T00:00:00.000Z');
  assert.equal(b.kind, 'drawn');
  if (b.kind !== 'drawn') return;
  assert.deepEqual(b.points.map(p => [p.label, p.inSprint, p.left]), [
    ['Start', 3, 3],       // A, B, D
    ['2026-12-01', 3, 3],
    ['2026-12-02', 3, 2],  // A done
    ['2026-12-03', 4, 1],  // C joined and finished; D finished
    ['Completed', 4, 1],   // B still in it, just before it moved out
  ]);
  assert.deepEqual(b.ideal, { from: 3, to: '2026-12-04' });
  assert.equal(b.notRead, 0);
  const unread = burndown(SPRINT, [...FLOWS, flow('X', 'todo', 'sp1', null)], '2026-12-10T00:00:00.000Z');
  assert.equal(unread.kind === 'drawn' && unread.notRead, 1, 'an item whose history could not be read is counted, not drawn');
});

test('burndown: an active sprint runs to now; none before a sprint starts, without a start, or too long', () => {
  const active: Sprint = { ...SPRINT, state: 'active', closedAt: null };
  const b = burndown(active, FLOWS, '2026-12-02T12:00:00.000Z');
  assert.deepEqual(b.kind === 'drawn' && b.points.map(p => p.label), ['Start', '2026-12-01', 'Now']);
  assert.deepEqual(burndown({ ...SPRINT, state: 'planned' }, FLOWS, '2026-12-02T00:00:00.000Z'), { kind: 'none', why: 'not_started' });
  assert.deepEqual(burndown({ ...active, startedAt: null, startsOn: null }, FLOWS, '2026-12-02T00:00:00.000Z'), { kind: 'none', why: 'no_start_date' });
  assert.deepEqual(burndown(active, FLOWS, '2027-06-01T00:00:00.000Z'), { kind: 'none', why: 'too_long' });
  const noEnd = burndown({ ...active, endsOn: null }, FLOWS, '2026-12-02T12:00:00.000Z');
  assert.equal(noEnd.kind === 'drawn' && noEnd.ideal, null, 'no end date, no guide');
});
