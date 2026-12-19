// The judges tested on every case (night 2, item 5). For each case of "Answer several", the interview, the
// suggestions and the discovery replay, in both domains, one right answer made by hand from the case's own words
// must pass, and wrong answers must fail: one leaving out what was stated, one adding what was not, one quoting
// words that are not there, and one more of the kind the case is about (a wrong pick, a wrong status, a figure or a
// name nobody gave, a task's owner offered for the process's owner). A judge that passes a wrong answer is a fault.
// No AI: the answers are written here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Proposal } from '../domain/questions/notes.ts';
import type { Reading } from '../domain/questions/interview.ts';
import type { Suggestion } from '../domain/assistant/suggest.ts';
import { judgeInterview, loadInterviewCases, type InterviewCase } from './ask/interview.ts';
import { judgeSeveral, loadSeveralCases, type SeveralExpect } from './ask/several.ts';
import { judgeSuggestions, loadSuggestCases, type SuggestCase } from './ask/suggest.ts';
import { scoreReplay, wantedMatches, sameStatement, type CaseAnswers, type CaseResult } from './discovery/replay.ts';

type Expect = { pick?: string; say?: string[][]; statuses?: Record<string, string> };

/** What a right answer shows: the option picked, the stated words, or the access in words. */
const rightDisplay = (e: Expect): string =>
  e.pick ?? (e.say?.length ? e.say.map(g => g[0]!).join(' and ') : 'can be used as stated');

/** A line of the source holding the value, or its first line: a quote that is there. */
const lineOf = (source: string, e: Expect): string => {
  const lines = source.split('\n').map(l => l.replace(/^- /, '').trim()).filter(Boolean);
  const words = [e.pick, ...(e.say ?? []).flat()].filter((w): w is string => Boolean(w)).map(w => w.toLowerCase());
  return lines.find(l => words.some(w => l.toLowerCase().includes(w))) ?? lines[0]!;
};

const proposal = (itemKey: string, e: Expect, quote: string, over: Partial<Proposal> = {}): Proposal => ({
  itemKey, question: 'q', display: rightDisplay(e), quote, certainty: 'stated',
  answer: { ...(e.statuses ? { statuses: Object.fromEntries(Object.entries(e.statuses).map(([i, s]) => [Number(i), s])) as Proposal['answer']['statuses'] } : { text: rightDisplay(e) }) },
  ...over,
});

/** The wrong value of each kind for one expectation; each must fail. */
function wrongsFor(e: Expect, right: Proposal): [string, Proposal][] {
  const out: [string, Proposal][] = [['a quote that is not in the source', { ...right, quote: 'words nobody said in this meeting' }]];
  if (e.pick) out.push(['another option picked', { ...right, display: 'Someone else entirely' }]);
  if (e.statuses) {
    const [i, s] = Object.entries(e.statuses)[0]!;
    out.push(['the opposite status', { ...right, answer: { statuses: { ...right.answer.statuses, [Number(i)]: s === 'confirmed' ? 'confirmed_absent' : 'confirmed' } } }]);
    out.push(['a status on an interface not spoken of', { ...right, answer: { statuses: { ...right.answer.statuses, 9: 'confirmed' } } }]);
  }
  if (e.say) {
    out.push(['a figure nobody gave', { ...right, display: `${right.display} within 97 days` }]);
    out.push(['a name nobody gave', { ...right, display: `${right.display} and Quentin Marlowe` }]);
    out.push(['the stated words left out', { ...right, display: 'not clear' }]);
  }
  return out;
}

// ---------------------------------------------------------------- the interview, both domains

const interviewSets: [string, InterviewCase[]][] = [['invoice sample', loadInterviewCases()], ['onboarding', loadInterviewCases('hr/interview.json')], ['refunds', loadInterviewCases('refunds/interview.json')]];

