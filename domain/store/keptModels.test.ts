// Models kept in the browser by their hash (third chat, block 1 of the review of 12 December 2026): the rules the
// Supabase store uses to send the hashes it holds, put back the models the one read left out, and decide what to hold
// next. Made-up rows only. The database's side is held by supabase/tests/process_list_facts.sql (group 7); the store
// against a recording stand-in by processList.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProcessModel } from '../processModel/types.ts';
import { keepFrom, keptArgument, withKeptModels, type KeptModel, type ProcessListRow } from './processList.ts';

const model = (name: string, steps = 2) => ({ meta: { name }, steps: Array.from({ length: steps }, (_, i) => ({ id: `s-${i}`, name: `Made-up step ${i}` })) }) as unknown as ProcessModel;

/** A made-up process with an approved revision (hash ha) and a working draft (hash hw, or none). */
function row(opts: { draftHash?: string | null; sent?: boolean } = {}): ProcessListRow {
  const draftHash = opts.draftHash === undefined ? 'hw' : opts.draftHash;
  return {
    revisions: [{ id: 'r-2', rev_no: 2, state: 'working', model_hash: draftHash }, { id: 'r-1', rev_no: 1, state: 'approved', model_hash: 'ha' }],
    model: opts.sent === false ? null : model('Made-up draft', 3), latest_model: null, model_revision: 'r-2', latest_revision: null,
    model_kept: opts.sent === false, latest_kept: false,
    proposal_states: [], assessment: null, look: null, comments: [], sources: [], first_edits: [],
  };
}

test('what is held after a read: each model with its revision\'s hash, and nothing without a hash', () => {
  const held = keepFrom([row()]);
  assert.deepEqual([...held.keys()], ['r-2']);
  assert.equal(held.get('r-2')!.hash, 'hw');
  assert.deepEqual(JSON.parse(held.get('r-2')!.text), model('Made-up draft', 3));
  // A draft with no hash (written before hashes were) is never held, so it is always sent.
  assert.equal(keepFrom([row({ draftHash: null })]).size, 0);
  // The Portfolio's latest model, when it is another revision's, is held too.
  const superseded: ProcessListRow = { ...row(), revisions: [{ id: 'r-3', model_hash: 'hs' }], model: null, model_revision: null, latest_model: model('Made-up superseded'), latest_revision: 'r-3' };
  assert.deepEqual([...keepFrom([superseded]).entries()].map(([id, k]) => [id, k.hash]), [['r-3', 'hs']]);
  // What the read sends: every held revision's hash.
  assert.deepEqual(keptArgument(new Map([['r-2', { hash: 'hw', text: '{}' }], ['r-3', { hash: 'hs', text: '{}' }]])), { 'r-2': 'hw', 'r-3': 'hs' });
  assert.deepEqual(keptArgument(new Map()), {});
});

test('a model left out is put back from what is held, the same to the byte, as a new object each time', () => {
  const full = row();
  const held = keepFrom([full]);
  const back = withKeptModels(row({ sent: false }), held)!;
  assert.equal(JSON.stringify(back.model), JSON.stringify(full.model));
  assert.equal(back.model_kept, false);
  // Never the same object twice: a page that changed one could not change what is held.
  const again = withKeptModels(row({ sent: false }), held)!;
  assert.notEqual(back.model, again.model);
  (back.model as { meta: { name: string } }).meta.name = 'Changed by a page';
  assert.equal(withKeptModels(row({ sent: false }), held)!.model!.meta.name, 'Made-up draft');
  // A row with its models sent is left as it is.
  assert.equal(JSON.stringify(withKeptModels(full, new Map())), JSON.stringify({ ...full, model_kept: false, latest_kept: false }));
});

test('a model left out that is not held with the hash the row gives: the row is not used, so its process is read alone', () => {
  const held = keepFrom([row()]);
  assert.equal(withKeptModels(row({ sent: false }), new Map()), null, 'nothing held');
  const stale = new Map<string, KeptModel>([['r-2', { hash: 'h-old', text: held.get('r-2')!.text }]]);
  assert.equal(withKeptModels(row({ sent: false }), stale), null, 'held with another hash');
  assert.equal(withKeptModels(row({ sent: false, draftHash: null }), held), null, 'the revision has no hash');
  // The Portfolio's latest model, likewise.
  const latestLeft: ProcessListRow = { ...row(), revisions: [{ id: 'r-3', model_hash: 'hs' }], model: null, model_revision: null, latest_model: null, latest_revision: 'r-3', latest_kept: true };
  assert.equal(withKeptModels(latestLeft, held), null);
  const withLatest = new Map<string, KeptModel>([['r-3', { hash: 'hs', text: JSON.stringify(model('Made-up superseded')) }]]);
  assert.equal(withKeptModels(latestLeft, withLatest)!.latest_model!.meta.name, 'Made-up superseded');
});
