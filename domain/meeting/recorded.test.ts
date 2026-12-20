// The demo's recorded sample call (third chat, 20 December 2026): the recording plays through the product's own call
// rules against the demo's invoice sample, from the briefing to the review, with no AI call; it is refused on any
// other process and when one of its answers is not what the reading would send; and the demo's sample and its recorded
// Ask Avala answers stay exactly as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { triage as triageOf } from '../questions/triage.ts';
import { buildBriefing } from './briefing.ts';
import { nextQuestion } from './panel.ts';
import { buildReview } from './review.ts';
import { endRecording, playRecording, readRecording, recordingFits, RECORDING_WORDS, type Recording } from './recorded.ts';

const read = (f: string) => readFileSync(new URL(`../../public/demo-data/${f}`, import.meta.url));
const sample = JSON.parse(read('sample.json').toString('utf8'));
const raw = JSON.parse(read('sample-call.json').toString('utf8'));
const rec = readRecording(raw)!;
const proc = sample.processes[0] as { id: string; name: string };
const model = sample.revisions[0].model as ProcessModel;

const context = (o: { sources?: number; asksPurpose?: boolean } = {}) => {
  const assessment = assessProcess(model);
  const triage = triageOf(model, assessment);
  const b = buildBriefing({ model, assessment, asksPurpose: o.asksPurpose ?? true, attendees: rec.attendees, minutes: rec.minutes,
    arranged: { order: [], leftOut: [] }, own: [], sources: o.sources ?? 0, waitingInDiscovery: 0, triage });
  return { model, list: [...b.forCall, ...b.ifTime], triage, timeZone: 'Asia/Kolkata' };
};

test('the demo sample and its recorded Ask Avala answers are exactly as on next (5bd43647)', () => {
  const sha = (f: string) => createHash('sha256').update(read(f)).digest('hex');
  assert.equal(sha('sample.json'), 'f93a9f87011b09f3e47644529b242866bf839eec3d8378105d0df523193b1f6a');
  assert.equal(sha('ask-answers.json'), '1440148840e92f75222bc1239facca5b0a378020d26659cd80951e1b6b2762e6');
});

test('the recording is read, says it is made up, and fits the invoice sample only', () => {
  assert.ok(rec, 'the recording reads');
  assert.match(JSON.stringify(raw), /Made-up/);
  assert.ok(recordingFits(rec, proc));
  assert.ok(!recordingFits(rec, { id: proc.id, name: 'Employee onboarding' }));
  assert.ok(!recordingFits(rec, { id: '00000000-0000-4000-8000-000000000000', name: proc.name }));
  assert.equal(readRecording({ ...raw, kind: 'something-else' }), null);
  assert.equal(readRecording({ ...raw, steps: 'none' }), null);
  assert.equal(readRecording(null), null);
});

for (const o of [{ sources: 0, asksPurpose: true }, { sources: 5, asksPurpose: true }, { sources: 0, asksPurpose: false }]) {
  test(`the recording plays to the review with no AI call (sources ${o.sources}, purpose asked ${o.asksPurpose})`, () => {
    const ctx = context(o);
    const played = playRecording(rec, proc.id, ctx);
    assert.ok(!('refused' in played), 'refused' in played ? played.refused : '');
    const { frames } = played as Exclude<typeof played, { refused: string }>;
    assert.equal(frames.length, rec.steps.length);
    // Each note is kept in order, and the suggested question after each is the next one the recording asks.
    for (const [i, f] of frames.entries()) {
      assert.equal(f.s.notes.length, i + 1);
      assert.equal(f.s.use.calls, 0, 'nothing is counted as an AI call');
      assert.equal(f.s.use.tokens, 0);
      const sug = nextQuestion(f.s, ctx.list, ctx.triage, f.now);
      assert.ok(sug, `a question is suggested after note ${i + 1}`);
      const asked = rec.steps[i + 1]?.asked;
      if (asked) assert.ok(sug!.card.key === asked || sug!.card.question === asked, `after note ${i + 1}: ${sug!.card.question}`);
    }
    // After note 4 the question raised by the notes is the one suggested, with its own words.
    const raisedNext = nextQuestion(frames[3]!.s, ctx.list, ctx.triage, frames[3]!.now)!;
    assert.equal(raisedNext.card.question, 'Who looks at a variance while the buyer is on leave?');
    assert.equal(frames.at(-1)!.s.wanted.length, 1);

    const ended = endRecording(rec, frames.at(-1)!, ctx);
    assert.ok(!('refused' in ended), 'refused' in ended ? ended.refused : '');
    const review = buildReview((ended as { s: typeof frames[0]['s'] }).s, { ...ctx, recordNow: model });
    const ticked = review.answers.filter(a => a.ticked);
    assert.equal(ticked.length, 4, JSON.stringify(review.answers.map(a => [a.question, a.ticked])));
    assert.ok(ticked.some(a => /AP tracker/.test(a.record)));
    assert.ok(ticked.some(a => /AP Clerk/.test(a.record)));
    assert.ok(ticked.some(a => /SAP S\/4HANA/.test(a.record)));
    assert.ok(ticked.some(a => /category manager/.test(a.record)));
    assert.equal(review.choose.length, 2, 'the two conflicts are left for the reader to choose');
    assert.equal(review.wanted.length, 1);
  });
}

test('the recording is refused on another process, for an answer the reading would not send, and for a quote not in the note', () => {
  const ctx = context();
  assert.ok('refused' in playRecording(rec, '00000000-0000-4000-8000-000000000000', ctx));
  const bent = (f: (r: Recording) => void): Recording => { const r = structuredClone(rec); f(r); return r; };
  const badKey = bent(r => { r.steps[2]!.answers[0]!.question = 'gap:not_a_question'; });
  assert.match((playRecording(badKey, proc.id, ctx) as { refused: string }).refused, /3/);
  const badQuote = bent(r => { r.steps[0]!.answers[0]!.excerpt = 'words nobody wrote'; });
  assert.match((playRecording(badQuote, proc.id, ctx) as { refused: string }).refused, /1/);
  const outOfOrder = bent(r => { r.steps[1]!.note.afterSeconds = 10; });
  assert.ok('refused' in playRecording(outOfOrder, proc.id, ctx));
  const wrongAsk = bent(r => { r.steps[3]!.asked = 'conflict:k-01'; });
  assert.ok('refused' in playRecording(wrongAsk, proc.id, ctx));
});

test('the recording’s words say it is a recording and that nothing is saved', () => {
  assert.match(RECORDING_WORDS.banner, /^A recorded sample call\. Made-up/);
  assert.match(RECORDING_WORDS.banner, /not? .*read by the AI|Nothing here is read by the AI/);
  assert.match(RECORDING_WORDS.nothingSaved, /nothing is saved/);
});
