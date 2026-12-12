// Past 60 questions at the end of a call (readiness plan 5.4): the rest are read on the analyst's word, at most 60 at a
// time, within the call's cap, with an estimate of the tokens from what the end reading took.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { addQuestion } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from '../questions/triage.ts';
import { buildBriefing } from './briefing.ts';
import { addNote, newCall, type CallState } from './kept.ts';
import { endKeys, prepareEnd, READING_LIMITS, restEstimate, roomForRest } from './panel.ts';
import { capFor } from './limits.ts';
import { CALL_WORDS as W } from './words.ts';
import { reviewOpening } from './readFailures.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const TOPICS = ['freight', 'rebates', 'duty', 'retention', 'escrow', 'royalties', 'samples', 'consignment', 'warranty', 'insurance'];
/** The sample with 70 more open questions, each about its own made-up matter. */
function many(): ProcessModel {
  let m = gold;
  for (let i = 0; i < 70; i++) m = addQuestion(m, { target: { kind: 'meta', field: 'flow' }, question: `How are ${TOPICS[i % 10]} charges of kind ${i + 1} approved in batch ${Math.floor(i / 10) + 1}?`, whyItMatters: 'Asked in a made-up test.' }).model;
  return m;
}

test('the end reads at most 60; "Read the other N" reads the next of the rest, never one already read', () => {
  const m = many();
  const a = assessProcess(m);
  const t = triage(m, a);
  const b = buildBriefing({ model: m, assessment: a, asksPurpose: true, attendees: [{ kind: 'business' }], minutes: 30, sources: 1, triage: t });
  const ctx = { model: m, list: [...b.forCall, ...b.ifTime], triage: t };
  const s = addNote(newCall({ processId: 'p-1', at: '2026-12-10T09:00:00.000Z', attendees: [{ kind: 'business' }], minutes: 30 }), { id: 'n1', at: '2026-12-10T09:05:00.000Z', text: 'Freight is approved by the buyer.' }) as CallState;

  const first = prepareEnd(s, ctx);
  const cap = READING_LIMITS.endBatch * READING_LIMITS.endBatches;
  assert.equal(first.read, cap);
  assert.ok(first.total > cap + 10, `more than ${cap + 10} to read (${first.total})`);
  const read = new Set(endKeys(first));
  assert.equal(read.size, cap);

  const rest = prepareEnd(s, ctx, read);
  assert.equal(rest.total, first.total - cap, 'the rest is every question not read');
  assert.equal(rest.read, Math.min(cap, rest.total));
  assert.ok(endKeys(rest).every(k => !read.has(k)), 'none read twice');
  // In the same order as the end would have read them.
  const whole = prepareEnd({ ...s, use: { tokens: 0, calls: 0 } }, ctx);
  assert.equal(endKeys(whole)[0], endKeys(first)[0]);
});

test('the estimate, from what the end took for the questions it read; none when it reported no tokens', () => {
  assert.equal(restEstimate(24_000, 60, 15), 6_000);
  assert.equal(restEstimate(24_000, 60, 200), 24_000, 'at most the next 60 are read at a time');
  assert.equal(restEstimate(1_000, 60, 1), 1_000, 'never under a thousand');
  assert.equal(restEstimate(0, 60, 15), null);
  assert.equal(restEstimate(24_000, 0, 15), null);
  assert.equal(W.readRest(15, 6_000), 'Read the other 15 questions: about 6,000 tokens');
  assert.equal(W.readRest(1, null), 'Read the other 1 question');
  assert.equal(W.restNoRoom(3), 'The other 3 questions cannot be read here: this call has used its share of AI. They stay open on the process.');
});

test('offered only while the call\'s cap leaves room for one more end call', () => {
  const s = newCall({ processId: 'p-1', at: '2026-12-10T09:00:00.000Z', attendees: [{ kind: 'business' }], minutes: 30 });
  const c = capFor(30);
  assert.equal(roomForRest(s), true);
  assert.equal(roomForRest({ ...s, use: { tokens: c.tokens - 1, calls: c.calls - 1 } }), true);
  assert.equal(roomForRest({ ...s, use: { tokens: c.tokens, calls: 0 } }), false);
  assert.equal(roomForRest({ ...s, use: { tokens: 0, calls: c.calls } }), false);
});

test('with the rest not read yet, an empty review says nothing was found so far, never that the notes answered nothing', () => {
  assert.deepEqual(reviewOpening(true, 'read', false, true), { line: W.reviewNothingYet, partly: null });
  assert.deepEqual(reviewOpening(true, 'read', false, false), { line: W.reviewNothing, partly: null });
  assert.deepEqual(reviewOpening(true, 'notRead', false, true), { line: W.reviewNotRead, partly: null });
  assert.ok(!W.reviewNothingYet.includes('did not answer'));
});
