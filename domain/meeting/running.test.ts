// "Someone else is running a call on this process" (readiness plan 1.4; overnight plan, round 2, item 10). Awaits the
// owner's decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { othersRunning, RUNNING_GRACE_MINUTES, runningLine, runningUntil, type RunningCall } from './running.ts';

const row = (userId: string, name: string, startedAt: string, minutes = 30): RunningCall => ({ userId, name, startedAt, minutes });

test('a call is read as running until its length plus one hour', () => {
  assert.equal(RUNNING_GRACE_MINUTES, 60);
  assert.equal(runningUntil('2026-12-10T09:00:00.000Z', 30), '2026-12-10T10:30:00.000Z');
  assert.equal(runningUntil('2026-12-10T09:00:00.000Z', 60), '2026-12-10T11:00:00.000Z');
});

test('others running: never mine, never past their time, the earliest first', () => {
  const rows = [
    row('me', 'Me Myself', '2026-12-10T09:00:00.000Z'),
    row('b', 'Ravi Kumar', '2026-12-10T09:20:00.000Z', 45),
    row('a', 'Asha Rao', '2026-12-10T09:05:00.000Z', 60),
    row('old', 'Old Call', '2026-12-10T07:00:00.000Z', 30),
    row('bad', 'Bad Time', 'not a time'),
  ];
  assert.deepEqual(othersRunning(rows, 'me', '2026-12-10T09:30:00.000Z').map(r => r.userId), ['a', 'b']);
  // Old Call ran from 07:00 for 30 minutes, so it is read as running until 08:30 and not after.
  assert.ok(othersRunning(rows, 'me', '2026-12-10T08:29:00.000Z').some(r => r.userId === 'old'));
  assert.ok(!othersRunning(rows, 'me', '2026-12-10T08:30:00.000Z').some(r => r.userId === 'old'));
  assert.deepEqual(othersRunning(rows, 'me', '2026-12-10T11:05:00.000Z'), [], 'Asha\'s 60 minutes plus one hour end at 11:05');
});

test('the line: nothing when nobody else runs a call; names, never an address; several joined', () => {
  assert.equal(runningLine([]), null);
  assert.equal(runningLine([row('a', 'Asha Rao', '2026-12-10T09:05:00.000Z')], 'UTC'),
    'Someone else is running a call on this process: Asha Rao, since 09:05. You can still start yours. Each Save keeps its own notes, and the second review shows any answer given since its call started.');
  const two = runningLine([row('a', 'asha@example.test', '2026-12-10T09:05:00.000Z'), row('b', 'Unnamed member', '2026-12-10T09:20:00.000Z'), row('c', 'Ravi Kumar', '2026-12-10T09:25:00.000Z')], 'UTC')!;
  assert.match(two, /: another member, since 09:05; another member, since 09:20 and Ravi Kumar, since 09:25\./);
  assert.doesNotMatch(two, /@/);
});
