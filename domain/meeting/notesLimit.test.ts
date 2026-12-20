// The notes' limit raised with the call's length (readiness plan 5.2; overnight plan, round 2, item 10): 20,000
// characters for each 30 minutes. Awaits a call replay to confirm measure 5 before it is merged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { addQuestion } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from '../questions/triage.ts';
import { TASKS } from '../ai/tasks.ts';
import { validateRequest, type Segment } from '../ai/gateway.ts';
import { buildBriefing } from './briefing.ts';
import { addNote, CALL_LIMITS, editNote, newCall, notesLimitsFor, notesRoom, type CallLength, type CallState } from './kept.ts';
import { prepareEnd, prepareEndNotice } from './panel.ts';
import { capFor } from './limits.ts';

const at = (min: number) => new Date(Date.UTC(2026, 11, 10, 9, min)).toISOString();
const call = (minutes: CallLength) => newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }], minutes });
/** Fills a call with notes of `size` characters until one is refused; returns the call and how many were kept. */
function fill(minutes: CallLength, size: number): { s: CallState; kept: number } {
  let s = call(minutes);
  for (let i = 0; ; i++) {
    const r = addNote(s, { id: `n${i}`, at: at(1 + (i % 50)), text: `Made-up note ${i}: ${'the made-up clerk checks a made-up claim. '.repeat(60)}`.slice(0, size) });
    if (typeof r === 'string') return { s, kept: i };
    s = r;
  }
}

test('20,000 characters for each 30 minutes; 300 notes and 2,000 a note at every length', () => {
  assert.deepEqual(notesLimitsFor(30), { chars: 20_000, notes: 300, noteChars: 2_000 });
  assert.deepEqual(notesLimitsFor(45), { chars: 30_000, notes: 300, noteChars: 2_000 });
  assert.deepEqual(notesLimitsFor(60), { chars: 40_000, notes: 300, noteChars: 2_000 });
  assert.equal(notesLimitsFor(90).chars, 20_000, 'a length the call does not offer is read as 30 minutes');
  assert.equal(CALL_LIMITS.chars, 20_000);
});

test('a note is refused past the call\'s own limit: 20, 30 and 40 notes of 1,000 characters', () => {
  assert.equal(fill(30, 1_000).kept, 20);
  assert.equal(fill(45, 1_000).kept, 30);
  assert.equal(fill(60, 1_000).kept, 40);
  assert.equal(fill(60, 100).kept, 300, 'the notes\' count is the same at every length');
  // An edit that would take a 60-minute call past 40,000 is refused; one within it is kept.
  const { s } = fill(60, 1_000);
  const room = 40_000 - s.notes.reduce((t, n) => t + n.text.length, 0);
  const n0 = s.notes[0]!.text.length;
  assert.equal(editNote(s, 'n0', 'x'.repeat(Math.min(2_000, n0 + room + 1)), at(55)), 'full');
  assert.notEqual(editNote(s, 'n0', 'x'.repeat(n0 + room), at(55)), 'full');
});

test('"nearly full" from 80% of the call\'s own limit', () => {
  const s60 = (chars: number) => ({ ...call(60), notes: Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, at: at(1), text: 'x'.repeat(chars / 10) })) });
  assert.equal(notesRoom(s60(31_990)), null);
  assert.deepEqual(notesRoom(s60(32_000)), { chars: 8_000, notes: 290 });
  assert.equal(notesRoom({ ...call(30), notes: s60(16_000).notes }) === null, false, 'a 30-minute call is nearly full at 16,000');
});

const TOPICS = ['freight', 'rebates', 'duty', 'retention', 'escrow', 'royalties', 'samples', 'consignment', 'warranty', 'insurance'];
function many(): ProcessModel {
  let m: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
  for (let i = 0; i < 70; i++) m = addQuestion(m, { target: { kind: 'meta', field: 'flow' }, question: `How are ${TOPICS[i % 10]} charges of kind ${i + 1} approved in batch ${Math.floor(i / 10) + 1}?`, whyItMatters: 'Asked in a made-up test.' }).model;
  return m;
}
/** About four characters a token: a rough count of what the end's calls send, for the size test only. */
const tokensOf = (segs: Segment[]) => Math.ceil(segs.reduce((t, x) => t + x.text.length + (x.locator?.length ?? 0) + 40, 0) / 4);

// What the end sends, by this rough count, for a call full of notes of 1,000 and of 133 characters (300 notes at 60):
//   30 minutes: 18,411 and 23,248 tokens, against the end's share of 23,000 (today's limit);
//   45 minutes: 26,283 and 33,561, against 34,500;
//   60 minutes: 34,156 and 43,873, against 46,000.
// So a full 45- or 60-minute call sends no larger a part of its end's share than a full 30-minute call does today.
// The replay confirms it with real tokens (measure 5).
test('the end reading of a full call at each length: each call within the server\'s limits, and no larger a part of the end\'s share than a full 30-minute call today', () => {
  const m = many();
  const a = assessProcess(m);
  const t = triage(m, a);
  const b = buildBriefing({ model: m, assessment: a, asksPurpose: true, attendees: [{ kind: 'business' }], minutes: 60, sources: 1, triage: t });
  const ctx = { model: m, list: [...b.forCall, ...b.ifTime], triage: t };
  const part: Record<string, number> = {};
  for (const [minutes, size] of [[30, 1_000], [30, 133], [45, 1_000], [45, 133], [60, 1_000], [60, 133]] as const) {
    const { s } = fill(minutes, size);
    const end = prepareEnd(s, ctx);
    assert.equal(end.batches.length, 2, 'the end still reads 60 questions in two calls');
    const notice = prepareEndNotice(s, ctx)!;
    assert.ok(notice);
    const calls = [
      ...end.batches.map(x => ({ task: 'answerFromNotes', segments: x.segments })),
      { task: 'discoveryQuestions', segments: notice.notice.segments },
    ];
    for (const c of calls) {
      const v = validateRequest({ action: 'run', workspaceId: '00000000-0000-4000-8000-000000000001', task: c.task, segments: c.segments }, TASKS);
      assert.equal(v.code ?? 'OK', 'OK', `${c.task}, notes of ${size}: ${v.message ?? ''}`);
    }
    const sent = calls.reduce((n, c) => n + tokensOf(c.segments), 0);
    const share = capFor(minutes).keptForEnd.tokens;
    part[`${minutes}:${size}`] = sent / share;
    if (minutes > 30) assert.ok(sent / share <= part[`30:${size}`]!, `${minutes} minutes, notes of ${size}: about ${sent} tokens sent at the end against a share of ${share}, a larger part than at 30 minutes`);
    assert.equal(end.read, 60);
  }
});
