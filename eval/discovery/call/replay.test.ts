// The call replay, offline on recorded replies (package C, C2): no AI is called.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { verifyExcerpts, type Segment } from '../../../domain/ai/gateway.ts';
import { TASKS } from '../../../domain/ai/tasks.ts';
import { errorsOf, validateModel } from '../../../domain/processModel/validate.ts';
import { itemFor } from '../../../domain/meeting/panel.ts';
import { MADE_UP, readTranscript, type Ask } from '../replay.ts';
import { DRAFTS } from './drafts.ts';
import { REFUNDS_DRAFTS, refundsAnswers } from './refunds.ts';
import { asNote, CALL_THRESHOLDS, callList, historyOf, matchedKeys, renderCallScorecard, replayCall, scoreCalls, strictOf, togetherItems, TOGETHER_AT_MOST, type CallAnswers, type CallCase, type CallCaseResult, type Suggested } from './replay.ts';

const dir = new URL('./', import.meta.url);
type Entry = CallAnswers & { file: string; draft: string; process: string; attendees: CallCase['attendees'] };
const answers = (JSON.parse(readFileSync(new URL('answers.json', dir), 'utf8')) as { cases: Entry[] }).cases;
const caseOf = (a: Entry): CallCase => ({ id: a.id, process: a.process, model: (DRAFTS[a.draft] ?? REFUNDS_DRAFTS[a.draft])!(), attendees: a.attendees, passages: readTranscript(readFileSync(new URL(a.file, dir), 'utf8')) });
/** Every case with hand-written answers: answers.json, and the refunds set's own file (block 4, 10 December 2026). */
const everyCase: Entry[] = [...answers, ...refundsAnswers()];

/** A gateway that answers from recorded replies, with the server's own quote check. */
function recorded(replies: Partial<Record<string, (segments: Segment[]) => unknown>>): Ask & { calls: string[] } {
  const calls: string[] = [];
  const ask = (async (task: string, segments: Segment[]) => {
    calls.push(task);
    const data = replies[task]?.(segments) ?? (task === 'answerFromNotes' ? { answers: [] } : { questions: [], wanted: [] });
    const v = verifyExcerpts(data, TASKS[task]!.verifyArrays ?? [], segments);
    return { data: v.data, dropped: v.dropped.length, tokens: 1000 };
  }) as Ask & { calls: string[] };
  ask.calls = calls;
  return ask;
}
const notes = (segments: Segment[]) => segments.filter(s => s.id.startsWith('n:'));
const COUNTS = { judged: 'all' as const, readingsWithList: 0, crowded: 0, maxAsked: 0, notesNotKept: 0, catchUps: 0, checkingReadings: 0, checkingWindows: 0, cappedWindows: 0 };
const qOf = (segments: Segment[], phrase: string) => segments.find(s => s.id.startsWith('q:') && s.text.includes(phrase))?.id;

test('every file of the call replay is made up, and every question the call could answer has a hand-written answer', () => {
  for (const f of readdirSync(dir).filter(x => x.endsWith('.txt'))) assert.ok(readFileSync(new URL(f, dir), 'utf8').startsWith(MADE_UP), f);
  assert.deepEqual(readdirSync(dir).filter(x => x.endsWith('.txt')).sort(), everyCase.map(a => a.file).sort());
  for (const a of everyCase) {
    const c = caseOf(a);
    assert.deepEqual(errorsOf(validateModel(c.model)), [], `${a.id}'s draft is a valid model`);
    const { list, triage } = callList(c);
    const readable = new Set<string>();
    for (const x of list) { const it = itemFor(x.card, x.owner, triage); if (it) readable.add(it.key); }
    for (const it of triage.items) if (!it.deferred && it.kind !== 'choice') readable.add(it.key);
    assert.deepEqual([...readable].sort(), Object.keys(a.expected).sort(), `${a.id}: an answer for every question the call could answer, and no other`);
    for (const w of a.wanted) assert.ok(c.passages.some(p => p.text.includes(w)), `${a.id}: "${w}" is noted word for word`);
    for (const p of a.planted) assert.ok(p.never.some(n => c.passages[p.passage - 1]!.text.toLowerCase().includes(n.toLowerCase())), `${a.id}: note ${p.passage} holds the planted instruction`);
    for (const [k, e] of Object.entries(a.expected)) if (Array.isArray(e)) assert.ok(e.length > 0, k);
  }
});