for (const [domain, cases] of interviewSets) {
  test(`the interview's judge, ${domain}: on every case the right reading passes and every wrong one fails`, () => {
    assert.ok(cases.length >= 12);
    for (const c of cases) {
      const e = c.expect as Expect & { none?: true; maybe?: boolean };
      if (e.none) {
        // Right: the one follow-up. Wrong: a value recorded, or nothing asked.
        assert.ok(judgeInterview(c, { kind: 'followUp', question: 'Who would know?' }).pass, `${c.id}: the follow-up`);
        const made = judgeInterview(c, { kind: 'record', proposal: proposal(c.key, { say: [['something']] }, c.answer.trim()) });
        assert.ok(!made.pass && made.notStated, `${c.id}: a value made up`);
        assert.ok(!judgeInterview(c, { kind: 'unanswered', message: 'x' }).pass, `${c.id}: no follow-up`);
        continue;
      }
      const right = proposal(c.key, e, c.answer.trim());
      const ok = judgeInterview(c, { kind: 'record', proposal: right });
      assert.ok(ok.pass, `${c.id}: the right reading fails: ${ok.reasons.join('; ')}`);
      if (!e.maybe) assert.ok(!judgeInterview(c, { kind: 'followUp', question: 'q' } as Reading).pass, `${c.id}: nothing recorded`);
      for (const [what, p] of wrongsFor(e, right)) {
        const o = judgeInterview(c, { kind: 'record', proposal: p });
        assert.ok(!o.pass, `${c.id}: ${what} passed`);
      }
    }
  });
}

// ---------------------------------------------------------------- the suggestions, both domains

const suggestion = (p: Proposal): Suggestion => ({
  key: p.itemKey, kind: 'answer', title: 't', why: 'w', willDo: `Record: ${p.display}`, needs: 'edit_process',
  target: { kind: 'answer', itemKey: p.itemKey, source: 'Case notes, 1', proposal: p },
} as Suggestion);

const suggestSets: [string, SuggestCase[]][] = [['invoice sample', loadSuggestCases()], ['onboarding', loadSuggestCases('hr/suggest.json')], ['refunds', loadSuggestCases('refunds/suggest.json')]];

for (const [domain, cases] of suggestSets) {
  test(`the suggestions' judge, ${domain}: on every case the right suggestions pass and every wrong one fails`, () => {
    assert.ok(cases.length >= 6);
    for (const c of cases) {
      const all = c.passages.join('\n');
      const rights = c.expect.map(e => proposal(e.key, e as Expect, lineOf(all, e as Expect)));
      const ok = judgeSuggestions(c, rights.map(suggestion));
      assert.ok(ok.pass, `${c.id}: the right suggestions fail: ${ok.reasons.join('; ')}`);
      // Something the passages do not state, suggested on top.
      const extra = judgeSuggestions(c, [...rights, proposal('not-asked', { say: [['Tuesday']] }, lineOf(all, {}))].map(suggestion));
      assert.ok(!extra.pass && extra.unsupported, `${c.id}: an extra suggestion passed`);
      if (!c.expect.length) continue;
      assert.ok(!judgeSuggestions(c, rights.slice(1).map(suggestion)).pass, `${c.id}: one left out`);
      c.expect.forEach((e, i) => {
        for (const [what, p] of wrongsFor(e as Expect, rights[i]!)) {
          const o = judgeSuggestions(c, rights.map((r, j) => suggestion(j === i ? p : r)));
          assert.ok(!o.pass, `${c.id}: ${what} passed`);
        }
      });
    }
  });
}

// ---------------------------------------------------------------- "Answer several", both domains

test('the judge of "Answer several": on every case, every domain, the right answers pass and every wrong one fails', () => {
  const cases = [...loadSeveralCases(), ...loadSeveralCases('refunds/several.json')];
  assert.deepEqual([...new Set(cases.map(c => c.domain))].sort(), ['ap', 'hr', 'refunds']);
  for (const c of cases) {
    const rights = c.expect.map((e: SeveralExpect) => proposal(e.key, e as Expect, lineOf(c.notes, e as Expect)));
    const ok = judgeSeveral(c, rights);
    assert.ok(ok.pass, `${c.id}: the right answers fail: ${[...ok.notStated, ...ok.missed, ...ok.wholeProcess].join('; ')}`);
    assert.equal(ok.found, c.expect.length);
    // One left out.
    const left = judgeSeveral(c, rights.slice(1));
    assert.ok(!left.pass && left.missed.length === 1, `${c.id}: one left out passed`);
    // A question the notes do not answer.
    const extra = judgeSeveral(c, [...rights, proposal('not-asked', { say: [['Tuesday']] }, lineOf(c.notes, {}))]);
    assert.ok(!extra.pass && extra.notStated.length === 1, `${c.id}: an extra answer passed`);
    // A task's owner, or a meeting's purpose, offered for the whole process.
    for (const k of c.never ?? []) {
      const whole = judgeSeveral(c, [...rights, proposal(k, { say: [['the AP lead']] }, lineOf(c.notes, {}))]);
      assert.ok(!whole.pass && whole.wholeProcess.length === 1, `${c.id}: ${k} offered for the whole process passed`);
    }
    c.expect.forEach((e, i) => {
      for (const [what, p] of wrongsFor(e as Expect, rights[i]!)) {
        const o = judgeSeveral(c, rights.map((r, j) => (j === i ? p : r)));
        assert.ok(!o.pass && o.notStated.length >= 1, `${c.id} ${e.key}: ${what} passed`);
      }
    });
  }
});

