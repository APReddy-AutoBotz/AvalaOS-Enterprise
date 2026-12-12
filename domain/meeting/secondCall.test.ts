// A second call on a process, swept (night plan 3 of 13 December 2026, third chat, task 4). Two calls, one after the
// other, each saved as Save saves it (`saveCall`): typed then typed, typed then "Ask only", and "Ask only" then typed.
// After the first: its answers are not asked again, what it left with someone is first on the second call's list when
// that person is on it (and under "Not for this call", with their name, when not), what it kept open is on the list,
// and History reads the two calls in the order they were held. Recorded AI replies, no AI call; made-up notes and
// names on the made-up AP invoice record of the eval corpus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { errorsOf, validateModel } from '../processModel/validate.ts';
import { triage } from '../questions/triage.ts';
import { verifyExcerpts } from '../ai/gateway.ts';
import { answerFromNotes } from '../questions/notes.ts';
import { discoveryQuestions } from '../discovery/notice.ts';
import { buildBriefing, type Briefing, type BriefItem } from './briefing.ts';
import { addNote, newCall, type Attendee, type CallState } from './kept.ts';
import { answerKey, applyEnd, applyReading, leaveWithName, markAsked, nextQuestion, prepareEnd, prepareReading, type ReadingPrep } from './panel.ts';
import { buildReview } from './review.ts';
import { saveCall } from './save.ts';
import { readCallSummary } from './words.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const MATCH = 'gap:step_without_role:step:s-match:roleIds';
const SAP = 'item:system:sys-sap';
/** Call 1 on the 12th from 09:00, call 2 on the 13th from 10:00. */
const at = (call: 1 | 2, min: number, sec = 0) => new Date(Date.UTC(2026, 11, 11 + call, 8 + call, min, sec)).toISOString();
const qid = (p: ReadingPrep, key: string) => `q:${[...p.answers!.ids.entries()].find(([, k]) => k === key)![0]}`;
const verified = (task: typeof answerFromNotes | typeof discoveryQuestions, segments: { id: string; text: string }[], data: unknown) => ({ data: verifyExcerpts(data, task.verifyArrays ?? [], segments as never).data, usage: { input: 1000, output: 200 } });

interface Briefed { m: ProcessModel; t: ReturnType<typeof triage>; b: Briefing; list: BriefItem[] }
function brief(m: ProcessModel, people: Attendee[]): Briefed {
  const a = assessProcess(m);
  const t = triage(m, a);
  const b = buildBriefing({ model: m, assessment: a, asksPurpose: true, attendees: people, minutes: 30, sources: 6, triage: t });
  return { m, t, b, list: [...b.forCall, ...b.ifTime] };
}
/** Every question a briefing holds anywhere: the list, left out, and "Not for this call". */
const everywhere = (b: Briefing) => [...b.forCall, ...b.ifTime, ...b.leftOut].map(x => x.card.question).concat(b.elsewhere.flatMap(g => g.items.map(i => i.question)));

/** Save, as the call page saves: one source (none for "Ask only"), then one edit; the History line it writes. */
async function save(s: CallState, x: Briefed, call: 1 | 2, takenKeys: string[]) {
  const ctx = { model: x.m, list: x.list, triage: x.t, timeZone: 'UTC' };
  const review = buildReview(s, ctx);
  const ticked = new Set([...review.answers, ...review.keepOpen, ...review.leftWith].filter(r => r.ticked).map(r => r.id));
  let line = '';
  let after = x.m;
  const keys: string[] = [];
  const r = await saveCall({ s, review, choice: { ticked }, ctx, takenKeys, keptKey: null, by: { id: 'u-1', name: 'Made-up Analyst' }, endedAt: at(call, 30), at: at(call, 31), date: call === 1 ? '12 December 2026' : '13 December 2026' }, {
    addSource: async (src: { key: string }) => { keys.push(src.key); },
    addTranscript: async () => { throw new Error('no transcript in this sweep'); },
    apply: async (op: (m: ProcessModel) => { model: ProcessModel }, summary: string) => { line = summary; after = op(x.m).model; return { model: after }; },
  } as never);
  if (!r.ok) throw new Error((r as { error: string }).error);
  assert.deepEqual(errorsOf(validateModel(after)), []);
  return { after, line, keys, review };
}

