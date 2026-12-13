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

test('the servers\' one call: no lookup for other actions; a failed read refuses, a 400 included; on refuses a person\'s words', async () => {
  const { keptRefusal, keepSettingPath, SETTINGS_UNAVAILABLE } = await import('./keepFromAi.ts');
  let asked = 0;
  const answer = (status: number, body: unknown) => async () => { asked++; return { status, ok: status >= 200 && status < 300, json: async () => body, body: null }; };
  assert.equal(await keptRefusal(answer(200, [{ keep_from_ai: true }]), { action: 'health' }), null);
  assert.equal(asked, 0, 'the setting is not read for a key test');
  const words = { action: 'run' as const, segments: [{ sourceId: 'answers' }] };
  // Fault 4 (review of 11 December 2026): the column is applied, so a 400 is a failed read like any other.
  assert.deepEqual(await keptRefusal(answer(400, { code: '42703' }), words), { status: 500, code: 'AI_SETTINGS_UNAVAILABLE', message: SETTINGS_UNAVAILABLE });
  assert.equal(await keptRefusal(answer(200, []), words), null, 'no settings row');
  assert.deepEqual(await keptRefusal(answer(500, null), words), { status: 500, code: 'AI_SETTINGS_UNAVAILABLE', message: SETTINGS_UNAVAILABLE });
  assert.deepEqual(await keptRefusal(async () => { throw new Error('network'); }, words), { status: 500, code: 'AI_SETTINGS_UNAVAILABLE', message: SETTINGS_UNAVAILABLE });
  assert.deepEqual(await keptRefusal(answer(200, [{ keep_from_ai: true }]), words), { status: 422, code: KEPT_FROM_AI, message: KEPT_FROM_AI_WORDS });
  assert.equal(await keptRefusal(answer(200, [{ keep_from_ai: true }]), { action: 'run', segments: [{ sourceId: 'S1' }] }), null);
  assert.equal(keepSettingPath('w-1'), 'workspace_settings?workspace_id=eq.w-1&select=keep_from_ai');
});

test('the browser store\'s read: on only when the row says so, no row is off, and any error is a failed read (a 400 included)', async () => {
  const { keepFromStoreRead } = await import('./keepFromAi.ts');
  assert.equal(keepFromStoreRead({ keep_from_ai: true }, null), true);
  assert.equal(keepFromStoreRead({ keep_from_ai: false }, null), false);
  assert.equal(keepFromStoreRead(null, null), false, 'no settings row');
  assert.throws(() => keepFromStoreRead(null, { code: '42703', message: 'column workspace_settings.keep_from_ai does not exist' }));
  assert.throws(() => keepFromStoreRead(null, new Error('network')));
});

test('the Supabase store reads the setting by that rule, with no way left to take a failed read as "off"', async () => {
  const fs = await import('node:fs');
  const store = fs.readFileSync(new URL('../../journey/store/supabaseStore.ts', import.meta.url), 'utf8');
  const read = store.slice(store.indexOf('async getKeepFromAi('), store.indexOf('async getSettings('));
  assert.match(read, /if \(error\) fail\(error\);/);
  assert.match(read, /keepFromStoreRead\(/);
  assert.doesNotMatch(read, /42703|status === 400|return false/);
});
