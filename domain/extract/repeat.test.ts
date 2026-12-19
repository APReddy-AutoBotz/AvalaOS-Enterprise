// The same question is stored once after a reading (night of 10 December 2026, second chat, block 3), measured on the
// facts merge's questions of the 15 stored extraction checks of the made-up sample (fixtures/stored-questions.json):
// read only, no AI call. What it shows: the rule finds no repeat there, and the looser likeness it replaced left out
// three questions that were different. The rise from 16 to 22 questions before the reading split to 20 to 30 after it
// is not repeated questions.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nameSimilarity, repeatOf } from './assemble.ts';
import type { ElementTarget } from '../processModel/types.ts';

const RUNS: { run: string; questions: string[] }[] = JSON.parse(fs.readFileSync(new URL('./fixtures/stored-questions.json', import.meta.url), 'utf8')).runs;
const META: ElementTarget = { kind: 'meta' };

function storeOnce(questions: string[]) {
  const kept: { target: ElementTarget; question: string }[] = [];
  const left: string[] = [];
  for (const q of questions) { if (repeatOf(kept, META, q) === null) kept.push({ target: META, question: q }); else left.push(q); }
  return { kept: kept.length, left };
}

test('on the 15 stored checks of the sample, the rule leaves out no question; the old likeness left out three different ones', () => {
  assert.equal(RUNS.length, 15);
  assert.equal(RUNS.reduce((n, r) => n + r.questions.length, 0), 379);
  const oldLeft: [string, string][] = [];
  for (const r of RUNS) {
    assert.deepEqual(storeOnce(r.questions).left, [], r.run);
    const kept: string[] = [];
    for (const q of r.questions) { const hit = kept.find(k => nameSimilarity(k, q) >= 0.8); if (hit) oldLeft.push([q, hit]); else kept.push(q); }
  }
  // Each of these is a question of its own: assembly used to drop it.
  assert.deepEqual(oldLeft.map(([q]) => q).sort(), [
    'What is the next review date of SOP-FIN-AP-004?',
    'What is the volume and handling time for price variance cases?',
    'What is the volume and handling time for quantity difference cases?',
  ]);
});

test('hand-made lists: the same question in other words is stored once; a different question never is', () => {
  const same: [string, string][] = [
    ['How many invoices arrive each month?', 'Each month, how many invoices arrive?'],
    ['Who approves non-PO invoices?', 'Who approves the non-PO invoices?'],
    ['What is the objective of this process?', 'What is the objective of this process as a whole?'],
    ['Who owns this process?', 'Who is the owner of this process?'],
    // A near repeat the stored runs hold: one side only adds words ("active", "API"), so by the one rule since round 2
    // (domain/questions/same.ts) it is the same question, as the screens list it.
    ['Is there any ServiceNow integration for AP vendor master change tickets?', 'Is there an active ServiceNow integration/API for AP vendor master change tickets?'],
  ];
  for (const [a, b] of same) assert.equal(repeatOf([{ target: META, question: a }], META, b), a, `${a} / ${b}`);
  const different: [string, string][] = [
    ['How many PO invoices arrive each month?', 'How many non-PO invoices arrive each month?'],
    ['How many invoices arrive each month?', 'How many invoices are rejected each month?'],
    ['What is the volume and handling time for missing-GR cases?', 'What is the volume and handling time for price variance cases?'],
    ['Is the tolerance 2%?', 'Is the tolerance 5%?'],
    ['What is the next review date of SOP-FIN-AP-004?', 'What is the exact effective date of SOP-FIN-AP-004?'],
    ['Who owns this process?', 'Who owns the duplicate check?'],
    ['Who approves invoices?', 'Who checks invoices?'],
  ];
  for (const [a, b] of different) assert.equal(repeatOf([{ target: META, question: a }], META, b), null, `${a} / ${b}`);
  // A gap's question on a step is never the same as a question about the process.
  assert.equal(repeatOf([{ target: META, question: 'Who owns this process?' }], { kind: 'step', id: 's-1', field: 'roleIds' }, 'Who owns this process?'), 'Who owns this process?', 'the very same words are the same question');
});
