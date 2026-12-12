import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSoFar, readSoFarLine, readSoFarOf } from './readSoFar.ts';

const titles: Record<string, string> = { a: 'Discovery call', b: 'SOP', c: 'As-is flow' };
const titleOf = (id: string) => titles[id] ?? null;

test('what a failed reading had read, from the parts it stored: a source is read through only with both its passes', () => {
  const r = readSoFar(['pass:facts:a', 'pass:steps:a', 'pass:facts:b', 'failed:pass'], ['a', 'b', 'c']);
  assert.deepEqual(r, { sources: [{ id: 'a', read: true }, { id: 'b', read: false }, { id: 'c', read: false }], stepsCombined: false, factsCombined: false, checked: false });
  const all = readSoFar(['pass:facts:a', 'pass:steps:a', 'merge:flow', 'facts:rules', 'merge:facts', 'review:flow'], ['a']);
  assert.deepEqual(all, { sources: [{ id: 'a', read: true }], stepsCombined: true, factsCombined: true, checked: true });
});

test('the line names the sources read through and those not, then how far it had combined them', () => {
  assert.equal(readSoFarLine(readSoFar(['pass:facts:a', 'pass:steps:a'], ['a', 'b', 'c']), titleOf),
    'Before it stopped, 1 of 3 sources had been read through: "Discovery call". Not read through: "SOP" and "As-is flow".');
  assert.equal(readSoFarLine(readSoFar(['pass:facts:a', 'pass:steps:a', 'pass:facts:b', 'pass:steps:b'], ['a', 'b']), titleOf),
    'Before it stopped, every source had been read through (2). Nothing had been combined yet.');
  assert.equal(readSoFarLine(readSoFar(['pass:facts:a', 'pass:steps:a', 'merge:flow'], ['a']), titleOf),
    'Before it stopped, every source had been read through (1). The steps had been combined; the facts had not.');
  assert.equal(readSoFarLine(readSoFar(['pass:facts:a', 'pass:steps:a', 'merge:facts'], ['a']), titleOf),
    'Before it stopped, every source had been read through (1). The facts had been combined; the steps had not.');
  assert.equal(readSoFarLine(readSoFar(['pass:facts:a', 'pass:steps:a', 'merge:flow', 'merge:facts'], ['a']), titleOf),
    'Before it stopped, every source had been read through (1). The steps and the facts had been combined; the steps had not been checked.');
  assert.equal(readSoFarLine(readSoFar(['pass:facts:a', 'pass:steps:a', 'merge:flow', 'merge:facts', 'review:flow'], ['a']), titleOf),
    'Before it stopped, every source had been read through (1). The steps had been combined and checked; the process had not been put together.');
  assert.equal(readSoFarLine(readSoFar([], ['a', 'b']), titleOf), 'Before it stopped, no source had been read through.');
});

test('a source the process no longer lists is counted, not named', () => {
  assert.equal(readSoFarLine(readSoFar(['pass:facts:a', 'pass:steps:a', 'pass:facts:x', 'pass:steps:x'], ['a', 'x', 'b']), titleOf),
    'Before it stopped, 2 of 3 sources had been read through: "Discovery call" and 1 source no longer listed. Not read through: "SOP".');
});

test('a stored value is read back only when it has the shape; anything else is no record', () => {
  const r = readSoFar(['pass:facts:a', 'pass:steps:a', 'merge:flow'], ['a', 'b']);
  assert.deepEqual(readSoFarOf(JSON.parse(JSON.stringify(r))), r);
  assert.equal(readSoFarOf(null), null);
  assert.equal(readSoFarOf({ sources: 'a' }), null);
  assert.equal(readSoFarOf({ sources: [{ id: 1, read: true }] }), null);
  assert.deepEqual(readSoFarOf({ sources: [{ id: 'a', read: false, extra: 'x' }] }), { sources: [{ id: 'a', read: false }], stepsCombined: false, factsCombined: false, checked: false });
});

test('it keeps ids and part names only: no passage, quote or answer can reach it', () => {
  const r = readSoFar(['pass:facts:a', 'pass:steps:a'], ['a']);
  assert.deepEqual(Object.keys(r).sort(), ['checked', 'factsCombined', 'sources', 'stepsCombined']);
  assert.deepEqual(Object.keys(r.sources[0]!).sort(), ['id', 'read']);
});

test('the browser tests\' recorded reading says how many of its sources it had read through, first to last', async () => {
  const { standInReadSoFar } = await import('./readSoFar.ts');
  assert.deepEqual(standInReadSoFar({ readFirst: 1, stepsCombined: true }, ['a', 'b']), { sources: [{ id: 'a', read: true }, { id: 'b', read: false }], stepsCombined: true, factsCombined: false, checked: false });
  assert.equal(standInReadSoFar(undefined, ['a']), null);
  assert.equal(standInReadSoFar({ readFirst: 'one' }, ['a']), null);
});
