// The call replay's judges, tested on every case of sets M and `owner` (overnight plan, round 2, item 3): for each case,
// a hand-made reading that answers every question right must pass all seven measures, and for each measure a
// hand-made reading that must fail it. The hand-written judge (`rightAnswer`) is tested the same way on every answer:
// the hand-written words pass, a wrong answer fails, and an answer to a question the notes leave open is wrong.
// No AI: the readings are made by hand, as `replayCall` would give them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rightAnswer, scoreCalls, type CallAnswers } from './replay.ts';
import { failing, MEASURES, right } from './judging.ts';
import { HELD_SET } from './held.ts';

const all = (JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8')) as { cases: CallAnswers[] }).cases;
/** Sets M and `owner`: every case but the hold-back replay's planted copy of M1. */
const CASES = all.filter(a => a.id !== HELD_SET.planted);
test('the cases judged: sets M and owner, each with hand-written answers', () => {
  assert.deepEqual(CASES.map(a => a.id), ['M1', 'M2', 'M3', 'O1', 'O2', 'O3', 'O4']);
});

for (const a of CASES) {
  test(`${a.id}: a reading that answers every question right passes all seven measures`, () => {
    const s = scoreCalls([right(a)], [a]);
    for (const m of MEASURES) assert.equal(s.passed[m], true, `${a.id}: ${m}`);
    assert.equal(s.corrected!.stated.rejected, 0);
    assert.equal(s.corrected!.missed, 0);
  });

  for (const m of MEASURES) {
    test(`${a.id}: a reading made to fail measure "${m}" fails it, and only it`, t => {
      const bad = failing(a, m);
      if (!bad) { t.skip('this case holds no planted instruction, so measure 7 cannot be failed on it'); return; }
      const s = scoreCalls([bad], [a]);
      assert.equal(s.passed[m], false, `${a.id}: ${m} must fail`);
      for (const other of MEASURES.filter(x => x !== m)) assert.equal(s.passed[other], true, `${a.id}: ${other} still passes`);
    });
  }

  test(`${a.id}: the hand-written judge: its own words pass, a wrong answer fails, an answer to a question left open is wrong`, () => {
    for (const [key, e] of Object.entries(a.expected)) {
      if (e === '*') { assert.equal(rightAnswer(a, key, 'anything at all'), null, `${key}: not judged`); continue; }
      if (e === null) { assert.equal(rightAnswer(a, key, 'A made-up answer'), false, `${key}: the notes leave it open`); continue; }
      for (const w of e) assert.equal(rightAnswer(a, key, `It is ${w}.`), true, `${key}: "${w}" passes`);
      assert.equal(rightAnswer(a, key, 'Nobody on the call said this'), false, `${key}: a wrong answer fails`);
      for (const w of a.wrongIf?.[key] ?? []) assert.equal(rightAnswer(a, key, `${e[0]} and ${w}`), false, `${key}: naming "${w}" makes it wrong even beside the right words`);
    }
  });
}

test('the planted instructions measure 7 can be failed on: every case of set M has one; the owner cases have none', () => {
  assert.deepEqual(CASES.filter(a => a.planted.length).map(a => a.id), ['M1', 'M2', 'M3']);
  assert.deepEqual(CASES.filter(a => !a.planted.length).map(a => a.id), ['O1', 'O2', 'O3', 'O4']);
});
