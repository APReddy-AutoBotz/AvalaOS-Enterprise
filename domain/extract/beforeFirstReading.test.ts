// Everything a person can say about a process before its first reading survives that reading, on the Sources stage and
// in Discovery (second pass of 12 December 2026, after #467 found an approach "already decided" was dropped by it). The
// list of what a person can say, and where, is in `fixtures/beforeReading.ts`; the same walk on the screens is
// tests/e2e/before-first-reading.spec.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { validateModel } from '../processModel/validate.ts';
import { applyChanges, proposeChanges } from './rebase.ts';
import { FIELDS, STAYS_EMPTY, withEdits as withEditsOn, type Edit } from './fixtures/beforeReading.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const withEdits = (edits: Edit[]) => withEditsOn(gold(), edits);
/** The two ways a first reading is applied: what the Sources stage ticks (all, on a first reading) and Discovery's defaults. */
const WAYS = {
  'the Sources stage': (before: ProcessModel, read: ProcessModel) => {
    const set = proposeChanges(before, read);
    return applyChanges(before, read, new Set(set.first ? set.changes.map(c => c.id) : set.changes.filter(c => c.defaultSelected).map(c => c.id)));
  },
  'Discovery': (before: ProcessModel, read: ProcessModel) => {
    const set = proposeChanges(before, read);
    return applyChanges(before, read, new Set(set.changes.filter(c => c.defaultSelected).map(c => c.id)));
  },
};

for (const [way, apply] of Object.entries(WAYS)) {
  for (const f of FIELDS) {
    test(`${way}: ${f.name}, set before the first reading, survives it`, () => {
      const before = withEdits(f.edits);
      assert.equal(before.steps.length, 0, 'no step before the reading');
      const after = apply(before, gold());
      const v = validateModel(after);
      assert.equal(v.valid, true, JSON.stringify(v.issues.slice(0, 3)));
      assert.ok(after.steps.length >= gold().steps.length, 'the reading\'s steps are in');
      assert.deepEqual(f.kept(after), f.kept(before));
      assert.notEqual(f.kept(before), undefined, 'the edit set something');
      assert.equal(proposeChanges(before, gold()).first, STAYS_EMPTY.includes(f.name), 'a first reading, or not, as listed');
    });
  }

  test(`${way}: everything set before the first reading at once survives it`, () => {
    // An approach decided and "documented as it is" exclude each other: the last one given stands, as on screen.
    const before = withEdits(FIELDS.flatMap(f => f.edits));
    const after = apply(before, gold());
    assert.equal(validateModel(after).valid, true);
    for (const f of FIELDS) assert.deepEqual(f.kept(after), f.kept(before), f.name);
  });
}
