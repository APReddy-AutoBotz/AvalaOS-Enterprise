// "Answer several from notes" on a fact to pick (a decided step's fact, package 9). Found by the walk from an answer to
// the documents (13 December 2026): a finding for such a question was proposed as words, which a choice cannot record,
// so it showed ticked and was never saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { decideApproach } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from './triage.ts';
import { buildAnswer } from './answer.ts';
import { answerFromNotes, notesSegments, proposalsFrom, WHOLE_PROCESS_LINE, type NoteFinding } from './notes.ts';

const decided = (): ProcessModel => decideApproach(
  JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8')) as ProcessModel,
  { approach: 'rpa', reason: 'Made-up: one RPA platform', by: null, at: '2026-12-13T00:00:00.000Z' },
).model;

const finding = (questionId: string, value: string): NoteFinding =>
  ({ questionId, value, interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: `Made-up note: ${value}.` });

test('a fact to pick lists its answers on its card, and a finding naming one is saved as that pick', () => {
  const m = decided();
  const items = triage(m, assessProcess(m)).items.filter(i => i.kind === 'choice');
  assert.ok(items.length, 'a decided process asks a step\'s fact by a choice');
  const { segments, ids } = notesSegments(m, items, 'Made-up notes.');
  for (const [i, it] of items.entries()) {
    assert.match(segments[i]!.text, new RegExp(`Choices: ${it.choices!.map(([, l]) => l).join('; ')}`));
  }
  const it = items[0]!;
  const [value, label] = it.choices![0]!;
  // By its words, in any case, and by its value.
  for (const said of [label, label.toUpperCase(), value]) {
    const [p] = proposalsFrom(m, items, ids, [finding('q:1', said)]);
    assert.deepEqual([p?.display, p?.answer], [label, { pick: value }], said);
    const answered = buildAnswer(it, m, p!.answer)!.op(m).model;
    assert.equal(triage(answered, assessProcess(answered)).items.some(x => x.key === it.key), false, 'saved, so not asked again');
  }
});

test('words that name none of a fact\'s answers are not proposed for it', () => {
  const m = decided();
  const items = triage(m, assessProcess(m)).items.filter(i => i.kind === 'choice');
  const { ids } = notesSegments(m, items, 'Made-up notes.');
  assert.deepEqual(proposalsFrom(m, items, ids, [finding('q:1', 'It depends on the supplier'), finding('q:1', '')]), []);
});

// The answerFromNotes task's instructions (calls' readiness plan, section 4; tranche 3, #333).
test('the whole-process line is in the instructions once, after the kinds of answer and before the fields that follow', () => {
  const lines = answerFromNotes.instructions.split('\n');
  assert.equal(lines.filter(l => l === WHOLE_PROCESS_LINE).length, 1);
  const at = lines.indexOf(WHOLE_PROCESS_LINE);
  assert.ok(lines[at - 1]!.startsWith('- free:'), 'after the last kind');
  assert.ok(lines[at + 1]!.startsWith('interface:'), 'before the fields');
});

test('the line names both whole-process questions and says a task\'s owner is not the process\'s', () => {
  assert.match(WHOLE_PROCESS_LINE, /who owns it, what it is for/);
  assert.match(WHOLE_PROCESS_LINE, /who owns one task is not who owns the process/);
});

test('nothing else in the instructions changed: the same lines as before, with this one added', () => {
  const lines = answerFromNotes.instructions.split('\n').filter(l => l !== WHOLE_PROCESS_LINE);
  assert.equal(lines.length, 11);
  assert.equal(lines[0]!.slice(0, 40), 'Segments whose id starts with "q:" are o');
  assert.equal(lines.at(-1), 'certainty: "stated" when the notes say it outright, "inferred" when it clearly follows.');
});
