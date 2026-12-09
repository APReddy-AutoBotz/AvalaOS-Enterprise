import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerFromNotes, WHOLE_PROCESS_RULE } from './notes.ts';

// Tranche 3 of claude/ba-assistant-readiness-review-6-dec.md: the one instruction this block changes.
test('the task tells the AI that a whole-process question needs a note about the whole process', () => {
  const lines = answerFromNotes.instructions.split('\n');
  assert.equal(lines.filter(l => l === WHOLE_PROCESS_RULE).length, 1);
  // After the kinds, before the fields that follow them.
  assert.ok(lines.indexOf(WHOLE_PROCESS_RULE) > lines.findIndex(l => l.startsWith('- free:')));
  assert.ok(lines.indexOf(WHOLE_PROCESS_RULE) < lines.findIndex(l => l.startsWith('interface:')));
  assert.match(WHOLE_PROCESS_RULE, /who owns one task is not who owns the process/);
});

test('nothing else in the task changes: its id, schema and limits are as before', () => {
  assert.equal(answerFromNotes.id, 'answerFromNotes');
  assert.equal(answerFromNotes.reasoningEffort, 'medium');
  assert.equal(answerFromNotes.maxOutputTokens, 8000);
  assert.deepEqual(answerFromNotes.verifyArrays, ['answers']);
  assert.equal(answerFromNotes.instructions.split('\n').length, 12, 'one line more than the 11 before it');
});
