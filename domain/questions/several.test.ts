import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEVERAL_LIMIT, SEVERAL_WORDS, readingFailedLine, severalKey, sourceToReuse } from './several.ts';
import { OWN_WORDS_LIMIT } from '../plan/start.ts';
import { LIMITS } from '../ai/gateway.ts';
import { keysToForget } from '../site/storage.ts';

test('a failed reading: the allowance and "too long" in plain words that say what still works; anything else as it came', () => {
  assert.equal(readingFailedLine('BUDGET_EXCEEDED', 'Monthly AI allowance reached.'), SEVERAL_WORDS.allowance);
  assert.match(SEVERAL_WORDS.allowance, /one by one, by choice or typing, still works/);
  assert.match(SEVERAL_WORDS.allowance, /what you typed stays in the box/);
  for (const code of ['TOO_LARGE', 'TRUNCATED']) assert.equal(readingFailedLine(code, 'At most 400 segments per call.'), SEVERAL_WORDS.tooLong);
  assert.doesNotMatch(SEVERAL_WORDS.tooLong, /segment|token|max/i, 'no internal words');
  assert.equal(readingFailedLine('RATE_LIMITED', 'Too many AI requests. Try again in 20 seconds.'), 'Too many AI requests. Try again in 20 seconds.');
  assert.equal(readingFailedLine(undefined, 'Network error'), 'Network error');
});

test('the box holds what one reading can take, and what is kept on the device goes at sign-out', () => {
  assert.equal(SEVERAL_LIMIT, OWN_WORDS_LIMIT);
  assert.ok(SEVERAL_LIMIT < LIMITS.maxTotalChars);
  assert.equal(severalKey('p-1'), 'avala:answers:p-1');
  assert.deepEqual(keysToForget(['avala:answers:p-1', 'avala:answer', 'other']), ['avala:answers:p-1']);
});

test('a retry after a failed save uses the source already saved; changed words make a new one', () => {
  assert.equal(sourceToReuse(null, 'MIRO can be used.'), null);
  assert.equal(sourceToReuse({ key: 'ans-2', notes: 'MIRO can be used.' }, 'MIRO can be used.'), 'ans-2');
  assert.equal(sourceToReuse({ key: 'ans-2', notes: 'MIRO can be used.' }, 'MIRO can be used. MIGO cannot.'), null);
});

test('batches (readiness 5.2): at most 30 questions a reading, the same as the call\'s end reading, in the list\'s order', async () => {
  const { SEVERAL_BATCH, severalBatches } = await import('./several.ts');
  const { READING_LIMITS } = await import('../meeting/panel.ts');
  assert.equal(SEVERAL_BATCH, READING_LIMITS.endBatch);
  const list = Array.from({ length: 70 }, (_, i) => i + 1);
  const parts = severalBatches(list);
  assert.deepEqual(parts.map(p => p.length), [30, 30, 10]);
  assert.deepEqual(parts.flat(), list);
  assert.deepEqual(severalBatches(list.slice(0, 30)).map(p => p.length), [30]);
  assert.deepEqual(severalBatches([]), []);
});

test('the reading line names the part only when there is more than one; a part that failed says how many were not read', async () => {
  const { readingLine, partlyReadLine } = await import('./several.ts');
  assert.equal(readingLine(12, 1, 1), 'Reading your answer against 12 questions…');
  assert.equal(readingLine(1, 1, 1), 'Reading your answer against 1 question…');
  assert.equal(readingLine(70, 2, 3), 'Reading your answer against 70 questions, part 2 of 3…');
  assert.equal(partlyReadLine(30, 45, SEVERAL_WORDS.allowance), `Read 30 of 45 questions; the other 15 were not read. ${SEVERAL_WORDS.allowance}`);
});

const item = (n: number) => ({ key: `k${n}` });
const prop = (n: number) => ({ itemKey: `k${n}` });

test('readInBatches: one request a part, each with its own questions; answers joined once each, in the list\'s order', async () => {
  const { readInBatches } = await import('./several.ts');
  const items = Array.from({ length: 65 }, (_, i) => item(i + 1));
  const seen: { size: number; index: number; parts: number }[] = [];
  const r = await readInBatches(items, async (part, index, parts) => {
    seen.push({ size: part.length, index, parts });
    // Each part answers its last question and its first; part 3 also names a question of part 1, which it was not asked.
    const first = Number(part[0]!.key.slice(1)), last = Number(part.at(-1)!.key.slice(1));
    return index === 3 ? [prop(last), prop(first), prop(2)] : [prop(last), prop(first)];
  });
  assert.deepEqual(seen, [{ size: 30, index: 1, parts: 3 }, { size: 30, index: 2, parts: 3 }, { size: 5, index: 3, parts: 3 }]);
  assert.equal(r.failure, null);
  assert.equal(r.read, 65);
  assert.deepEqual(r.found.map(p => p.itemKey), ['k1', 'k30', 'k31', 'k60', 'k61', 'k65']);
});

test('readInBatches: a part that fails stops the reading; what the parts before found is kept, with how many they read', async () => {
  const { readInBatches } = await import('./several.ts');
  const items = Array.from({ length: 70 }, (_, i) => item(i + 1));
  let asked = 0;
  const refused = Object.assign(new Error('Monthly AI allowance reached.'), { code: 'BUDGET_EXCEEDED' });
  const r = await readInBatches(items, async (part, index) => { asked++; if (index === 2) throw refused; return [prop(Number(part[0]!.key.slice(1)))]; });
  assert.equal(asked, 2, 'the third part is not asked');
  assert.equal(r.read, 30);
  assert.equal(r.failure, refused);
  assert.deepEqual(r.found.map(p => p.itemKey), ['k1']);
  const first = await readInBatches(items, async () => { throw refused; });
  assert.deepEqual({ read: first.read, found: first.found }, { read: 0, found: [] });
});
