// The answerFromNotes task's instructions (calls' readiness plan, section 4; tranche 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerFromNotes, WHOLE_PROCESS_LINE } from './notes.ts';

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