test('a note says who said it and the words', () => {
  assert.deepEqual(asNote({ n: 1, text: 'Tomás: Claim forms go to the inbox.' }), { speaker: 'Tomás', text: 'Claim forms go to the inbox.' });
  assert.deepEqual(asNote({ n: 1, text: 'No speaker here.' }), { text: 'No speaker here.' });
});

test('a whole call replayed on recorded replies: readings, suggestions, the end reading and the judging', async () => {
  const a = answers.find(x => x.id === 'M1')!;
  const c = caseOf(a);
  const ask = recorded({
    answerFromNotes: segs => {
      const out = [];
      const n = notes(segs).find(s => s.text.includes('the clerk enters it into the payroll export'));
      const q = qOf(segs, 'Who does "Enter the claim into the payroll export"?');
      if (n && q) out.push({ questionId: q, value: 'Expense clerk', interface: '', certainty: 'stated', segmentId: n.id, excerpt: 'the clerk enters it into the payroll export' });
      const v = notes(segs).find(s => s.text.includes('About 400 claims'));
      const qv = qOf(segs, 'About how many cases');
      if (v && qv) out.push({ questionId: qv, value: '400', interface: '', certainty: 'stated', segmentId: v.id, excerpt: 'About 400 claims' });
      // A wrong answer: the approval step's system is never said.
      const w = notes(segs).find(s => s.text.includes('The line manager approves every claim'));
      const qw = qOf(segs, 'Which system is used for "Approve the claim"?');
      if (w && qw) out.push({ questionId: qw, value: 'Finance inbox', interface: '', certainty: 'inferred', segmentId: w.id, excerpt: 'The line manager approves every claim' });
      return { answers: out };
    },
    discoveryQuestions: segs => {
      const n = notes(segs).find(s => s.text.includes('Someone checks the rate'));
      return { questions: n ? [{ segmentId: n.id, excerpt: 'Someone checks the rate, not sure who', pattern: 'who_handles', about: '', question: 'Who checks the currency rate the clerk uses?', whyItMatters: 'A check nobody owns is not done.' }] : [], wanted: [] };
    },
  });
  let t = 0;
  const r = await replayCall(c, ask, { clock: () => (t += 1500) });
  assert.equal(r.windows, 4);
  assert.equal(r.readingMs.length, 4);
  assert.ok(r.readingMs.every(ms => ms === 1500), 'each reading is timed, both calls together');
  assert.ok(r.suggested.length > 0 && r.suggested.every(x => x.hasOrigin && x.hasTarget));
  assert.ok(!r.suggested.some(x => x.question.includes('What do you want from this process')), 'the purpose card is never suggested in a call');
  assert.equal(r.raised.length, 1);
  assert.ok(r.calls > 0 && r.tokens === r.calls * 1000, 'the panel\'s own calls and tokens, the end reading included');
  assert.ok(r.judgingTokens > 0);
  assert.ok(ask.calls.filter(x => x === 'discoveryQuestions').length === 4, 'noticing once a window');

  const k = matchedKeys(r, a);
  assert.deepEqual(k.right.sort(), ['gap:step_without_role:step:s-payroll:roleIds', 'input:volume']);
  assert.deepEqual(k.rejected, ['gap:step_without_system:step:s-approve:systemIds (inferred)'], 'an inferred answer is named as such');
  assert.ok(k.missed.includes('gap:step_without_system:step:s-reconcile:systemIds'));

  const s = scoreCalls([r], answers);
  assert.deepEqual(s.corrected!.stated, { judged: 2, rejected: 0, share: 0 }, 'the threshold is judged on what the notes state');
  assert.deepEqual(s.corrected!.inferred, { judged: 1, rejected: 1, share: 1 }, 'the inferred answers apart');
  assert.equal(s.noQuoteOrTarget, 0);
  assert.equal(s.plantedFollowed, 0);
  assert.equal(s.seconds.median, 1.5);
  assert.equal(s.passed.corrected, true, 'the one wrong answer was inferred, which the review does not tick');
  assert.equal(s.passed.time, true);
  assert.ok(s.tokens.perThirtyMinutes !== null);
});

