// Everything a person said or confirmed survives a later reading, on the Sources stage and in Discovery's update (second
// chat, block 3 of the evening of 12 December 2026). The list, and the edits that say each thing, is
// `fixtures/afterReading.ts`; the same walk on the screens, with what is kept apart from the model, is
// tests/e2e/after-a-later-reading.spec.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { validateModel } from '../processModel/validate.ts';
import { applyChanges, proposeChanges } from './rebase.ts';
import { LATER_FIELDS, withLaterEdits } from './fixtures/afterReading.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

/** The later readings: the same sources read again, and a reading that brings one more rule (an update, say). */
const READINGS: Record<string, () => ProcessModel> = {
  'the same sources read again': gold,
  'a reading that brings something new': () => {
    const m = gold();
    m.rules.push({ ...structuredClone(m.rules[0]!), id: 'r-made-up', name: 'Made-up: invoices over 50,000 need a second approver', condition: 'The invoice total is over 50,000', action: 'A second approver approves it' });
    return m;
  },
};
// Both screens apply a later reading with what is ticked by default (the Sources stage before a person changes a tick,
// and Discovery's update always).
const apply = (before: ProcessModel, read: ProcessModel) => {
  const set = proposeChanges(before, read);
  return applyChanges(before, read, new Set(set.changes.filter(c => c.defaultSelected).map(c => c.id)));
};

for (const [reading, read] of Object.entries(READINGS)) {
  for (const f of LATER_FIELDS) {
    test(`${reading}: ${f.name} survives it`, f.decision ? { todo: f.decision } : {}, () => {
      const before = withLaterEdits(gold(), f.edits);
      assert.notDeepEqual(f.kept(before), f.kept(gold()), 'the edit changed something');
      const after = apply(before, read());
      const v = validateModel(after);
      assert.equal(v.valid, true, JSON.stringify(v.issues.slice(0, 3)));
      assert.deepEqual(f.kept(after), f.kept(before));
    });
  }

  test(`${reading}: everything a person did, at once, survives it`, () => {
    // An approach decided and "documented as it is" exclude each other: the last one given stands, as on screen.
    // What waits for a decision is left out here; it is marked to do above.
    const fields = LATER_FIELDS.filter(f => !f.decision);
    const before = withLaterEdits(gold(), fields.flatMap(f => f.edits));
    const after = apply(before, read());
    assert.equal(validateModel(after).valid, true);
    for (const f of fields) assert.deepEqual(f.kept(after), f.kept(before), f.name);
  });
}
