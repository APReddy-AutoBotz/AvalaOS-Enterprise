// The Markdown download (overnight plan, round 2, item 9): headings with their numbers, the control lines, tables with
// their caption, what is not provided marked, a typical item said so, and a "|" in a cell kept inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DocBuilder, missing, type DocTree } from './tree.ts';
import { toMarkdown } from './markdown.ts';

test('a document as Markdown', () => {
  const b = new DocBuilder();
  b.section('1', 'Introduction', 1).paragraph('Made-up words.').callout('Careful.', 'warning').open('Who owns it?');
  b.section('1.1', 'Steps').table('Steps', ['#', 'Step | role'], [['1', 'Check | match'], ['2', missing()], ['3', { text: 'Approve', status: 'typical' }]], 'None.')
    .table('Empty table', ['A'], [], 'Nothing yet.').keyValue('In short', [['Open', '2']]).list(['one', 'two']);
  const doc: DocTree = { type: 'pdd', title: 'Process Definition Document', subtitle: 'Made-up process', control: [{ key: 'Status', value: 'Working draft' }], sections: b.sections, openItems: b.openItems };
  const md = toMarkdown(doc);
  const lines = md.split('\n');
  assert.equal(lines[0], '# Process Definition Document');
  assert.ok(lines.includes('**Made-up process**'));
  assert.ok(lines.includes('- Status: Working draft'));
  assert.ok(lines.includes('## 1 Introduction'));
  assert.ok(lines.includes('### 1.1 Steps'));
  assert.ok(lines.includes('> **Caution.** Careful.'));
  assert.ok(lines.includes('> **Open:** Who owns it?'));
  assert.ok(lines.includes('*Steps*'));
  assert.ok(lines.includes('| # | Step \\| role |'));
  assert.ok(lines.includes('| 1 | Check \\| match |'), 'a "|" stays inside its cell');
  assert.ok(lines.includes('| 2 | *Not provided* |'));
  // In the screen's words since 16 December 2026 (domain/docs/words.ts): Word, Markdown and the screen agree.
  assert.ok(lines.includes('| 3 | Approve *(Typical, not confirmed)* |'));
  assert.ok(lines.includes('*Empty table:* Nothing yet.'));
  assert.ok(lines.includes('| In short | |'));
  assert.ok(lines.includes('- one'));
});
