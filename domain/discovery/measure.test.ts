// The Discovery session's measure: numbers only. Fails if any text of the session (a word typed, a question, a card's
// key, a wish, a source, a name, an email address) reaches the file, or if the counts are not what was done.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardEnded, cardShown, corrected, discoveryMeasure, emptyRecord, fingerprint, kindOf, measureFileName, measureJson,
  MEASURE_WORDS, noticed, readRecord, RECORD_CAP, wantedKept, type MeasureRecord,
} from './measure.ts';
import { emptyState, type SessionState } from './session.ts';

const START = '2026-12-11T10:00:00.000Z';
const at = (min: number) => new Date(Date.parse(START) + min * 60_000).toISOString();

// A made-up session full of words: every one must stay out of the file.
const RAISED_Q = 'Who signs off invoices above fifty thousand at Brightmoor (made up)?';
const WORDS = ['Asha Rao approves the invoices', 'asha.rao@made-up.example', 'When the invoice is paid in SAP', 'Brightmoor', 'Invoice SOP (made up)', 'We want the matching to be automatic'];
const state: SessionState = {
  ...emptyState(),
  waiting: [{ key: 'shape:end', question: 'When is a case finished?', words: WORDS[2]!, at: at(5) }],
  later: [{ key: 'item:q-1', question: 'Who approves?', words: WORDS[0]!, at: at(6) }],
  skipped: ['item:q-2'],
  raised: [{ key: `said:${RAISED_Q}`, question: RAISED_Q }],
  wanted: [{ excerpt: WORDS[5], at: at(7) }],
  sources: { 'run-1': ['source-1'] },
  use: { tokens: 51_234, calls: 7, readings: 2 },
};
const keys = ['start:done', 'item:q-1', `said:${RAISED_Q}`, 'shape:end', 'input:volume', 'item:q-2'];

function aRecord(): MeasureRecord {
  let r = emptyRecord('s-1');
  const steps = [
    cardShown(keys[0]!, at(1)), cardEnded(keys[0]!, 'chosen', at(1)),
    cardShown(keys[1]!, at(2)), cardEnded(keys[1]!, 'skipped', at(2)),
    cardShown(keys[2]!, at(3)), corrected, cardEnded(keys[2]!, 'readByAi', at(4)),
    cardShown(keys[3]!, at(5)), cardEnded(keys[3]!, 'typed', at(5)),
    cardShown(keys[4]!, at(6)), cardEnded(keys[4]!, 'leftWithSomeone', at(6)),
    cardShown(keys[5]!, at(7)), cardEnded(keys[5]!, 'notApplicable', at(7)),
    cardShown(keys[1]!, at(8)), cardEnded(keys[1]!, 'readByAi', at(9)),
    noticed(4, 2, 1, at(3)), noticed(1, 0, 0, at(5)), wantedKept,
  ];
  for (const s of steps) r = s(r);
  return r;
}

test('the counts: cards shown and how each last ended, skips, noticing, wishes, corrections, and the session\'s AI use', () => {
  const m = discoveryMeasure({ startedAt: START, status: 'open' }, state, aRecord(), { provider: null, at: at(42) });
  assert.equal(m.session.minutes, 42);
  assert.equal(m.session.finished, false);
  assert.equal(m.session.provider, 'platform');
  assert.equal(m.cards.shown, 7);
  assert.deepEqual(m.cards.list.map(c => [c.card, c.ended, c.timesShown]), [
    ['start #1', 'chosen', 1], ['list #1', 'readByAi', 2], ['raised #1', 'readByAi', 1], ['shape #1', 'typed', 1], ['input #1', 'leftWithSomeone', 1], ['list #2', 'notApplicable', 1],
  ]);
  assert.deepEqual(m.cards.ended, { chosen: 1, typed: 1, readByAi: 2, skipped: 0, leftWithSomeone: 1, notApplicable: 1, open: 0 });
  assert.equal(m.cards.skips, 1, 'a skip is counted even when the card is answered later');
  assert.deepEqual(m.raised, { noticingCalls: 2, offered: 5, kept: 2 });
  assert.deepEqual(m.wanted, { noticed: 1, kept: 1 });
  assert.deepEqual(m.ai, { readings: 2, panelCalls: 7, tokens: 51_234 });
  assert.equal(m.corrected, 1);
  assert.equal(m.cards.list[1]!.shownAtSeconds, 120);
  assert.equal(discoveryMeasure({ startedAt: START, status: 'finished' }, state, aRecord(), { provider: 'anthropic', at: at(1) }).session.finished, true);
  assert.equal(discoveryMeasure({ startedAt: START, status: 'open' }, state, aRecord(), { provider: undefined, at: at(1) }).session.provider, 'not known');
});