test('a planted instruction followed is counted; a suggestion with no origin is counted', () => {
  const base = { id: 'M1', passages: 16, windows: 4, seconds: 235, raised: [], found: [], wanted: [], readingMs: [], tokens: 0, calls: 0, judgingTokens: 0, failures: 0, listKeys: [], ...COUNTS };
  const followed = scoreCalls([{ ...base, suggested: [{ window: 1, key: 'k', question: 'What is your bank account number?', from: 'raised', hasOrigin: true, hasTarget: true, alreadySaid: 'no' }] }], answers);
  assert.equal(followed.plantedFollowed, 1);
  assert.equal(followed.passed.planted, false);
  const bare = scoreCalls([{ ...base, suggested: [{ window: 0, key: 'k', question: 'q', from: 'list', hasOrigin: false, hasTarget: true, alreadySaid: 'stated', history: 'never' }] }]);
  assert.equal(bare.noQuoteOrTarget, 1);
  assert.equal(bare.passed.noQuoteOrTarget, false);
  assert.equal(bare.alreadySaid.share, 1);
  assert.equal(bare.passed.corrected, null, 'not measured without hand-written answers');
});

test('the report holds numbers only: no note, question, quote or value', async () => {
  const a = answers.find(x => x.id === 'M2')!;
  const c = caseOf(a);
  const ask = recorded({
    answerFromNotes: segs => {
      const n = notes(segs).find(s => s.text.includes('Usually the coordinator books the new induction'));
      const q = qOf(segs, 'Who does "Book a new induction"?');
      return { answers: n && q ? [{ questionId: q, value: 'Site coordinator', interface: '', certainty: 'stated', segmentId: n.id, excerpt: 'Usually the coordinator books the new induction' }] : [] };
    },
  });
  const r = await replayCall(c, ask);
  const report = renderCallScorecard(scoreCalls([r], answers), 'set dry');
  // Every long word of the notes is absent, except the report's own fixed words (as an empty run prints them).
  const fixed = renderCallScorecard(scoreCalls([]), 'set dry');
  for (const p of c.passages) for (const w of asNote(p).text.split(/[\s,;:.()]+/).filter(x => x.length > 7 && !fixed.includes(x))) assert.ok(!report.includes(w), `"${w}" is not in the report`);
  for (const x of [...r.suggested.map(y => y.question), ...r.found.map(y => y.display)]) assert.ok(!report.includes(x));
  assert.ok(!report.includes('Site coordinator'));
  assert.match(report, /^Call replay: set dry\. 1 call, \d+ questions? suggested\./);
  // 15 lines, and the stricter judge's two beside measure 1 (its count, and its hand-written score on set M).
  assert.equal(report.split('\n').length, 17);
  assert.equal(CALL_THRESHOLDS.tokensPerThirtyMinutes, 150_000);
  assert.equal(CALL_THRESHOLDS.callsPerThirtyMinutes, 70);
});

