// The call's two lines that the evidence pack's "Calls" reads back (readiness plan 3.3; review chat, 7 December 2026):
// History's line for its Save and the notes' title. Each is written and read by one pair of functions, so words meant
// for people can be read as data; these round trips keep the pair in step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callFacts, callMinutes, callNotesTitle, callSummary, readCallNotesTitle, readCallSummary } from './words.ts';
import { historyLine } from '../questions/answered.ts';

const TITLE = 'Call notes by Rao, Ana "AP", 2 December 2026, 14:05 to 14:40';

test('History\'s line for a call reads back what it wrote, with and without what came later', () => {
  const facts = callFacts(30, ['business', 'it', 'it']);
  const line = callSummary('2 December 2026', { answers: 3, kept: 2, left: 1, wanted: 1 }, { notes: TITLE, facts });
  const want = { date: '2 December 2026', facts, answers: 3, kept: 2, left: 1, wanted: 1, notes: TITLE };
  assert.deepEqual(readCallSummary(line), want);
  // Since #323 the questions answered follow it: the title is found inside the line, not at its end.
  const after = historyLine(line, ['Who owns this process as a whole?', 'What is the figure for "Invoices a month"?'], 'call');
  assert.ok(after.startsWith(`${line} · `));
  assert.deepEqual(readCallSummary(after), want);
  // Many questions, cut at 500 characters after the title: the call's part still reads.
  const long = historyLine(line, Array.from({ length: 6 }, (_, i) => `${'A long question about the process '.repeat(3)}${i}?`), 'call');
  assert.ok(long.length <= 500);
  assert.deepEqual(readCallSummary(long), want);
});

test('a call\'s line of every shape it has had reads back', () => {
  assert.deepEqual(readCallSummary(callSummary('1 December 2026', { answers: 1, kept: 1, left: 0 })),
    { date: '1 December 2026', facts: null, answers: 1, kept: 1, left: 0, wanted: 0, notes: null });
  assert.deepEqual(readCallSummary(callSummary('1 December 2026', { answers: 0, kept: 4, left: 2 }, { notes: 'Call notes, 1 December 2026, 09:00 to 09:30' })),
    { date: '1 December 2026', facts: null, answers: 0, kept: 4, left: 2, wanted: 0, notes: 'Call notes, 1 December 2026, 09:00 to 09:30' });
  // Other lines are not a call's.
  for (const other of ['Answered: Who owns this process as a whole?', 'Answered from call notes: Who owns it?', 'Call of the wild', `Call of 2 December 2026: 3 answers, 2 questions kept open, 1 left with someone. Notes kept as "${TITLE.slice(0, 20)}`]) {
    assert.equal(readCallSummary(other), null, other);
  }
});

test('the notes\' title reads back from the right, so a name may hold a comma; no name, no one', () => {
  const when = { day: '2 December 2026', start: '14:05', end: '14:40' };
  assert.equal(callNotesTitle('Rao, Ana "AP"', when), TITLE);
  assert.deepEqual(readCallNotesTitle(TITLE), { by: 'Rao, Ana "AP"', ...when });
  assert.deepEqual(readCallNotesTitle(callNotesTitle('', when)), { by: null, ...when });
  assert.equal(readCallNotesTitle('Answers from Priya, 2 December 2026'), null);
  assert.equal(readCallNotesTitle('Call notes.docx'), null);
});

test('a call\'s length on the saver\'s clock, past midnight too', () => {
  assert.equal(callMinutes('14:05', '14:40'), 35);
  assert.equal(callMinutes('23:50', '00:20'), 30);
  assert.equal(callMinutes('09:00', '09:00'), 0);
});
