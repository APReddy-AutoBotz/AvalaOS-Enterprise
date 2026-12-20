import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdsMark, markedRowIndex, markOf } from './mark.ts';

test('only a requirement\'s or a test case\'s code is taken from the address', () => {
  assert.equal(markOf('?doc=brd&mark=BR-004'), 'BR-004');
  assert.equal(markOf('?doc=tests&mark=FR-006.1&from=example'), 'FR-006.1');
  assert.equal(markOf('?doc=brd'), null);
  assert.equal(markOf('?mark=<img>'), null);
  assert.equal(markOf('?mark=section 7'), null);
});

test('a code is held as a whole word, never as the start of a longer code', () => {
  assert.equal(holdsMark('FR-004, FR-006, FR-008', 'FR-006'), true);
  assert.equal(holdsMark('FR-006.1', 'FR-006'), false);
  assert.equal(holdsMark('FR-006.1', 'FR-006.1'), true);
  assert.equal(holdsMark('BR-0041', 'BR-004'), false);
  assert.equal(holdsMark('Serves BR-001, BR-004.', 'BR-004'), true);
});

test('the row led by the code comes before a row that only mentions it', () => {
  const rows = [['BR-001', 'objective'], ['FR-002', 'Serves BR-004'], ['BR-004', 'Duplicate definition']];
  assert.equal(markedRowIndex(rows, 'BR-004'), 2);
  assert.equal(markedRowIndex([['Requirements', 'FR-004, FR-006, FR-008']], 'FR-006'), 0);
  assert.equal(markedRowIndex([['Main flow', '6 Check for duplicates']], 'FR-006'), -1);
});
