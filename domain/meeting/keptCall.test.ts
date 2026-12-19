// The call screens when the workspace keeps notes away from the AI (domain/ai/keepFromAi.ts; night of 11 to 12
// December 2026, block 1): no reading, no microphone, the list's order, and words that say why. The rules here; the
// whole call is the browser test tests/e2e/call-kept.spec.ts, which counts the calls to the AI (none).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CALL_WORDS as W } from './words.ts';
import { endReadOf, reviewOpening } from './readFailures.ts';
import { askedNotListed } from './review.ts';

test('the review when the notes were kept from the AI: its own lines, never a failure\'s', () => {
  assert.deepEqual(reviewOpening(true, 'notRead', false, false, true), { line: W.reviewKeptNothing, partly: null });
  assert.deepEqual(reviewOpening(false, 'notRead', false, false, true), { line: W.reviewLine, partly: W.reviewKept });
  // Without it, as before: a failure's words. Fails if `kept` were ignored.
  assert.notEqual(reviewOpening(true, 'notRead').line, W.reviewKeptNothing);
  assert.equal(endReadOf(null, true), 'notRead', 'the call page passes true when the workspace keeps notes away');
});

test('the questions asked in the call that no other list of the review names, in the order asked', () => {
  const review = { keepOpen: [{ key: 'raised-1' }], own: [{ key: 'own:o-1' }], leftWith: [{ key: 'q-2' }] } as never;
  const asked = [{ key: 'q-1', question: 'Made-up question one?' }, { key: 'q-2', question: 'Made-up question two?' }, { key: 'raised-1', question: 'Raised?' }, { key: 'own:o-1', question: 'Own?' }, { key: 'q-3', question: 'Made-up question three?' }];
  assert.deepEqual(askedNotListed(review, asked).map(a => a.key), ['q-1', 'q-3']);
});

test('what the words promise is what the call page does: no reading and no microphone with the setting on', () => {
  // "nothing you type during the call is sent to it": checked against every place the call screens reach the AI.
  assert.match(W.keptBriefing, /nothing you type during the call is sent to it/);
  // The other lines promise nothing beyond what is not read and what Save keeps.
  for (const w of [W.keptPanel, W.reviewKept, W.reviewKeptNothing, W.askedHelp]) assert.ok(!/\b(never|always|nothing is sent)\b/i.test(w), w);
});

/**
 * Every place the call's screens reach the AI (rule 11 of the night's plan). The only call to the store's AI in the
 * call's files is `run` in callNotes.ts, used by `runReading`, `runEnd` and `runRest`; the microphone is `voiceProps`.
 * The call page uses each once, and each is behind the setting. A new place fails this test until it is listed here
 * and guarded.
 */
test('every caller: each place the call screens reach the AI is listed and is behind the setting', () => {
  const dir = new URL('../../journey/process/', import.meta.url);
  const callFiles = readdirSync(dir).filter(f => /^Call.*\.tsx$|^AskOnlyPanel\.tsx$|^callNotes\.ts$/.test(f));
  const text = (f: string) => readFileSync(new URL(f, dir), 'utf8');
  // The store's AI is reached in one place only.
  const direct = callFiles.flatMap(f => [...text(f).matchAll(/\b(?:store|s)\.(runAiTask|transcribe)\(/g)].map(m => `${f}:${m[1]}`));
  assert.deepEqual(direct, ['callNotes.ts:runAiTask']);
  // Who uses the readings and the microphone, across the journey.
  const page = text('CallPage.tsx');
  const uses = [...page.matchAll(/\b(runReading|runEnd|runRest|runTranscript|voiceProps)\(/g)].map(m => m[1]);
  assert.deepEqual(uses, ['runReading', 'runEnd', 'runRest', 'runTranscript', 'voiceProps']);
  const others = readdirSync(dir).filter(f => f !== 'CallPage.tsx' && f !== 'callNotes.ts' && /\.(tsx?|ts)$/.test(f) && /\b(runReading|runEnd|runRest|runTranscript)\(/.test(text(f)));
  assert.deepEqual(others, [], 'nothing else runs the call\'s readings');
  // Each is behind the setting: the guard just before it in the same function.
  const before = (name: string, n: number) => { const i = page.indexOf(`${name}(`); return page.slice(Math.max(0, i - n), i); };
  assert.match(before('runReading', 1200), /readings !== 'ok' \|\| kept === null\) return;/);
  assert.match(before('runEnd', 400), /if \(!s\.askOnly && readings === 'ok' && kept === false\) \{/);
  // The meeting's transcript (block 1 of 12 to 13 December 2026): read only while readings may run and the setting is off.
  assert.match(before('runTranscript', 600), /if \(!s\?\.transcript \|\| !canRead\) return;/);
  assert.match(page, /const canRead = readings === 'ok' && kept === false;/);
  assert.match(before('runRest', 400), /readings !== 'ok' \|\| kept !== false\) return;/);
  assert.match(before('voiceProps', 80), /readings === 'kept' \? \{\} : $/);
  // And the setting is read as the readings read it: a failed read counts as on.
  assert.match(page, /store\.getKeepFromAi\(data\.workspace\.id\)\.then\(k => \{ if \(live\) setKept\(k\.on\); \}, \(\) => \{ if \(live\) setKept\(true\); \}\)/);
});