/** A typed call: the match answered from a note, a question raised and kept open, the SAP question left with Anil. */
async function typedCall(m: ProcessModel, call: 1 | 2, people: Attendee[], takenKeys: string[], alsoLeave?: string) {
  const x = brief(m, people);
  let s = addNote(newCall({ processId: 'p-1', at: at(call, 0), attendees: people, minutes: 30 }), { id: 'n1', at: at(call, 2), text: 'The buyer does the three-way match, and when the buyer is away someone covers for them.', speaker: 'Priya' }) as CallState;
  const p = prepareReading(s, { model: m, list: x.list, triage: x.t, asked: [], timeZone: 'UTC' });
  const canAnswer = x.t.items.some(i => i.key === MATCH && i.status !== 'closed') && p.answers?.ids && [...p.answers.ids.values()].includes(MATCH);
  s = applyReading(s, p, {
    answers: canAnswer ? verified(answerFromNotes, p.answers!.segments, { answers: [{ questionId: qid(p, MATCH), value: 'Buyer (Procurement)', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'The buyer does the three-way match' }] }) : { data: { answers: [] }, usage: null },
    notice: p.notice ? verified(discoveryQuestions, p.notice.segments, { questions: [{ segmentId: 'n:1', excerpt: 'when the buyer is away someone covers for them', pattern: 'who_handles', about: '', question: 'Who covers for the buyer when they are away, and how do they know?', whyItMatters: 'Someone must do the match every day.' }], wanted: [] }) : { data: { questions: [], wanted: [] }, usage: null },
  }, { model: m, at: at(call, 3), asked: [], list: x.list });
  // The raised question asked as a follow-up and not answered: kept open.
  s = addNote(s, { id: 'n2', at: at(call, 4), text: 'Checks are done in SAP every morning.' }) as CallState;
  const p2 = prepareReading(s, { model: m, list: x.list, triage: x.t, asked: [], timeZone: 'UTC' });
  s = applyReading(s, p2, { answers: { data: { answers: [] }, usage: null }, notice: { data: { questions: [], wanted: [] }, usage: null } }, { model: m, at: at(call, 5), asked: [], list: x.list });
  const follow = nextQuestion(s, x.list, x.t, at(call, 6));
  if (follow?.from === 'note') s = markAsked(s, follow, at(call, 6));
  if (x.list.some(i => i.card.key === SAP)) s = leaveWithName(s, SAP, 'Anil', at(call, 7));
  // Something new for a later call to record: the next question on its list left with someone else.
  if (alsoLeave) { const q = nextQuestion(s, x.list, x.t, at(call, 8)); if (q) s = leaveWithName(s, q.card.key, alsoLeave, at(call, 8)); }
  const end = prepareEnd(s, { model: m, list: x.list, triage: x.t });
  s = applyEnd(s, end, end.batches.map(() => ({ data: { answers: [] }, usage: { input: 500, output: 100 } })), { model: m, at: at(call, 30) });
  return { x, s, ...(await save(s, x, call, takenKeys)) };
}

/** An "Ask only" call: the first two questions on its list asked, the next left with Meera; no notes, no reading. */
async function askOnlyCall(m: ProcessModel, call: 1 | 2, people: Attendee[], takenKeys: string[]) {
  const x = brief(m, people);
  let s = newCall({ processId: 'p-1', at: at(call, 0), attendees: people, minutes: 30, askOnly: true });
  const asked: string[] = [];
  for (let i = 0; i < 2; i++) { const q = nextQuestion(s, x.list, x.t, at(call, 1 + i))!; asked.push(q.card.question); s = markAsked(s, q, at(call, 1 + i)); }
  const third = nextQuestion(s, x.list, x.t, at(call, 5))!;
  s = { ...leaveWithName(s, third.card.key, 'Meera', at(call, 5)), endedAt: at(call, 30) } as CallState;
  return { x, s, asked, leftQuestion: third.card.question, ...(await save(s, x, call, takenKeys)) };
}

const PEOPLE: Attendee[] = [{ kind: 'business', name: 'Priya' }, { kind: 'it', name: 'Ravi' }];
const WITH_ANIL: Attendee[] = [{ kind: 'business', name: 'Priya' }, { kind: 'it', name: 'Anil' }];
const WITH_MEERA: Attendee[] = [{ kind: 'business', name: 'Meera' }, { kind: 'it', name: 'Ravi' }];

