import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetFrom, DIGEST_RUN, startAnother, workspaceList } from './digestRun.ts';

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
