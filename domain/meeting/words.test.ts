// The call's words that are read back as well as written (overnight plan, round 2, item 9): History's line, the notes'
// title, the facts kept with the notes, a call's minutes and the next month's name. What is written is read back the
// same; anything else is not read as one of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callFacts, callMinutes, callNotesTitle, callSourceFacts, callSummary, clock, day, nextMonthName, readCallNotesTitle, readCallSourceFacts, readCallSummary, CALL_WORDS } from './words.ts';

test('a time and a day on the analyst\'s clock', () => {
  assert.equal(clock('2026-12-10T08:05:00Z', 'UTC'), '08:05');
  assert.equal(clock('2026-12-10T08:05:00Z', 'Asia/Kolkata'), '13:35');
  assert.equal(day('2026-12-10T20:00:00Z', 'UTC'), '10 December 2026');
  assert.equal(day('2026-12-10T20:00:00Z', 'Asia/Kolkata'), '11 December 2026', 'past midnight on that clock');
});

test('History\'s line for a call is read back as written, with or without its facts and its notes', () => {
  const cases = [
    { date: '10 December 2026', c: { answers: 1, kept: 0, left: 0 }, about: {} },
    { date: '10 December 2026', c: { answers: 3, kept: 2, left: 1, wanted: 2 }, about: { facts: callFacts(45, ['business', 'it', 'it']), notes: 'Call notes by Rao, Ana, 10 December 2026, 09:00 to 09:40' } },
    { date: '1 January 2027', c: { answers: 0, kept: 1, left: 0, wanted: 1 }, about: { notes: 'Call notes, 1 January 2027, 23:50 to 00:20' } },
  ];
  for (const k of cases) {
    const line = callSummary(k.date, k.c, k.about);
    assert.deepEqual(readCallSummary(line), { date: k.date, facts: k.about.facts ?? null, answers: k.c.answers, kept: k.c.kept, left: k.c.left, wanted: k.c.wanted ?? 0, notes: k.about.notes ?? null });
    // Since #323 the questions answered may follow it.
    assert.equal(readCallSummary(`${line} · Answered from call notes: Who owns it?`)?.answers, k.c.answers);
  }
  assert.equal(callSummary('2 December 2026', { answers: 1, kept: 1, left: 0 }), 'Call of 2 December 2026: 1 answer, 1 question kept open, 0 left with someone');
  for (const other of ['Edited the steps', 'Call of the wild', 'Call of 2 December 2026: many answers']) assert.equal(readCallSummary(other), null, other);
});

test('the notes\' title is read back from the right, so a name may hold a comma; no name, and it names no one', () => {
  const when = { day: '10 December 2026', start: '23:50', end: '00:20' };
  assert.equal(callNotesTitle('Rao, Ana', when), 'Call notes by Rao, Ana, 10 December 2026, 23:50 to 00:20');
  assert.deepEqual(readCallNotesTitle(callNotesTitle('Rao, Ana', when)), { by: 'Rao, Ana', ...when });
  assert.deepEqual(readCallNotesTitle(callNotesTitle('', when)), { by: null, ...when });
  for (const other of ['Discovery call', 'Call notes', 'Call notes by Ana, 10 December 2026', 'Answers from Ana, 10 December 2026']) assert.equal(readCallNotesTitle(other), null, other);
});

test('a call\'s minutes on one clock, past midnight on the next day', () => {
  assert.equal(callMinutes('14:05', '14:40'), 35);
  assert.equal(callMinutes('23:50', '00:20'), 30);
  assert.equal(callMinutes('09:00', '09:00'), 0);
});

test('the call\'s facts count the kinds of people, never their names, and are read back from the notes', () => {
  assert.equal(callFacts(30, []), '30 minutes planned');
  assert.equal(callFacts(30, ['business']), '30 minutes planned, with Process owner or SME');
  assert.equal(callFacts(60, ['business', 'it', 'finance', 'it']), '60 minutes planned, with Process owner or SME, IT or application owner (2) and Finance or controls');
  for (const nothing of [true, false]) assert.deepEqual(readCallSourceFacts(callSourceFacts(callFacts(45, ['it']), nothing)), { facts: '45 minutes planned, with IT or application owner', nothingRecorded: nothing });
});

test('the next month\'s name, across the year\'s end', () => {
  assert.equal(nextMonthName('2026-12-10T08:00:00Z'), 'January');
  assert.equal(nextMonthName('2026-01-31T23:00:00Z'), 'February');
  assert.equal(CALL_WORDS.allowanceUsed('January'), `This workspace has used its AI allowance for the month, so Avala OS cannot read your notes until it starts again on 1 January. Your notes are kept for the end of the call.`);
});