test('typed, then typed: nothing answered is asked again; what was left with Anil leads when he is on the call; what was kept open is on the list', async () => {
  const one = await typedCall(gold, 1, PEOPLE, []);
  assert.equal(one.keys[0], 'ans-1');
  // What the first call recorded.
  assert.deepEqual(one.after.steps.find(s => s.id === 's-match')!.roleIds, ['r-buyer'], 'the match answered');
  const kept = one.after.openQuestions.find(q => q.question.startsWith('Who covers for the buyer'))!;
  assert.equal(kept.status, 'open', 'kept open');
  assert.ok(one.after.openQuestions.some(q => q.status === 'deferred' && q.owner === 'Anil'), 'left with Anil');

  // The second call, with Anil on it.
  const two = brief(one.after, WITH_ANIL);
  assert.equal(two.list[0]!.card.key, SAP, 'what was left with Anil comes first');
  assert.equal(two.list[0]!.leftWith, 'Anil');
  assert.ok(everywhere(two.b).includes(kept.question), 'what was kept open is in the briefing');
  assert.ok(!two.list.some(i => answerKey(i.card, two.t) === MATCH), 'the answered match is not asked again');
  assert.ok(!everywhere(two.b).some(q => /Who does "Three-way match"\?/.test(q)), 'nor listed anywhere');
  // Run as a call: the panel never suggests the answered question, whatever is asked.
  let s = newCall({ processId: 'p-1', at: at(2, 0), attendees: WITH_ANIL, minutes: 30, askOnly: true });
  for (let i = 0; i < two.list.length; i++) {
    const q = nextQuestion(s, two.list, two.t, at(2, 1));
    if (!q) break;
    assert.notEqual(answerKey(q.card, two.t), MATCH);
    s = markAsked(s, q, at(2, 1));
  }

  // Without Anil, the question left with him is under "Not for this call", with his name.
  const withoutHim = brief(one.after, PEOPLE);
  assert.ok(!withoutHim.list.some(i => i.card.key === SAP));
  const elsewhere = withoutHim.b.elsewhere.flatMap(g => g.items);
  assert.ok(elsewhere.some(i => i.leftWith === 'Anil'), JSON.stringify(withoutHim.b.elsewhere));

  // The second call saved: History reads the two in the order they were held, each with its own notes.
  const second = await typedCall(one.after, 2, WITH_ANIL, ['ans-1'], 'Priya');
  assert.equal(second.keys[0], 'ans-2', 'its own notes, not the first call\'s key');
  const lines = [one.line, second.line].map(l => readCallSummary(l)!);
  assert.deepEqual(lines.map(l => l.date), ['12 December 2026', '13 December 2026']);
  assert.ok(lines[0]!.notes!.includes('09:00 to 09:30') && lines[1]!.notes!.includes('10:00 to 10:30'), JSON.stringify(lines));
  assert.equal(lines[1]!.answers, 0, 'the second call records no second answer to the match');
  // The same question noticed again in the second call's notes is not kept open a second time.
  assert.equal(second.after.openQuestions.filter(q => q.question.startsWith('Who covers for the buyer')).length, 1, JSON.stringify(second.review.keepOpen.map(k => k.question)));
});

test('typed, then "Ask only": the second asks nothing the first answered; History: two calls, in order, the second without notes', async () => {
  const one = await typedCall(gold, 1, PEOPLE, []);
  const two = await askOnlyCall(one.after, 2, WITH_ANIL, ['ans-1']);
  assert.ok(!two.asked.some(q => /Who does "Three-way match"\?/.test(q)), 'the answered match is not asked');
  assert.ok(!two.asked.includes(two.leftQuestion));
  assert.equal(two.keys.length, 0, 'an Ask only call keeps no notes');
  // What the first left with Anil was first on the list, and the second call asked it.
  assert.equal(two.x.list[0]!.card.key, SAP);
  const [a, b] = [readCallSummary(one.line)!, readCallSummary(two.line)!];
  assert.equal(a.date, '12 December 2026');
  assert.equal(b.date, '13 December 2026');
  assert.ok(a.notes, 'the typed call names its notes');
  assert.equal(b.notes, null);
  assert.ok(b.asked!.includes('10:00 to 10:30'), b.asked!);
  assert.equal(b.left, 1);
  assert.ok(two.after.openQuestions.some(q => q.status === 'deferred' && q.owner === 'Meera'));
  assert.ok(two.after.openQuestions.some(q => q.status === 'deferred' && q.owner === 'Anil'), 'asked again without an answer, it stays with Anil');
});

test('"Ask only", then typed: what the first left with Meera leads the second when she is on it; nothing is asked twice by its answer', async () => {
  const one = await askOnlyCall(gold, 1, PEOPLE, []);
  assert.ok(one.after.openQuestions.some(q => q.status === 'deferred' && q.owner === 'Meera'), 'left with Meera');
  const two = brief(one.after, WITH_MEERA);
  assert.equal(two.list[0]!.leftWith, 'Meera');
  assert.equal(two.list[0]!.card.question, one.leftQuestion);
  // The typed second call answers the match; a third briefing does not list it.
  const second = await typedCall(one.after, 2, WITH_MEERA, []);
  assert.equal(second.keys[0], 'ans-1', 'the first notes of the process, since the Ask only call kept none');
  assert.deepEqual(second.after.steps.find(s => s.id === 's-match')!.roleIds, ['r-buyer']);
  const three = brief(second.after, WITH_MEERA);
  assert.ok(!three.list.some(i => answerKey(i.card, three.t) === MATCH));
  assert.equal(three.list[0]!.leftWith, 'Meera', 'still with Meera until she answers');
  const [a, b] = [readCallSummary(one.line)!, readCallSummary(second.line)!];
  assert.deepEqual([a.date, b.date], ['12 December 2026', '13 December 2026']);
  assert.equal(a.notes, null);
  assert.ok(b.notes);
});

test('a finding for the owner: a second call that records nothing new keeps its notes, and History has no line for it', async () => {
  const one = await typedCall(gold, 1, PEOPLE, []);
  // The same call again, with Anil: the match already answered, the question already kept open, SAP already with him.
  const again = await typedCall(one.after, 2, WITH_ANIL, ['ans-1']);
  assert.equal(again.keys[0], 'ans-2', 'its notes are kept as a source');
  assert.equal(again.line, '', 'no edit, so no line under History\'s edits');
  assert.deepEqual(again.after, one.after);
});
