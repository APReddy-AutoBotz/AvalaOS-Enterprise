// The scorer reads a hyphen as a space when it looks for an expected question (22 December 2026,
// claude/after-release-checks-27-22-dec.md): the second ap-invoice check after release 27 asked "Where is the
// authoritative department-head mapping maintained…" and was scored as not asking about the "department head" mapping.
// On every stored check (domain/extract/fixtures/stored-expected-questions.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CASES } from './corpus/cases.ts';
import { DEFAULT_TARGETS, questionsFound } from './scorer.ts';

interface Stored { run: string; case: keyof typeof CASES; date: string; storedRecall: number; listed: number; questions: { question: string; whyItMatters: string | null }[] }
const RUNS: Stored[] = JSON.parse(fs.readFileSync(new URL('../domain/extract/fixtures/stored-expected-questions.json', import.meta.url), 'utf8')).runs;
const expected = (id: Stored['case']): { id: string; question: string; matchKeywords?: string[] }[] =>
  JSON.parse(fs.readFileSync(new URL(`./corpus/${CASES[id]!.dir}/expected.model.json`, import.meta.url), 'utf8')).openQuestions;

test('every stored check: three gain the department head question, none loses one, every other recall is as stored', () => {
  assert.equal(RUNS.length, 43);
  const changed: unknown[] = [];
  for (const r of RUNS) {
    const gold = expected(r.case);
    const { found } = questionsFound(r.questions, gold);
    // As the scorer read them before: the words as they are.
    const before = gold.filter(q => r.questions.some(x => q.matchKeywords!.every(k => `${x.question} ${x.whyItMatters ?? ''}`.toLowerCase().includes(k.toLowerCase())))).map(q => q.id);
    assert.equal(before.length / gold.length, r.storedRecall, `${r.run}: the fixture gives the stored recall`);
    assert.deepEqual(before.filter(id => !found.includes(id)), [], `${r.run}: nothing lost`);
    const gained = found.filter(id => !before.includes(id));
    if (gained.length) changed.push([r.run, r.date, r.storedRecall, found.length / gold.length, gained]);
  }
  assert.deepEqual(changed, [
    ['c2f1fb99', '2026-11-27', 0.8, 0.9, ['q-dept-head']],
    ['0b6c4dbc', '2026-12-19', 0.9, 1, ['q-dept-head']],
    ['f4ed254a', '2026-12-22', 0.7, 0.8, ['q-dept-head']],
  ]);
});

test('with it, every stored check meets the open question target', () => {
  for (const r of RUNS) assert.ok(questionsFound(r.questions, expected(r.case)).found.length / expected(r.case).length >= DEFAULT_TARGETS.openQuestionRecall, r.run);
});

test('a hyphen counts as a space on both sides, and nothing else is joined or split', () => {
  const head = [{ id: 'q', question: '', matchKeywords: ['department head'] }];
  const found = (question: string, gold = head) => questionsFound([{ question }], gold).found.length === 1;
  for (const yes of ['Where is the department-head mapping?', 'Where is the Department\u2011Head mapping?', 'Where is the department head mapping?']) assert.ok(found(yes), yes);
  for (const no of ['Where is the departmenthead mapping?', 'Which department is the head office?', 'Where is the head of department listed?']) assert.ok(!found(no), no);
  // The keyword's own hyphen too: "non-po" finds "non PO" and "non-PO".
  const nonPo = [{ id: 'q', question: '', matchKeywords: ['non-po', 'handle'] }];
  assert.ok(found('How long does a non-PO invoice take to handle?', nonPo));
  assert.ok(found('How long does a non PO invoice take to handle?', nonPo));
  assert.ok(!found('How long does a PO invoice take to handle?', nonPo));
});
