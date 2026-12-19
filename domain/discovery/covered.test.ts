// Rules in domain/discovery that no test named until night 2, item 7: the session's steps for a waiting answer, a
// skip taken back, a reading's tokens and the sources the session's readings read; the update's words and the words
// kept for later; the quotes of what was marked wanted; and the shape still to ask.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from '../questions/triage.ts';
import { record } from '../questions/answer.ts';
import { deferQuestion } from '../processModel/patch.ts';
import { dropAnswer, emptyState, keepAnswer, skip, sourcesReadBySession, startedReading, unskip, usedCall, usedReading, type SessionState } from './session.ts';
import { laterLine, updateLabel, updateNote, wantedQuotes } from './flow.ts';
import { shapeToAsk } from './summary.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const answer = (key: string) => ({ key, words: `Words for ${key}`, question: 'q', at: '2026-12-10T08:00:00.000Z' });

test('a waiting answer dropped leaves the others; dropping one not there changes nothing', () => {
  const s = [keepAnswer(answer('a')), keepAnswer(answer('b'))].reduce((x, step) => step(x), emptyState());
  const after = dropAnswer('a')(s);
  assert.deepEqual(after.waiting.map(w => w.key), ['b']);
  assert.deepEqual(dropAnswer('zzz')(after).waiting.map(w => w.key), ['b']);
  assert.deepEqual(s.waiting.map(w => w.key), ['a', 'b'], 'the state before is left as it was');
});

test('a skip taken back: the card leaves the skipped list, the others keep their order', () => {
  const s = [skip('a'), skip('b'), skip('c')].reduce((x, step) => step(x), emptyState());
  assert.deepEqual(unskip('b')(s).skipped, ['a', 'c']);
  assert.deepEqual(unskip('x')(s).skipped, ['a', 'b', 'c']);
});

test('a reading counts as one reading and its tokens; a call as one call; nothing negative is added', () => {
  let s: SessionState = emptyState();
  s = usedReading(12_000)(s);
  s = usedCall({ input: 900, output: 100 })(s);
  s = usedReading(-5)(s);
  assert.deepEqual(s.use, { tokens: 13_000, calls: 1, readings: 2 });
});

test('the sources read by the session: every source any of its readings read, once', () => {
  let s: SessionState = emptyState();
  assert.equal(sourcesReadBySession(s).size, 0);
  s = startedReading('run-1', ['own-1', 'src-a'])(s);
  s = startedReading('run-2', ['src-a', 'ans-1'])(s);
  assert.deepEqual([...sourcesReadBySession(s)].sort(), ['ans-1', 'own-1', 'src-a']);
  // A stored state not of the known shape reads as nothing, never throws.
  assert.equal(sourcesReadBySession({ ...emptyState(), sources: 'broken' }).size, 0);
  assert.deepEqual([...sourcesReadBySession({ ...emptyState(), sources: { r: ['x', 3, null] } })], ['x']);
});

test('the update\'s words: the count of answers, and the note only when files are read again', () => {
  assert.equal(updateLabel(3), 'Update the draft from your answers (3)');
  assert.equal(updateNote(4, 0), '');
  assert.equal(updateNote(4, 1), 'This reads 4 sources again, your answers and 1 file, and takes about three minutes.');
  assert.equal(updateNote(4, 2), 'This reads 4 sources again, your answers and 2 files, and takes about three minutes.');
  assert.equal(laterLine('2026-12-10T23:30:00.000Z'), 'Your words, kept on 10 December to read later. Read them when you like, or clear them.');
});

test('the quotes of what was marked wanted: only those with a source; nothing from a state without the list', () => {
  assert.deepEqual(wantedQuotes(emptyState()), []);
  const s = { ...emptyState(), wanted: [
    { excerpt: 'In future we want the laptop ordered automatically.', sourceId: 'own-1', at: 'x' },
    { excerpt: 'Typed with no source yet.', at: 'x' },
    { excerpt: '   ', sourceId: 'own-1', at: 'x' },
  ] };
  assert.deepEqual(wantedQuotes(s), [{ sourceId: 'own-1', excerpt: 'In future we want the laptop ordered automatically.' }]);
});

test('the shape still to ask: a gap answered or left with someone is no longer counted', () => {
  const m = gold();
  const n = shapeToAsk(m, assessProcess(m));
  assert.equal(n, 4, 'the sample: three steps with no application and one with no role');
  const items = triage(m, assessProcess(m)).items;
  const role = items.find(i => i.key === 'gap:step_without_role:step:s-match:roleIds')!;
  const answered = record(role, 'Not applicable to this process.')(m).model;
  assert.equal(shapeToAsk(answered, assessProcess(answered)), 3);
  const sys = items.find(i => i.key === 'gap:step_without_system:step:s-check:systemIds')!;
  const left = deferQuestion(answered, { questionIds: [], owner: 'The AP lead', gap: { target: sys.target, question: sys.question } }).model;
  assert.equal(shapeToAsk(left, assessProcess(left)), 2);
});
