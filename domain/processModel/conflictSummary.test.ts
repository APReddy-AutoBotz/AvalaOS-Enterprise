// No working codes in conflict summaries (walk of the twenty-third release, 18 December 2026, finding 2). The walk's
// summary is the one the reading gave in "Avala check", with made-up values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasWorkingCodes, plainConflictSummary, withSourceTitles } from './conflictSummary.ts';
import { FACTS_TASKS } from '../extract/tasks.ts';
import { assembleModel } from '../extract/assemble.ts';
import { buildCandidates } from '../extract/candidates.ts';

const WALK = 'Approval limit: B2/B4/B9/M2 say a second approver above INR 5 lakh, while B6 says above INR 2 lakh.';
const titles: Record<string, string> = { B2: 'Invoice SOP (made up)', B4: 'Invoice SOP (made up)', B9: 'Kick-off call (made up)', M2: 'Kick-off call (made up)', B6: 'Approval matrix (made up)' };

test('the walk\'s summary holds codes; plain words, a step named S1 Rules or "B2B" do not', () => {
  assert.ok(hasWorkingCodes(WALK));
  assert.ok(hasWorkingCodes('Tolerance: 2% (B1) versus 5% (B2).'));
  assert.ok(!hasWorkingCodes('Price tolerance: policy is 2% or INR 5,000 (whichever is lower); SAP is configured at 5% with no amount limit.'));
  assert.ok(!hasWorkingCodes('B2B invoices go to the M365 mailbox.'));
});

test('assembly: codes become the titles of their sources, and the verb agrees', () => {
  assert.equal(withSourceTitles(WALK, c => titles[c] ?? null),
    'Approval limit: Invoice SOP (made up) and Kick-off call (made up) say a second approver above INR 5 lakh, while Approval matrix (made up) says above INR 2 lakh.');
  assert.equal(withSourceTitles('B1 and B3 say 2%.', c => (c === 'B1' || c === 'B3' ? 'Invoice SOP (made up)' : null)), 'Invoice SOP (made up) says 2%.');
  // A code that is not the reading's stays as it is.
  assert.equal(withSourceTitles('Z9 says 2%.', () => null), 'Z9 says 2%.');
});

test('a stored conflict with codes is shown by its values and their sources; one without, as it is', () => {
  const values = [
    { value: 'above INR 5 lakh', sources: [{ sourceId: 'sop', locator: {}, excerpt: 'x' }, { sourceId: 'call-1', locator: {}, excerpt: 'y' }] },
    { value: 'above INR 2 lakh', sources: [{ sourceId: 'matrix', locator: {}, excerpt: 'z' }] },
  ];
  const title = (id: string) => ({ sop: 'Invoice SOP (made up)', 'call-1': 'Kick-off call (made up)', matrix: 'Approval matrix (made up)' })[id]!;
  assert.equal(plainConflictSummary({ summary: WALK, values }, title),
    'Approval limit: "above INR 5 lakh" (Invoice SOP (made up) and Kick-off call (made up)) or "above INR 2 lakh" (Approval matrix (made up)).');
  assert.equal(plainConflictSummary({ summary: 'B2/B4 say 5 lakh, while B6 says 2 lakh.', values }), 'The sources disagree: "above INR 5 lakh" or "above INR 2 lakh".');
  const plain = 'Monthly volume: about 9,000 to 10,000 in recent months versus about 8,500 as the FY 2025-26 average in the SOP.';
  assert.equal(plainConflictSummary({ summary: plain, values }, title), plain);
});

test('the facts merge is no longer asked for ids in the summary', () => {
  const conflicts = Object.values(FACTS_TASKS).find(t => /conflicts:/.test(t.instructions))!;
  assert.match(conflicts.instructions, /The candidate ids that disagree go in "members", never in the summary\./);
  assert.doesNotMatch(conflicts.instructions, /naming both values and the candidate ids/);
});

test('assembly of a reading whose merge still wrote codes: the stored summary names the sources', () => {
  const seg = (id: string, sourceId: string, text: string) => ({ id, sourceId, kind: 'paragraph' as const, text, locator: { section: '5' } });
  const empty = { roles: [], systems: [], interfaces: [], exceptions: [], metrics: [], unknowns: [] };
  const set = buildCandidates(
    [{ sourceId: 'sop', title: 'Invoice SOP (made up)', kind: 'document' }, { sourceId: 'call-1', title: 'SAP call (made up)', kind: 'transcript' }],
    [
      { sourceId: 'sop', facts: { ...empty, rules: [{ name: 'Tolerance', condition: '2%', action: 'post', segmentId: 'sop:1', excerpt: 'Tolerance 2%' }] }, steps: { steps: [], decisions: [] } },
      { sourceId: 'call-1', facts: { ...empty, rules: [{ name: 'Tolerance', condition: '5%', action: 'post', segmentId: 'call-1:1', excerpt: 'set to 5%' }] }, steps: { steps: [], decisions: [] } },
    ],
    [seg('sop:1', 'sop', 'Tolerance 2%'), seg('call-1:1', 'call-1', 'SAP is set to 5%')],
  );
  const flow = { roles: [], systems: [], steps: [], gateways: [], events: [], flows: [] };
  const facts = { rules: [], exceptions: [], interfaces: [], metrics: [], questions: [], conflicts: [{ summary: 'Price tolerance: B1 says 2%, while B2 says 5%.', about: 'rule' as const, members: ['B1', 'B2'] }] };
  const { model } = assembleModel('Invoices', set, flow, facts);
  assert.equal(model.conflicts[0]!.summary, 'Price tolerance: Invoice SOP (made up) says 2%, while SAP call (made up) says 5%.');
});

import { readFileSync } from 'node:fs';
import { conflictCards } from '../discovery/checklist.ts';
import type { ProcessModel } from './types.ts';
test('the call asks a conflict with codes by its values', () => {
  const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
  const coded = { ...gold, conflicts: gold.conflicts.map((k, i) => (i === 0 ? { ...k, summary: 'Price tolerance: B2/B4 say 2%, while B6 says 5%.' } : k)) };
  const [first, second] = conflictCards(coded);
  assert.equal(first!.question, `Which is right? Price tolerance: ${gold.conflicts[0]!.values.map(v => `"${v.value}"`).join(' or ')}.`);
  assert.equal(second!.question, `Which is right? ${gold.conflicts[1]!.summary}`);
});