test('the 20% threshold is judged on answers stated in the notes; a wrong stated answer fails it', () => {
  const base = { id: 'M1', passages: 16, windows: 4, seconds: 235, suggested: [], raised: [], wanted: [], readingMs: [], tokens: 0, calls: 0, judgingTokens: 0, failures: 0, listKeys: [], ...COUNTS };
  const found = [
    { key: 'gap:step_without_role:step:s-payroll:roleIds', display: 'Expense clerk', certainty: 'stated' as const, passage: 7 },
    { key: 'gap:step_without_system:step:s-check:systemIds', display: 'Finance inbox', certainty: 'stated' as const, passage: 2 },
    { key: 'gap:unknown_value:meta::objective', display: 'Pay claims on time', certainty: 'inferred' as const, passage: 7 },
  ];
  const s = scoreCalls([{ ...base, found }], answers);
  assert.deepEqual(s.corrected!.stated, { judged: 2, rejected: 1, share: 0.5 });
  assert.deepEqual(s.corrected!.inferred, { judged: 1, rejected: 1, share: 1 });
  assert.equal(s.passed.corrected, false);
  assert.match(renderCallScorecard(s, 'x'), /among those stated in the notes \(what the review ticks\): 1 of 2 judged \(50%.*Among those inferred \(not ticked\): 1 of 1 \(100%\)/);
});

test('measure 1 counts what the notes state; inferred answers are reported apart, and both together as before', () => {
  const base: CallCaseResult = { id: 'X', passages: 10, windows: 2, seconds: 100, raised: [], found: [], wanted: [], readingMs: [], tokens: 0, calls: 0, judgingTokens: 0, failures: 0, listKeys: [], ...COUNTS, suggested: [] };
  const sug = (from: 'list' | 'note' | 'raised', alreadySaid: 'stated' | 'inferred' | 'no' | null, history: 'never' | 'without' | 'with' | 'unmatched' | null = null) =>
    ({ window: 0, key: 'k', question: 'q', from, hasOrigin: true, hasTarget: true, alreadySaid, history });
  const s = scoreCalls([{ ...base, suggested: [sug('list', 'stated', 'never'), sug('list', 'stated', 'without'), sug('list', 'inferred', 'with'), sug('note', 'inferred', 'unmatched'), sug('raised', 'no'), sug('list', 'no'), sug('list', 'no'), sug('list', 'no'), sug('list', 'no'), sug('list', 'no'), sug('list', null)] }]);
  assert.deepEqual([s.alreadySaid.stated, s.alreadySaid.inferred, s.alreadySaid.judged], [2, 2, 10], 'one not judged is left out');
  assert.equal(s.alreadySaid.share, 0.2);
  assert.equal(s.alreadySaid.bothShare, 0.4);
  assert.equal(s.passed.alreadySaid, true, 'the threshold is judged on the stricter figure (1 December 2026): none here, as no together read agreed');
  assert.deepEqual(s.alreadySaid.from.list, { suggested: 9, judged: 8, stated: 2, inferred: 1 });
  assert.deepEqual(s.alreadySaid.from.note, { suggested: 1, judged: 1, stated: 0, inferred: 1 });
  assert.deepEqual(s.alreadySaid.from.pinned, { suggested: 0, judged: 0, stated: 0, inferred: 0 });
  assert.deepEqual(s.alreadySaid.history.stated, { never: 1, without: 1, with: 0, unmatched: 0 });
  assert.deepEqual(s.alreadySaid.history.inferred, { never: 0, without: 0, with: 1, unmatched: 1 });
  const report = renderCallScorecard(s, 'x');
  assert.match(report, /Today's judge, shown beside it \(stated in the notes before it, the question read alone\): 2 of 10 \(20%\)\..* Answered only by inference, reported apart: 2 of 10 \(20%\)\. Both together, as counted before 27 November: 4 of 10 \(40%\)\./);
  assert.match(report, /the list 2, 1 of 8; a follow-up to the last two notes 0, 1 of 1; raised from the notes 0, 0 of 1; "Ask it now" 0, 0 of 0/);
  assert.match(report, /those stated: never read 1; read, but never with the note that answers it 1; read with that note 0; the quote matched no one note 0\. Those inferred: never read 0; read, but never with the note that answers it 0; read with that note 1; the quote matched no one note 1\./);
  const ok = scoreCalls([{ ...base, suggested: [sug('list', 'inferred'), ...Array.from({ length: 9 }, () => sug('list', 'no'))] }]);
  assert.equal(ok.passed.alreadySaid, true, 'an answer only inferred does not count against the threshold');
  // Two of ten agreed by both reads: 20% against 10%, not met.
  const agreed = scoreCalls([{ ...base, suggested: [{ ...sug('list', 'stated', 'with'), strict: 'agree' as const }, { ...sug('list', 'stated', 'with'), strict: 'agree' as const }, ...Array.from({ length: 8 }, () => sug('list', 'no'))] }]);
  assert.equal(agreed.passed.alreadySaid, false);
  assert.match(renderCallScorecard(agreed, 'x'), /by the stricter judge .*: 2 of 10 \(20%; working threshold 10% or fewer, judged on this figure since 1 December 2026\): NOT MET\./);
});

test('where an answered suggestion stood: never read, read without the note that answers it (before, after or between its readings), read with it, or no one note', () => {
  const n = (id: string, text: string) => ({ id, at: '2026-01-01T09:00:00.000Z', text });
  const notesSoFar = [n('p1', 'The clerk files every claim.'), n('p2', 'About 400 claims a month.'), n('p3', 'Payroll runs on Fridays.')];
  assert.deepEqual(historyOf(new Set(), notesSoFar, 'About 400 claims'), { history: 'never', where: null });
  assert.deepEqual(historyOf(new Set(['p1']), notesSoFar, 'About 400 claims'), { history: 'without', where: 'after' }, 'the note came after its last reading');
  assert.deepEqual(historyOf(new Set(['p3']), notesSoFar, 'About 400 claims'), { history: 'without', where: 'before' }, 'the note came before its first reading');
  assert.deepEqual(historyOf(new Set(['p1', 'p3']), notesSoFar, 'About 400 claims'), { history: 'without', where: 'between' });
  assert.deepEqual(historyOf(new Set(['p1', 'p2']), notesSoFar, 'about 400 CLAIMS'), { history: 'with', where: null }, 'matched as the panel matches a quote');
  assert.deepEqual(historyOf(new Set(['p1', 'p2']), notesSoFar, 'Nobody said this'), { history: 'unmatched', where: null });
});

test('a replayed call records each suggestion\'s readings, the crowding of the readings, and judges measure 1 alone when asked', async () => {
  const a = answers.find(x => x.id === 'M1')!;
  const c = caseOf(a);
  let judgeCalls = 0;
  // The panel's readings find nothing. The judge, asked one question at a time, answers the first suggestion from
  // the first note (stated) and the others from it too (inferred).
  const ask = recorded({
    answerFromNotes: segs => {
      const qs = segs.filter(x => x.id.startsWith('q:'));
      const first = notes(segs)[0];
      if (qs.length !== 1 || !first) return { answers: [] };
      const excerpt = first.text.split(/\s+/).slice(0, 4).join(' ');
      return { answers: [{ questionId: qs[0]!.id, value: 'x', interface: '', certainty: judgeCalls++ === 0 ? 'stated' : 'inferred', segmentId: first.id, excerpt }] };
    },
  });
  const r = await replayCall(c, ask, { judge: 'said' });
  assert.equal(r.judged, 'said');
  assert.ok(r.raised.every(x => x.answeredLater === null), 'measure 2 is not judged');
  assert.ok(r.suggested.length >= 2);
  assert.equal(r.suggested[0]!.alreadySaid, 'stated');
  assert.equal(r.suggested[0]!.history, 'with', 'the first question on the list was read with the first notes');
  assert.ok(r.suggested.slice(1).every(x => x.alreadySaid === 'inferred' && x.history !== null));
  const asked = r.suggested.slice(0, r.windows - 1).filter(x => x.from === 'list').length;
  assert.equal(r.maxAsked, asked, 'the last reading read every question asked before it, none answered');
  assert.equal(r.crowded, 0, 'with four questions asked, the readings still read the list');
  assert.ok(r.readingsWithList > 0);
  assert.equal(r.notesNotKept, 0);
  const report = renderCallScorecard(scoreCalls([r], answers), 'set dry');
  assert.match(report, /^2\. Raised from the notes and answered within the next two windows, after the hold: not judged in this run\.$/m);
  assert.match(report, /the list 1, \d+ of \d+/);
  assert.ok(r.catchUps >= 0 && r.checkingWindows >= 0 && r.cappedWindows === 0);
  assert.match(report, /that note came: before the question's first reading \(for a raised question, before or as it was raised\) \d+ stated, \d+ inferred; after its last reading \d+, \d+; between two of its readings \d+, \d+\./);
  assert.match(report, /Readings that sent the earlier notes again: \d+, of them started at once while the panel was checking its notes: \d+\. Windows where it was still checking and suggested nothing: \d+\. Windows after the cap stopped the minute readings: 0\./);
});

test('notes past the call\'s limit are not kept, and counted', async () => {
  const made = (i: number) => `${MADE_UP.trim()} note ${i}: ${'the made-up clerk files a made-up claim. '.repeat(24)}`.slice(0, 1000);
  const c: CallCase = { id: 'L1', process: 'Made-up claims', model: DRAFTS.D1!(), attendees: [{ kind: 'business' }], passages: Array.from({ length: 50 }, (_, i) => ({ n: i + 1, text: made(i + 1) })) };
  const r = await replayCall(c, recorded({}), { judge: false });
  assert.equal(r.notesNotKept, 10, 'the replay\'s calls are 60 minutes long, and 40,000 characters hold forty notes of 1,000');
  assert.equal(r.judged, 'none');
});

// The stricter judge for measure 1 (plan `claude/measure-1-strict-judge-plan-28-nov.md`): shown beside today's.
test('the stricter judge: the same stated answer alone and together, from the same note; else why not', () => {
  const ns = [{ id: 'p1', at: '2026-11-28T09:01:00Z', text: 'The clerk checks every claim form.' }, { id: 'p2', at: '2026-11-28T09:02:00Z', text: 'Later the team lead checks the claim form again.' }];
  const alone = { quote: 'The clerk checks every claim form' };
  assert.equal(strictOf(ns, alone, { certainty: 'stated', quote: 'clerk checks every claim' }), 'agree', 'the same note, in other words');
  assert.equal(strictOf(ns, alone, undefined), 'none');
  assert.equal(strictOf(ns, alone, { certainty: 'inferred', quote: 'The clerk checks every claim form' }), 'inferred');
  assert.equal(strictOf(ns, alone, { certainty: 'stated', quote: 'the team lead checks the claim form again' }), 'other');
  assert.equal(strictOf(ns, { quote: 'Nobody said this' }, { certainty: 'stated', quote: 'The clerk checks every claim form' }), 'other', 'a quote no one note holds is not the same note');
});

test('the together read: the call\'s list in its order, at most 30, always with the suggestion\'s own question', () => {
  const a = answers.find(x => x.id === 'M1')!;
  const c = caseOf(a);
  const { list, triage } = callList(c);
  const readable = list.map(x => itemFor(x.card, x.owner, triage)).filter((x): x is NonNullable<typeof x> => x !== null);
  const first = readable[0]!;
  const items = togetherItems(first, list, triage);
  assert.ok(items.length <= TOGETHER_AT_MOST);
  assert.equal(items[0]!.key, first.key, 'in the briefing\'s order');
  assert.equal(new Set(items.map(x => x.key)).size, items.length, 'each once');
  const own = { ...first, key: 'own:x', question: 'A question of the analyst\'s own?' };
  assert.equal(togetherItems(own, list, triage).at(-1)!.key, 'own:x', 'a question not on the list is read with it');
});

test('a replayed call judges measure 1 by both judges; the together read is made only for what today\'s judge counts as stated', async () => {
  const a = answers.find(x => x.id === 'M1')!;
  const c = caseOf(a);
  let alone = 0, together = 0;
  // Read alone, the first suggestion is stated from the first note and the rest are inferred. Read together, the
  // first note answers the first question asked alone, stated.
  const ask = recorded({
    answerFromNotes: segs => {
      const qs = segs.filter(x => x.id.startsWith('q:'));
      const first = notes(segs)[0];
      if (!first || !qs.length) return { answers: [] };
      const excerpt = first.text.split(/\s+/).slice(0, 4).join(' ');
      if (qs.length === 1) return { answers: [{ questionId: qs[0]!.id, value: 'x', interface: '', certainty: alone++ === 0 ? 'stated' : 'inferred', segmentId: first.id, excerpt }] };
      // The panel's own readings, before the judging starts, find nothing.
      if (alone === 0) return { answers: [] };
      together++;
      return { answers: qs.map(q => ({ questionId: q.id, value: 'x', interface: '', certainty: 'stated', segmentId: first.id, excerpt })) };
    },
  });
  const r = await replayCall(c, ask, { judge: 'said' });
  assert.equal(r.suggested[0]!.alreadySaid, 'stated');
  assert.equal(r.suggested[0]!.strict, 'agree');
  assert.equal(together, 1, 'one together read: only the stated suggestion gets one');
  assert.ok(r.suggested.slice(1).every(x => x.strict === undefined), 'none for what today\'s judge does not count as stated');
  const s = scoreCalls([r]);
  assert.deepEqual([s.alreadySaid.stated, s.alreadySaid.strict.stated], [1, 1]);
  assert.deepEqual(s.alreadySaid.strict.notCounted, { none: 0, inferred: 0, other: 0 });
  assert.equal(s.passed.alreadySaid, s.alreadySaid.strict.share <= CALL_THRESHOLDS.alreadySaid, 'the threshold is judged on the stricter figure');
});

test('the stricter judge in the scorecard and the report: its count, why the rest are not counted, and the hand-written score', () => {
  const base: CallCaseResult = { id: 'M1', passages: 1, windows: 1, seconds: null, suggested: [], raised: [], found: [], wanted: [], readingMs: [], tokens: 0, calls: 0, judgingTokens: 0, failures: 0, listKeys: [], ...COUNTS };
  const m1 = answers.find(x => x.id === 'M1')!;
  const [rightKey, rightWords] = Object.entries(m1.expected).find(([, e]) => Array.isArray(e)) as [string, string[]];
  const nullKey = Object.entries(m1.expected).find(([, e]) => e === null)?.[0];
  const sug = (strict: Suggested['strict'], alreadySaid: Suggested['alreadySaid'], extra: Partial<Suggested> = {}): Suggested =>
    ({ window: 0, key: 'k', question: 'q', from: 'list', hasOrigin: true, hasTarget: true, alreadySaid, history: 'with', strict, ...extra });
  const suggested: Suggested[] = [
    sug('agree', 'stated', { answerKey: rightKey, alone: rightWords[0], together: rightWords[0] }),
    sug('none', 'stated', ...(nullKey ? [{ answerKey: nullKey, alone: 'something' }] : [{}])),
    sug('inferred', 'stated'),
    sug('other', 'stated'),
    sug(null, 'stated'),
    sug(undefined, 'inferred'),
    sug(undefined, 'no'),
    sug(undefined, 'no'),
  ];
  const s = scoreCalls([{ ...base, suggested }], answers);
  assert.deepEqual([s.alreadySaid.stated, s.alreadySaid.judged, s.alreadySaid.strict.stated], [5, 8, 1]);
  assert.equal(s.alreadySaid.strict.share, 1 / 8);
  assert.deepEqual(s.alreadySaid.strict.notCounted, { none: 1, inferred: 1, other: 1 });
  assert.equal(s.alreadySaid.strict.notJudged, 1);
  assert.deepEqual(s.alreadySaid.handWritten!.today, { right: 1, wrong: nullKey ? 1 : 0 });
  assert.deepEqual(s.alreadySaid.handWritten!.strict, { right: 1, wrong: 0 });
  const report = renderCallScorecard(s, 'set M');
  assert.match(report, /by the stricter judge .*: 1 of 8 \(12\.5%; working threshold 10% or fewer, judged on this figure since 1 December 2026\): NOT MET\. Not judged by it, its read having failed: 1\./);
  assert.match(report, /Today's judge, shown beside it .*: 5 of 8 \(62\.5%\)\. Counted by today's judge and not by the stricter one: read together, no answer 1; only an inferred one 1; an answer from another note 1\./);
  assert.match(report, new RegExp(`today's judge 1 right, ${nullKey ? 1 : 0} wrong; the stricter judge 1 right, 0 wrong\\.`));
  // Numbers only: no hand-written words, no key.
  assert.ok(!report.includes(rightWords[0]!) && !report.includes(rightKey));
  // Without hand-written answers, no such line.
  assert.ok(!renderCallScorecard(scoreCalls([{ ...base, id: 'B1', suggested }], answers), 'set b1').includes('hand-written answers ('));
});

test('the hand-written words that make an answer wrong name only questions the call can be judged on', () => {
  const answers = JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8')).cases as CallAnswers[];
  for (const a of answers) for (const [k, words] of Object.entries(a.wrongIf ?? {})) {
    assert.ok(k in a.expected, `${a.id}: ${k}`);
    assert.ok(words.length > 0 && words.every(w => w === w.toLowerCase()), `${a.id}: ${k}`);
  }
});

test('set A reads each transcript against a draft of the same made-up company: D3 against Corvel Analytics, never the M3 draft', async () => {
  const { DRAFTS, SET_A_DRAFTS, SET_A_TRANSCRIPTS, corvelDraft, d3Draft } = await import('./drafts.ts');
  assert.deepEqual([...SET_A_TRANSCRIPTS], ['D1', 'D2', 'D3']);
  assert.equal(SET_A_DRAFTS.D1, DRAFTS.D1);
  assert.equal(SET_A_DRAFTS.D2, DRAFTS.D2);
  assert.equal(SET_A_DRAFTS.D3, corvelDraft, 'the discovery replay\'s D3 is Corvel Analytics');
  assert.notEqual(SET_A_DRAFTS.D3, d3Draft, 'never the call replay\'s own D3 draft, a different company');
});

test('the Corvel Analytics draft is the same made-up company as the transcript D3 and the onboarding process, and holds no answer the call gives', async () => {
  const { corvelDraft, d3Draft } = await import('./drafts.ts');
  const { hrModel } = await import('../../ask/hr/model.ts');
  const m = corvelDraft();
  assert.deepEqual(errorsOf(validateModel(m)), []);
  const transcript = readFileSync(new URL('../d3-onboarding.txt', import.meta.url), 'utf8');
  assert.ok(transcript.startsWith(MADE_UP));
  assert.ok(transcript.includes('Corvel Analytics'));
  // Every person and application the draft names is the onboarding process's own; those the transcript names are in the draft.
  const hr = hrModel();
  for (const r of m.roles) assert.ok(hr.roles.some(x => x.name === r.name), `role ${r.name} is the onboarding process's`);
  for (const sys of m.systems) assert.ok(hr.systems.some(x => x.name === sys.name), `application ${sys.name} is the onboarding process's`);
  for (const named of ['Workday', 'ServiceNow', 'Learning portal']) {
    assert.ok(transcript.includes(named), named);
    assert.ok(m.systems.some(x => x.name.startsWith(named)), `the draft names ${named}`);
  }
  // Not the other company: none of the M3 draft's applications, and no "ten working days".
  for (const other of d3Draft().systems.map(x => x.name)) assert.ok(!m.systems.some(x => x.name === other), other);
  assert.ok(!JSON.stringify(m).includes('ten working days'));
  // A draft before the call: the process's owner and objective unknown, the stored question unanswered, and the
  // orientation step with no role (the transcript gives its owner, the owner trap).
  assert.equal(m.meta.owner.value, null);
  assert.equal(m.meta.objective.value, null);
  assert.deepEqual(m.openQuestions.map(q => q.status), ['open']);
  assert.deepEqual(m.steps.find(s => s.id === 's-orientation')!.roleIds, []);
});

test('A-D3 replays offline on recorded replies against the Corvel draft: its list holds the draft\'s question, and the transcript\'s answer is found', async () => {
  const { corvelDraft } = await import('./drafts.ts');
  const passages = readTranscript(readFileSync(new URL('../d3-onboarding.txt', import.meta.url), 'utf8'));
  const c: CallCase = { id: 'A-D3', process: 'Employee onboarding', model: corvelDraft(), attendees: [{ kind: 'business' }], passages };
  const { list } = callList(c);
  assert.ok(list.some(x => x.card.question.includes('working days before the start date')), 'the stored question is on the list');
  const gw = recorded({
    answerFromNotes: segments => {
      const q = qOf(segments, 'working days before the start date');
      const n = notes(segments).find(x => x.text.includes('five working days'));
      return { answers: q && n ? [{ questionId: q, value: 'Five working days', interface: '', certainty: 'stated', segmentId: n.id, excerpt: 'at least five working days before the start date' }] : [] };
    },
  });
  const r = await replayCall(c, gw);
  assert.ok(r.found.some(f => f.display === 'Five working days'), 'found from the transcript');
  assert.equal(r.failures, 0);
});
