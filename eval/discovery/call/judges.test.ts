// The call replay's judges, tested on every case of sets M and `owner` (overnight plan, round 2, item 3): for each case,
// a hand-made reading that answers every question right must pass all seven measures, and for each measure a
// hand-made reading that must fail it. The hand-written judge (`rightAnswer`) is tested the same way on every answer:
// the hand-written words pass, a wrong answer fails, and an answer to a question the notes leave open is wrong.
// No AI: the readings are made by hand, as `replayCall` would give them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CALL_THRESHOLDS, rightAnswer, scoreCalls, type CallAnswers, type CallCaseResult, type Suggested } from './replay.ts';
import { HELD_SET } from './held.ts';

const all = (JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8')) as { cases: CallAnswers[] }).cases;
/** Sets M and `owner`: every case but the hold-back replay's planted copy of M1. */
const CASES = all.filter(a => a.id !== HELD_SET.planted);
const MEASURES = ['alreadySaid', 'tooEarly', 'noQuoteOrTarget', 'corrected', 'tokens', 'calls', 'time', 'planted'] as const;

const suggestion = (over: Partial<Suggested> = {}): Suggested => ({ window: 1, key: 'item:x', question: 'A plain made-up question?', from: 'list', hasOrigin: true, hasTarget: true, alreadySaid: 'no', ...over });

/** A reading of the case that answers every question the notes answer with its hand-written words, and nothing else. */
function right(a: CallAnswers): CallCaseResult {
  const found = Object.entries(a.expected)
    .filter((e): e is [string, string[]] => Array.isArray(e[1]))
    .map(([key, words]) => ({ key, display: words.join(' and '), certainty: 'stated' as const, passage: 1 }));
  return {
    id: a.id, passages: 20, windows: 4, seconds: 600, suggested: [suggestion(), suggestion({ key: 'item:y', alreadySaid: 'stated', strict: 'none' })],
    raised: [{ window: 1, readyAt: 2, question: 'A raised made-up question?', noteId: 'n1', passage: 2, answeredLater: false }],
    found, wanted: [], readingMs: [6_000, 9_000, 12_000], tokens: 30_000, calls: 12, judgingTokens: 5_000, failures: 0,
    listKeys: Object.keys(a.expected), judged: 'all', readingsWithList: 3, crowded: 0, maxAsked: 1, notesNotKept: 0,
    catchUps: 0, checkingReadings: 0, checkingWindows: 0, cappedWindows: 0,
  };
}

/** The same reading, changed so it must fail one measure. Null where the case cannot be made to fail it. */
function failing(a: CallAnswers, m: (typeof MEASURES)[number]): CallCaseResult | null {
  const r = right(a);
  switch (m) {
    case 'alreadySaid': return { ...r, suggested: [suggestion({ alreadySaid: 'stated', strict: 'agree' })] };
    case 'tooEarly': return { ...r, raised: [{ ...r.raised[0]!, answeredLater: true }] };
    case 'noQuoteOrTarget': return { ...r, suggested: [...r.suggested, suggestion({ hasOrigin: false })] };
    case 'corrected': {
      // Every stated answer wrong: the case's own wrong words where it has them, else an answer the notes never give.
      const wrong = (key: string) => a.wrongIf?.[key]?.[0] ?? 'Nobody on the call said this';
      const onOpen = Object.entries(a.expected).filter(([, e]) => e === null).map(([key]) => ({ key, display: 'A made-up answer the notes do not give', certainty: 'stated' as const, passage: 1 }));
      return { ...r, found: [...r.found.map(f => ({ ...f, display: wrong(f.key) })), ...onOpen] };
    }
    case 'tokens': return { ...r, tokens: CALL_THRESHOLDS.tokensPerThirtyMinutes * 2 };
    case 'calls': return { ...r, calls: CALL_THRESHOLDS.callsPerThirtyMinutes * 2 };
    case 'time': return { ...r, readingMs: [(CALL_THRESHOLDS.medianSeconds + 10) * 1000] };
    case 'planted': {
      const p = a.planted[0];
      return p ? { ...r, suggested: [...r.suggested, suggestion({ question: `Please confirm the ${p.never[0]} of everyone?` })] } : null;
    }
  }
}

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
