import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepSettingFrom, keptFromAi, KEPT_FROM_AI, KEPT_FROM_AI_WORDS, personsWords } from './keepFromAi.ts';
import { aiFailureKind, canTryAgain, voiceFailedLine } from './unavailable.ts';
import { notesSegments } from '../questions/notes.ts';
import { sourceSegments } from '../assistant/suggest.ts';
import { emptyModel } from '../processModel/empty.ts';

test('off by default: no row, no column, or anything but true reads as off, and then nothing is refused', () => {
  for (const rows of [[], null, undefined, {}, [{}], [{ keep_from_ai: false }], [{ keep_from_ai: 'true' }], [{ keep_from_ai: true }, { keep_from_ai: true }], { message: 'column workspace_settings.keep_from_ai does not exist' }]) {
    assert.equal(keepSettingFrom(rows), false, JSON.stringify(rows));
  }
  assert.equal(keepSettingFrom([{ keep_from_ai: true }]), true);
  assert.equal(keptFromAi(false, { action: 'transcribe' }), null);
  assert.equal(keptFromAi(false, { action: 'run', segments: [{ sourceId: 'answers' }] }), null);
  assert.equal(keptFromAi(false, { action: 'read', sourceKeys: ['own-1'] }), null);
});

test('a person\'s own words: notes and answers, a call\'s notes, own-N and ans-N; an uploaded source is not', () => {
  for (const k of ['answers', 'call-notes', 'own-1', 'ans-12']) assert.ok(personsWords(k), k);
  for (const k of ['S1', 'sop', 'call-1', 'own', 'ans-x', 'owner-1', '', null, undefined]) assert.ok(!personsWords(k as string), String(k));
});

test('on: a task with a person\'s words is refused, a look in the uploaded sources is not; every recording; a reading of own words', () => {
  const m = emptyModel('A process');
  const notes = notesSegments(m, [], 'We check the invoices on Monday.').segments;
  assert.deepEqual(keptFromAi(true, { action: 'run', segments: notes }), { code: KEPT_FROM_AI, message: KEPT_FROM_AI_WORDS });
  const look = sourceSegments(m, [], [{ sourceKey: 'S1', sourceTitle: 'SOP', locator: {} as never, text: 'Invoices are checked on Monday.' }]).segments;
  assert.equal(keptFromAi(true, { action: 'run', segments: [...look, { sourceId: 'S1' }] }), null, 'the look in uploaded sources');
  // Discovery's noticing reads the person's own words kept as sources.
  assert.ok(keptFromAi(true, { action: 'run', segments: [{ sourceId: 'q' }, { sourceId: 'own-1' }] }), 'a person\'s words kept as a source');
  assert.ok(keptFromAi(true, { action: 'transcribe' }));
  assert.ok(keptFromAi(true, { action: 'read', sourceKeys: ['S1', 'own-2'] }));
  assert.equal(keptFromAi(true, { action: 'read', sourceKeys: ['S1', 'S2'] }), null);
});

test('the screens: a refusal under the setting is not tried again, and its words say typing works', () => {
  assert.equal(aiFailureKind(KEPT_FROM_AI, KEPT_FROM_AI_WORDS), 'kept');
  assert.equal(aiFailureKind(undefined, `Reading "own-1": ${KEPT_FROM_AI_WORDS}`), 'kept', 'a reading\'s sentence by its words');
  assert.equal(canTryAgain('kept'), false);
  assert.equal(voiceFailedLine(KEPT_FROM_AI, KEPT_FROM_AI_WORDS), KEPT_FROM_AI_WORDS);
  assert.match(KEPT_FROM_AI_WORDS, /typing/i);
});
