// Excel sweep: a very wide sheet. A row of 300 columns is one passage, its values in column order with blanks in their
// places, labelled from its first to its last value's column; a passage past 6,000 characters is cut at a sentence or
// a line and keeps its label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { MAX_SEGMENT_CHARS } from '../segment.ts';
import { readBook } from './read.ts';

test('a row of 300 columns is one passage, from A to KN', async () => {
  const { passages } = await readBook(workbook([{ name: 'Wide', rows: [
    Array.from({ length: 300 }, (_, i) => `H${i + 1}`),
    Array.from({ length: 300 }, (_, i) => (i % 7 ? i : null)),
  ] }]));
  assert.equal(passages.length, 2);
  assert.equal(passages[0]![0], 'Wide!A1:KN1');
  assert.equal(passages[0]![1].split(' | ').length, 300);
  // The second row starts at B (A is blank) and keeps every blank after it in its place.
  assert.equal(passages[1]![0], 'Wide!B2:KN2');
  // (A blank between two values shows as "| |": runs of spaces are read as one.)
  assert.ok(passages[1]![1].startsWith('1 | 2 | 3 | 4 | 5 | 6 | | 8 | '), passages[1]![1].slice(0, 40));
  assert.equal(passages[1]![1].split('|').length, 299);
});

test('a row longer than one passage is cut into passages that keep its label', async () => {
  const { passages } = await readBook(workbook([{ name: 'Wide', rows: [Array.from({ length: 400 }, (_, i) => `Made-up value number ${i + 1} of a very wide row.`)] }]));
  assert.ok(passages.length > 1);
  assert.ok(passages.every(([label, text]) => label === 'Wide!A1:OJ1' && text.length <= MAX_SEGMENT_CHARS));
});
