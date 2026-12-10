// The call's cap (owner, 26 November 2026; overnight plan, round 2, item 9): it scales with the call's length, the end
// keeps its share, and a call's use is counted from what the server reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterCallUse, CALL_CAP, CALLS_A_READING, capFor, capReachedDuringCall, NO_CALL_USE, roomAtEnd, roomDuringCall } from './limits.ts';

test('the cap scales with the call\'s length: 150,000 tokens and 70 calls for each 30 minutes, of which the end keeps its share', () => {
  assert.deepEqual(capFor(30), { tokens: 150_000, calls: 70, keptForEnd: { tokens: 23_000, calls: 4 } });
  assert.deepEqual(capFor(60), { tokens: 300_000, calls: 140, keptForEnd: { tokens: 46_000, calls: 8 } });
  assert.deepEqual(capFor(45), { tokens: 225_000, calls: 105, keptForEnd: { tokens: 34_500, calls: 6 } });
  assert.equal(capFor(0).tokens, Math.round(CALL_CAP.tokens / 30), 'a call of no minutes is counted as one');
});

test('a call\'s use: one call each, with the tokens the server reported, none when it reported none', () => {
  let u = afterCallUse(NO_CALL_USE, { input: 1_200, output: 300 });
  assert.deepEqual(u, { tokens: 1_500, calls: 1 });
  u = afterCallUse(u, null);
  assert.deepEqual(u, { tokens: 1_500, calls: 2 });
  assert.deepEqual(afterCallUse(u, { input: -5, output: 10 }), { tokens: 1_510, calls: 3 }, 'a negative count is not taken off');
});

test('during the call: under the cap less the end\'s share; at the end: under the whole cap', () => {
  const c = capFor(30);
  const during = c.tokens - c.keptForEnd.tokens;
  assert.equal(roomDuringCall({ tokens: during - 1, calls: 0 }, CALLS_A_READING, 30), true);
  assert.equal(roomDuringCall({ tokens: during, calls: 0 }, CALLS_A_READING, 30), false);
  assert.equal(roomDuringCall({ tokens: 0, calls: c.calls - c.keptForEnd.calls - CALLS_A_READING }, CALLS_A_READING, 30), true);
  assert.equal(roomDuringCall({ tokens: 0, calls: c.calls - c.keptForEnd.calls - CALLS_A_READING + 1 }, CALLS_A_READING, 30), false);
  assert.equal(capReachedDuringCall({ tokens: during, calls: 0 }, 30), true);
  assert.equal(roomAtEnd({ tokens: during, calls: 0 }, 2, 30), true, 'the end still reads');
  assert.equal(roomAtEnd({ tokens: c.tokens, calls: 0 }, 1, 30), false);
  assert.equal(roomAtEnd({ tokens: 0, calls: c.calls - 1 }, 2, 30), false);
});