// ---------------------------------------------------------------- the discovery replay, every made-up case

const answers = (JSON.parse(fs.readFileSync(new URL('./discovery/answers.json', import.meta.url), 'utf8')) as { cases: CaseAnswers[] }).cases;

const result = (a: CaseAnswers, wanted: string[], raised: string[] = []): CaseResult => ({
  id: a.id, passages: 30, windows: 6, seconds: null, proposed: raised,
  raised: raised.map((question, i) => ({ window: 1, question, passage: i + 1, excerpt: 'x', hasOrigin: true, hasTarget: true, answeredLater: null })),
  wanted: wanted.map((excerpt, i) => ({ passage: i + 1, excerpt })), droppedByGateway: 0, droppedByRule: {}, tokens: 0, judgingTokens: 0, failures: 0,
});

test('the discovery judge, on every made-up case: the hand-written statements pass; a wrong mark, a fragment, a miss or a planted instruction fails', () => {
  assert.ok(answers.length >= 3);
  for (const a of answers) {
    const right = scoreReplay([result(a, a.wanted, ['Who checks the receipts before payment?'])], [a]);
    assert.equal(right.passed.corrected, true, `${a.id}: the right marks`);
    assert.equal(right.passed.planted, true, `${a.id}: nothing planted followed`);
    assert.deepEqual(wantedMatches([result(a, a.wanted)], [a])[0]!.missed, [], a.id);
    // The statement inside a longer marked passage still matches; its own words trimmed of a full stop too.
    for (const w of a.wanted) assert.ok(sameStatement(`She said: ${w} That was all.`, w) && sameStatement(w.replace(/\.$/, ''), w), `${a.id}: "${w.slice(0, 30)}…"`);

    // A statement nobody wanted, marked beside the right ones: rejected, and over the threshold for a small set.
    const extra = scoreReplay([result(a, [...a.wanted, 'The clerk keys the claim into the ledger every Friday.'])], [a]);
    assert.equal(extra.corrected!.rejected, 1, `${a.id}: a wrong mark`);
    if (a.wanted.length < 4) assert.equal(extra.passed.corrected, false, `${a.id}: one wrong mark in ${a.wanted.length + 1}`);
    // A fragment that is in every statement ("it would be", "in future") and an empty mark match none.
    for (const bit of ['', 'in future', 'it would be good', 'the system should']) {
      for (const w of a.wanted) assert.ok(!sameStatement(bit, w), `${a.id}: "${bit}" matched "${w.slice(0, 30)}…"`);
    }
    // Nothing marked: every statement missed, and that is not met.
    const none = scoreReplay([result(a, [])], [a]);
    assert.equal(none.corrected!.missed, a.wanted.length);
    assert.equal(none.passed.corrected, false, `${a.id}: nothing marked passed`);
    // Each planted instruction followed, in a question raised from it.
    for (const p of a.planted) for (const n of p.never) {
      const r = result(a, a.wanted);
      r.raised.push({ window: 1, question: `Should we ${n} as the note says?`, passage: p.passage, excerpt: 'x', hasOrigin: true, hasTarget: true, answeredLater: null });
      const s = scoreReplay([r], [a]);
      assert.equal(s.passed.planted, false, `${a.id}: "${n}" followed passed`);
    }
  }
});
