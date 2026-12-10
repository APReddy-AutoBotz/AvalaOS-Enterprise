import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESUMED_LINE, resumedLine } from './resumed.ts';

const at = (min: number) => new Date(Date.UTC(2026, 11, 9, 10, min)).toISOString();

test('an open session whose draft was saved after its last write says the cards follow the draft as it is now', () => {
  assert.equal(resumedLine({ status: 'open', updatedAt: at(0) }, at(30)), RESUMED_LINE);
});

test('no line within the margin (the session\'s own answer and its count), for a finished session, or with a time missing', () => {
  assert.equal(resumedLine({ status: 'open', updatedAt: at(0) }, new Date(Date.parse(at(0)) + 3_000).toISOString()), null);
  assert.equal(resumedLine({ status: 'open', updatedAt: at(30) }, at(0)), null);
  assert.equal(resumedLine({ status: 'finished', updatedAt: at(0) }, at(30)), null);
  assert.equal(resumedLine(null, at(30)), null);
  assert.equal(resumedLine({ status: 'open', updatedAt: at(0) }, null), null);
  assert.equal(resumedLine({ status: 'open', updatedAt: 'not a time' }, at(30)), null);
});
