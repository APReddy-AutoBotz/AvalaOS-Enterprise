import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetFrom, DIGEST_RUN, doneEarlier, runOrder, runStateFrom, startAnother, workspaceList } from './digestRun.ts';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';

test('before the migration the list is not there, and the run reads everything at once as before', () => {
  assert.equal(workspaceList(undefined), null);
});

test('after it, the workspaces are read in the order given; anything not an id is left out', () => {
  assert.deepEqual(workspaceList([A, B]), [A, B]);
  assert.deepEqual(workspaceList([A, 'x', 7, null, B]), [A, B]);
  assert.deepEqual(workspaceList([]), []);
  assert.throws(() => workspaceList({ ids: [A] }), /no list/, 'an answer that is not a list is an error, never "no workspaces"');
});

test('a run starts a workspace only while it has time left, inside the free plan\'s 150 seconds', () => {
  assert.ok(DIGEST_RUN.budgetMs < 150_000);
  assert.equal(startAnother(0, 0), true);
  assert.equal(startAnother(0, DIGEST_RUN.budgetMs - 1), true);
  assert.equal(startAnother(0, DIGEST_RUN.budgetMs), false);
  assert.equal(startAnother(1000, 61_000, 60_000), false);
});

test('the optional setting gives whole seconds between 10 and 380; anything else keeps the default', () => {
  assert.equal(budgetFrom('300'), 300_000);
  assert.equal(budgetFrom(undefined), DIGEST_RUN.budgetMs);
  assert.equal(budgetFrom(''), DIGEST_RUN.budgetMs);
  assert.equal(budgetFrom('5'), DIGEST_RUN.budgetMs);
  assert.equal(budgetFrom('400'), DIGEST_RUN.budgetMs, 'past a paid plan\'s 400 s there would be no room to stop cleanly');
  assert.equal(budgetFrom('1.5'), DIGEST_RUN.budgetMs);
});

// Migration digest_resume (long day of 12 to 13 December 2026, block 3): the next run goes on where the last stopped.
const W = ['1', '2', '3', '4', '5'].map(n => `0000000${n}-0000-4000-8000-000000000000`);

test('no state (digest_resume not applied): every run starts at the first workspace, as before', () => {
  assert.equal(runStateFrom(undefined), null);
  assert.deepEqual(runOrder(W, null), W);
});

test('a run starts after the workspace the last one finished, and goes round to the first', () => {
  // Starting at the first again (the rule before) fails this: the last workspaces would wait for ever.
  assert.deepEqual(runOrder(W, { lastFinished: W[1], finished: [], partial: null }), [W[2], W[3], W[4], W[0], W[1]]);
  assert.deepEqual(runOrder(W, { lastFinished: W[4], finished: [], partial: null }), W);
  assert.deepEqual(runOrder(W, { lastFinished: null, finished: [], partial: null }), W);
});

test('a workspace deleted since keeps its place: the turn goes on from the first id after it', () => {
  const gone = '00000002-5000-4000-8000-000000000000';
  assert.deepEqual(runOrder(W, { lastFinished: gone, finished: [], partial: null }), [W[2], W[3], W[4], W[0], W[1]]);
});

test('a second run the same morning leaves out the workspaces finished today', () => {
  // Without the filter, W[0] and W[1] would be read twice this morning.
  assert.deepEqual(runOrder(W, { lastFinished: W[1], finished: [W[0], W[1]], partial: null }), [W[2], W[3], W[4]]);
  assert.deepEqual(runOrder(W, { lastFinished: W[4], finished: W, partial: null }), []);
});

test('inside the workspace a run stopped in, the people it did are skipped, and only there', () => {
  const s = runStateFrom({ lastFinished: W[1], finished: [W[1]], partial: { workspace: W[2].toUpperCase(), people: [W[0]] } })!;
  assert.deepEqual([...doneEarlier(s, W[2])], [W[0]]);
  assert.deepEqual([...doneEarlier(s, W[3])], []);
  assert.deepEqual([...doneEarlier(null, W[2])], []);
});

test('the state is read safely: anything not an id is left out', () => {
  assert.deepEqual(runStateFrom({ lastFinished: 'x', finished: [W[0], 3, 'no'], partial: { workspace: 'bad', people: [W[1]] } }),
    { lastFinished: null, finished: [W[0]], partial: null });
  assert.deepEqual(runStateFrom(null), { lastFinished: null, finished: [], partial: null });
});