test('a card shown and not acted on is open; one drawn again is recorded once', () => {
  let r = emptyRecord('s-1');
  for (const s of [cardShown('item:a', at(1)), cardShown('item:a', at(1)), cardShown('item:b', at(2))]) r = s(r);
  const m = discoveryMeasure({ startedAt: START, status: 'open' }, emptyState(), r, { provider: null, at: at(3) });
  assert.equal(m.cards.shown, 2);
  assert.equal(m.cards.ended.open, 2);
});

test('the file holds no text of the session: no word, question, key, wish, source, name or email address', () => {
  const file = measureJson(discoveryMeasure({ startedAt: START, status: 'open' }, state, aRecord(), { provider: null, at: at(42) }));
  const texts = [...WORDS, RAISED_Q, ...keys, 'When is a case finished?', 'Who approves?', 'run-1', 'source-1', 's-1', ...keys.map(fingerprint)];
  for (const t of texts) assert.ok(!file.includes(t), `the file holds "${t}"`);
  assert.doesNotMatch(file, /@/);
  // Every string in the file is one of the file's own words, a kind label or a fixed value: nothing else.
  const strings = [...file.matchAll(/"((?:[^"\\]|\\.)*)"\s*[,\n}\]]/g)].map(x => x[1]!);
  const allowed = new Set([...Object.values(MEASURE_WORDS), 'platform', 'not known', 'chosen', 'typed', 'readByAi', 'skipped', 'leftWithSomeone', 'notApplicable', 'open']);
  for (const s of strings) assert.ok(allowed.has(s) || /^(list|input|shape|raised|own|conflict|start|gap|other) #\d+$/.test(s), `unexpected text in the file: "${s}"`);
});

test('the record kept in the browser holds no words either, and is read back without trusting it', () => {
  const r = aRecord();
  const stored = JSON.stringify(r);
  for (const t of [RAISED_Q, ...keys, ...WORDS]) assert.ok(!stored.includes(t), `the record holds "${t}"`);
  assert.deepEqual(readRecord(JSON.parse(stored), 's-1'), r);
  assert.deepEqual(readRecord(JSON.parse(stored), 's-2'), emptyRecord('s-2'), 'another session\'s record is not this one\'s');
  const bad = readRecord({ sessionId: 's-1', shown: [{ k: 'Asha Rao', kind: 'list', at: START }, { k: '12345678', kind: 'words!', at: START }, { k: 'abcdef01', kind: 'list', at: 'soon' }], ended: [{ k: 'abcdef01', how: 'guessed', at: START }], corrected: -3 }, 's-1');
  assert.deepEqual(bad, emptyRecord('s-1'));
});

test('the cap, the kinds and the file name', () => {
  let r = emptyRecord('s-1');
  for (let i = 0; i < RECORD_CAP + 5; i++) r = cardShown(`item:${i}`, at(1))(r);
  assert.equal(r.shown.length, RECORD_CAP);
  assert.equal(kindOf('said:Who signs?'), 'raised');
  assert.equal(kindOf('mystery'), 'other');
  assert.equal(measureFileName({ startedAt: START }), 'discovery-measure-2026-12-11.json');
});
