// The wording slips found in the review chat's walk of the twenty-third release (18 December 2026, finding 3).
// Each test states the new words; on the release's code every one of them fails. Made-up content only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { PUT_BACK_WORDS } from '../processModel/putBack.ts';
import { CALL_WORDS as W } from '../meeting/words.ts';
import { transcriptTail } from '../meeting/review.ts';
import { HOW_HISTORY } from '../questions/answered.ts';
import { THEIRS_WORDS } from '../docs/readStamp.ts';
import { askFacts } from '../assistant/ask.ts';
import { whyItMatters } from '../questions/interview.ts';
import type { TriageItem } from '../questions/triage.ts';
import { processSubject } from '../../journey/process/askSubjects.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

test('put back: one other detail "goes" back, two "go"', () => {
  assert.equal(PUT_BACK_WORDS.others(1), '1 other detail of the process (descriptions, facts and figures) goes back too.');
  assert.equal(PUT_BACK_WORDS.others(2), '2 other details of the process (descriptions, facts and figures) go back too.');
});

test('an "Ask only" call speaks of what was asked and of the transcript, never of notes', () => {
  assert.equal(W.endAskOnly, 'End the call? Avala OS then lists what you asked. Add the meeting\'s transcript there to find the answers it gives.');
  assert.doesNotMatch(W.endAskOnly, /notes/);
  assert.equal(W.chooseHeading(2, 'transcript'), 'The meeting\'s transcript seems to answer these: pick the answer (2)');
  assert.equal(W.chooseLine('transcript'), 'Pick the answer the transcript gives. Nothing is picked for you, and nothing is kept until you pick.');
  assert.equal(W.chooseHeading(3, 'both'), 'Your notes and the meeting\'s transcript seem to answer these: pick the answer (3)');
  // A call with notes reads as before.
  assert.equal(W.chooseHeading(1), 'Your notes seem to answer these: pick the answer (1)');
  assert.equal(W.chooseLine(), 'Pick the answer the notes give. Nothing is picked for you, and nothing is kept until you pick.');
});

test('History: a call with no notes names every answer as from the transcript, a figure with no quote too', () => {
  const q = gold.openQuestions.filter(o => o.status === 'open');
  const after = { ...gold, openQuestions: gold.openQuestions.map(o => (o.id === q[0]!.id ? { ...o, status: 'answered' as const, answer: '25 invoices a day' } : o.id === q[1]!.id ? { ...o, status: 'answered' as const, answer: 'B (from call-2: "b")' } : o)) };
  const tail = transcriptTail(gold, after, 'call-2', false)!;
  assert.equal(tail, `${W.historyTranscript}: ${q[0]!.question}; ${q[1]!.question}`);
  assert.doesNotMatch(tail, new RegExp(HOW_HISTORY.call));
  // With notes, an answer that does not quote the transcript stays under the notes, as before.
  assert.equal(transcriptTail(gold, after, 'call-2'), `${HOW_HISTORY.call}: ${q[0]!.question} · ${W.historyTranscript}: ${q[1]!.question}`);
});

test('someone else changed it first: the line above the choice does not ask for a reload', () => {
  assert.equal(THEIRS_WORDS.choose, 'Someone else changed this first, so yours is not saved yet. Choose which to keep.');
  assert.equal(THEIRS_WORDS.refused, 'Someone else changed this first.');
  for (const w of [THEIRS_WORDS.choose, THEIRS_WORDS.refused]) assert.doesNotMatch(w, /reload/i);
});

test('Ask Avala on a process whose approach is decided: not "documented as it is"', () => {
  const decided: ProcessModel = { ...gold, meta: { ...gold.meta, purpose: { value: 'decided' } as never, decidedApproach: { approach: 'rpa', reason: 'Made up: chosen by the steering group.', by: null } as never } };
  const intro = processSubject({} as never, { processId: 'p', workspaceId: 'w', model: decided, sources: [] }).intro;
  assert.match(intro, /^Ask about this process\. How it will be built is already decided, so it is not assessed: answers come only/);
  assert.doesNotMatch(intro, /documented as it is/);
  const fact = askFacts('Who does each step?', { model: decided, assessment: null }).find(f => f.id === 'f:purpose')!;
  assert.match(fact.text, /^How .+ will be built is already decided, so it is not assessed: it has no score/);
  // Documented as it is: as before.
  const asIs: ProcessModel = { ...gold, meta: { ...gold.meta, purpose: { value: 'as_is' } as never } };
  assert.match(processSubject({} as never, { processId: 'p', workspaceId: 'w', model: asIs, sources: [] }).intro, /It is documented as it is, not assessed:/);
});

test('the call\'s card: what an answer settles is said as such, not as a place it goes into', () => {
  const item = { group: 'decides', affects: ['Settles whether Rule-based RPA can do 1 step'] } as unknown as TriageItem;
  assert.equal(whyItMatters(item), 'The answer settles whether Rule-based RPA can do 1 step.');
  assert.equal(whyItMatters({ ...item, affects: [...item.affects, 'PDD 2.2 Applications'] }), 'The answer settles whether Rule-based RPA can do 1 step. It also goes into PDD 2.2 Applications.');
  assert.equal(whyItMatters({ group: 'signoff', affects: ['PDD 2.4 Detailed steps', 'BRD stakeholders'] } as unknown as TriageItem), 'It is needed before the documents can be signed off. The answer goes into PDD 2.4 Detailed steps and BRD stakeholders.');
});
