// The document tree's builder (overnight plan, round 2, item 9): sections with ids from their numbers, blocks in
// order, empty text and lists left out, and every open item listed once at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cell, DocBuilder, docShort, missing, NOT_PROVIDED } from './tree.ts';

test('sections take an id from their number; blocks go in order; empty words and lists are left out', () => {
  const b = new DocBuilder();
  assert.throws(() => b.paragraph('Before any section'), /Start a section first/);
  b.section('1', 'Introduction', 1).paragraph('First.').paragraph('   ').list([]).list(['a', 'b']);
  b.section('2.4', 'Detailed steps').table('Steps', ['#', 'Step'], [['1', missing()], ['2', 'Post']], 'None').keyValue('In short', [['Open', '3']]);
  assert.deepEqual(b.sections.map(s => [s.id, s.number, s.level]), [['s-1', '1', 1], ['s-2-4', '2.4', 2]]);
  assert.deepEqual(b.sections[0]!.blocks.map(x => x.kind), ['paragraph', 'list']);
  const t = b.sections[1]!.blocks[0]!;
  if (t.kind !== 'table') throw new Error('the first block of 2.4 is its table');
  assert.deepEqual(t.rows[0]![1], { text: NOT_PROVIDED, missing: true });
  assert.deepEqual(t.rows[1]![1], { text: 'Post' });
  assert.deepEqual(cell({ text: 'x', status: 'stated' }), { text: 'x', status: 'stated' });
});

test('an open item is shown where it is and listed once at the end, the same words or the same matter once', () => {
  const b = new DocBuilder();
  b.section('1', 'Introduction', 1).open('Who owns this process?', { kind: 'meta', field: 'owner' });
  b.section('2', 'Process', 1).open('Who owns this process?', { kind: 'meta', field: 'owner' }).note('What is the volume?');
  b.note('What is the volume?');
  assert.deepEqual(b.openItems.map(x => [x.text, x.section]), [['Who owns this process?', '1'], ['What is the volume?', '2']]);
  assert.equal(b.sections[1]!.blocks.filter(x => x.kind === 'openItem').length, 1, 'shown in place each time it is opened');
  assert.equal(b.sections[1]!.blocks.length, 1, 'a note is not shown in place');
});

test('documents\' short names', () => {
  assert.deepEqual((['pdd', 'brd', 'frd', 'sdd', 'agent', 'tests', 'evidence'] as const).map(docShort), ['PDD', 'BRD', 'FRD', 'SDD', 'Agent definition', 'Test pack', 'Evidence pack']);
});
