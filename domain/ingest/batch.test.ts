// Many files at once (overnight plan 2 of 13 December 2026, task 4; kept open): which kept source a new file repeats
// or replaces, and the words read meanwhile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH_WORDS, candidates, matchKept, type KeptSource } from './batch.ts';

const kept = (id: string, fileName: string, n: number, extra: Partial<KeptSource> = {}): KeptSource => ({ id, title: fileName.replace(/\.\w+$/, ''), fileName, format: 'txt', segmentCount: n, archived: false, ...extra });
const segs = (...texts: string[]) => texts.map(text => ({ text }));

test('the same file again is found by its passages, whatever its name; a newer copy by its name', () => {
  const a = kept('a', 'Made-up SOP.txt', 2);
  const b = kept('b', 'Made-up tracker.txt', 3);
  const all = [{ source: a, segments: segs('One.', 'Two.') }, { source: b, segments: segs('X.', 'Y.', 'Z.') }];
  // The same words under another name, and with other spacing: the same file.
  assert.deepEqual(matchKept({ fileName: 'copy of sop.txt', format: 'txt', segments: segs('One.', '  Two. ') }, all), { kind: 'same', source: a });
  // The same name, other words: a newer copy.
  assert.deepEqual(matchKept({ fileName: 'made-up sop.TXT', format: 'txt', segments: segs('One.', 'Two, changed.') }, all), { kind: 'newer', source: a });
  // Neither: a new source.
  assert.equal(matchKept({ fileName: 'other.txt', format: 'txt', segments: segs('Other.') }, all), null);
  // The same words read from another kind of file are not the same file; an archived source is never matched.
  assert.equal(matchKept({ fileName: 'x.md', format: 'md', segments: segs('One.', 'Two.') }, all), null);
  assert.equal(matchKept({ fileName: 'Made-up SOP.txt', format: 'txt', segments: segs('One.', 'Two.') }, [{ source: { ...a, archived: true }, segments: segs('One.', 'Two.') }]), null);
});

test('only kept sources of the same name or the same number of passages are fetched to compare', () => {
  const list = [kept('a', 'sop.txt', 2), kept('b', 'other.txt', 5), kept('c', 'third.txt', 3), kept('d', 'sop.txt', 9, { archived: true })];
  assert.deepEqual(candidates({ fileName: 'SOP.txt', segments: [1, 2, 3] }, list).map(s => s.id), ['a', 'c']);
});

test('the words while files are read, and after', () => {
  assert.equal(BATCH_WORDS.progress(7, 30, 'made-up-07.txt'), 'Reading 7 of 30: made-up-07.txt. 23 waiting. You can go on working; files dropped now join the end.');
  assert.equal(BATCH_WORDS.progress(30, 30, 'made-up-30.txt'), 'Reading 30 of 30: made-up-30.txt. You can go on working; files dropped now join the end.');
  assert.equal(BATCH_WORDS.done(29, 30), '29 of 30 files added.');
});
