// Notes with one person speaking per line (walk of the twenty-fourth release, 19 December 2026, finding 5): each such
// line is a passage of its own, so a quote's place is its own line, not the paragraph's first. The walk's two made-up
// sources are kept in eval/walk-24/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseFile } from './parsers/index.ts';
import { parsePlainText, speakerTurns } from './parsers/text.ts';
import { locatorLabel } from './segment.ts';

// Named in full, so the list of files in use (scripts/in-use.mjs) sees them.
const FILES: Record<string, URL> = {
  'made-up-refunds-call.txt': new URL('../../eval/walk-24/made-up-refunds-call.txt', import.meta.url),
  'made-up-refunds-sop.md': new URL('../../eval/walk-24/made-up-refunds-sop.md', import.meta.url),
};
const file = (name: string) => new Uint8Array(fs.readFileSync(FILES[name]!));
const read = async (name: string) => {
  const r = await parseFile({ name, bytes: file(name), sourceId: 'call' });
  assert.equal(r.status, 'ok');
  return r.segments!;
};

test('the walk\'s call notes: each speaker\'s line is a passage of its own, at its own line, word for word', async () => {
  const segments = await read('made-up-refunds-call.txt');
  assert.deepEqual(segments.map(s => locatorLabel(s.locator)), ['lines 1-3', 'line 5', 'line 6', 'line 7', 'line 8', 'line 9', 'line 10', 'line 11']);
  const threshold = segments.find(s => s.text.includes('300 EUR'))!;
  assert.equal(threshold.text, 'Tomas: Approval is needed above 300 EUR now, not 500. Finance lowered it in the autumn.');
  assert.equal(locatorLabel(threshold.locator), 'line 6');
  // Every word of the file is still in a passage.
  const words = (t: string) => t.split(/\s+/).filter(Boolean);
  const all = new TextDecoder().decode(file('made-up-refunds-call.txt'));
  assert.deepEqual(segments.flatMap(s => words(s.text)), words(all));
});

test('the walk\'s SOP reads as before: headings, numbered steps and paragraphs', async () => {
  const segments = await read('made-up-refunds-sop.md');
  assert.equal(segments.filter(s => s.kind === 'list_item').length, 7);
  assert.equal(locatorLabel(segments.find(s => s.text.includes('500 EUR'))!.locator), 'section 4, line 16');
});

test('only when two or more lines begin with a name: a lone "Note:" stays in its paragraph', () => {
  const prose = 'The refund is checked against the order.\nNote: a partial refund needs the reason.\nThen it is paid.';
  const segs = parsePlainText(prose, 's', false);
  assert.equal(segs.length, 1);
  assert.equal(locatorLabel(segs[0]!.locator), 'lines 1-3');
});

test('a line that does not begin with a name stays with the speaker before it', () => {
  const turns = speakerTurns({ text: ['Tomas: The API exists.', 'It is not switched on.', 'Lena: We type it in.'], start: 4, end: 6 });
  assert.deepEqual(turns, [
    { text: ['Tomas: The API exists.', 'It is not switched on.'], start: 4, end: 5 },
    { text: ['Lena: We type it in.'], start: 6, end: 6 },
  ]);
  // Lines before the first name are a passage of their own.
  assert.deepEqual(speakerTurns({ text: ['Notes from the call', 'Tomas: Yes.', 'Lena: No.'], start: 1, end: 3 }).map(t => [t.start, t.end]), [[1, 1], [2, 2], [3, 3]]);
});

test('Markdown is not split: its lines are joined as before', () => {
  const md = 'Tomas: Approval above 300 EUR.\nLena: About 400 a month.';
  assert.equal(parsePlainText(md, 's', true).length, 1);
  assert.equal(parsePlainText(md, 's', false).length, 2);
});
