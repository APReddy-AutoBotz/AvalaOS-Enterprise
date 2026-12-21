// After the twenty-sixth release, both ap-invoice checks (runs 50600989843 and 50601417069, 20 December 2026) still
// missed "Return invoice to vendor" and left the mailbox off "Log invoice". Read from their stored parts (read only):
// - The return: the flowchart's step pass reads it, and the flow merge keeps it as a step (#616), but the review
//   removes that step as an "outcome", and the review was applied as it came. A removal is now refused for a task a
//   flowchart draws right before the case ends (`drawnBeforeEnd`), as one is for the only step of a procedure section.
// - The mailbox: no member of "Log invoice" lists the mailbox among its systems; the call's member says "First I open
//   the email, I save the PDF…". #614's merge line names only work done by email (sent, or approved by reply), so the
//   merge left it out. The line now names opening the email that brings the case. An instruction: measured only by
//   a live check.
// On the stored shapes (domain/extract/fixtures/stored-review-and-mailbox.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyReview, drawnBeforeEnd, type ReviewOutput } from './review.ts';
import { mergeFlow } from './tasks.ts';
import type { CandidateSet } from './candidates.ts';
import type { MergeFlowOutput } from './assemble.ts';
import { matchByName } from '../../eval/scorer.ts';

type Cand = { id: string; sourceId: string; name: string; excerpt?: string };
const STORED = JSON.parse(fs.readFileSync(new URL('./fixtures/stored-review-and-mailbox.json', import.meta.url), 'utf8'));
const GOLD = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

/** The candidate set as assembly reads members: step candidates by id, each with its source. */
const setOf = (sources: { sourceId: string; kind: string }[], cands: Cand[]): CandidateSet => ({
  sources: sources.map(s => ({ ...s, title: s.sourceId })),
  items: cands.map((c, i) => ({ id: c.id, kind: 'step' as const, sourceId: c.sourceId, order: i, ref: { sourceId: c.sourceId, locator: {}, excerpt: c.excerpt ?? c.name }, data: { name: c.name } })),
});

test('the two checks after release 26: the review removed the flowchart\'s return; now it stays, and the other removals still apply', () => {
  assert.deepEqual(STORED.full.map((r: { run: string }) => r.run), ['1ef218df', 'd0d72def']);
  for (const r of STORED.full) {
    const flow = r.flow as MergeFlowOutput, review = r.review as ReviewOutput;
    const set = setOf(r.sources, r.steps);
    const ret = flow.steps.find(s => s.key === 's4')!;
    assert.equal(ret.name, 'Return invalid invoice', r.run);
    // The flowchart's step pass read it, and the merge kept it with that member.
    assert.ok(r.steps.some((c: Cand) => c.sourceId === 'flow' && c.name === 'Return invoice to vendor' && ret.members.includes(c.id)), r.run);
    assert.ok(review.removals.some(x => x.step === 's4' && x.kind === 'outcome'), r.run);
    assert.equal(drawnBeforeEnd('s4', flow, set), true, r.run);

    const done = applyReview(flow, review, set);
    assert.ok(done.flow.steps.some(s => s.key === 's4'), r.run);
    assert.ok(done.skipped.includes('remove s4: a flowchart draws it as a task before the case ends'), r.run);
    for (const x of review.removals.filter(x => x.step !== 's4')) assert.ok(!done.flow.steps.some(s => s.key === x.step), `${r.run} ${x.step}`);
    // The step kept is the one the scorer matches to "Return invoice to vendor", with the gold's two applications.
    const kept = done.flow.steps.map(s => ({ id: s.key, name: s.name }));
    const matched = matchByName(GOLD.steps, kept);
    assert.equal(matched.get('s-return'), 's4', r.run);
    assert.deepEqual(ret.systems.map(k => flow.systems.find(y => y.key === k)!.name).sort(), ['AP shared mailbox', 'AP tracker'], r.run);

    // Before: with no flowchart among the sources, the rule does not apply and the review removes the step, as it did.
    const noFlowchart = setOf(r.sources.map((s: { sourceId: string; kind: string }) => ({ ...s, kind: s.kind === 'flowchart' ? 'notes' : s.kind })), r.steps);
    assert.ok(!applyReview(flow, review, noFlowchart).flow.steps.some(s => s.key === 's4'), r.run);
  }
});

test('in every stored check with a review, the rule keeps the flowchart\'s return and no other step the review removed', () => {
  assert.equal(STORED.checks.length, 33);
  const kept: string[] = [];
  for (const c of STORED.checks) {
    const set = setOf(c.sources, c.candidates);
    const flow = { steps: c.steps, events: c.events, flows: c.flows };
    for (const x of c.removals as ReviewOutput['removals']) {
      if (x.kind === 'outside_scope' || !drawnBeforeEnd(x.step, flow as never, set)) continue;
      const step = c.steps.find((s: { key: string }) => s.key === x.step);
      kept.push(`${c.run}: ${step.name}`);
      // Built from the flowchart's "Return invoice to vendor".
      assert.ok(c.candidates.some((m: Cand) => m.sourceId === 'flow' && m.name === 'Return invoice to vendor' && step.members.includes(m.id)), c.run);
    }
  }
  assert.equal(kept.length, 20);
  assert.ok(kept.every(k => /: Return (invalid )?invoice( to vendor)?$/.test(k)), kept.join('\n'));
  assert.equal(new Set(kept.map(k => k.split(':')[0])).size, 20);
  assert.ok(STORED.checks.filter((c: { case: string }) => c.case === 'refunds').length === 2);
});

test('a removal outside the scope, a step not drawn, and one that does not lead to the end are left to the review', () => {
  const set = setOf([{ sourceId: 'flow', kind: 'flowchart' }, { sourceId: 'sop', kind: 'standard operating procedure' }], [
    { id: 'S1', sourceId: 'flow', name: 'Return invoice to vendor' }, { id: 'S2', sourceId: 'sop', name: 'Hold invoice' }, { id: 'S3', sourceId: 'flow', name: 'Check totals' },
  ]);
  const flow: MergeFlowOutput = {
    roles: [], systems: [], gateways: [],
    steps: [
      { key: 'a', name: 'Return', description: '', taskType: 'send', roles: [], systems: [], members: ['S1'] },
      { key: 'b', name: 'Hold', description: '', taskType: 'user', roles: [], systems: [], members: ['S2'] },
      { key: 'c', name: 'Check', description: '', taskType: 'user', roles: [], systems: [], members: ['S3'] },
      { key: 'd', name: 'Post', description: '', taskType: 'user', roles: [], systems: [], members: ['S2'] },
      { key: 'e', name: 'Pay', description: '', taskType: 'user', roles: [], systems: [], members: ['S2'] },
    ],
    events: [{ key: 'x', kind: 'end', name: 'Returned', members: [] }, { key: 'y', kind: 'end', name: 'Held', members: [] }],
    flows: [{ from: 'a', to: 'x', label: '' }, { from: 'b', to: 'y', label: '' }, { from: 'c', to: 'd', label: '' }, { from: 'd', to: 'e', label: '' }],
  };
  assert.equal(drawnBeforeEnd('a', flow, set), true);
  assert.equal(drawnBeforeEnd('b', flow, set), false); // not drawn in a flowchart
  assert.equal(drawnBeforeEnd('c', flow, set), false); // drawn, but the case goes on
  const outside = applyReview(flow, { merges: [], removals: [{ step: 'a', kind: 'outside_scope', reason: '' }] }, set);
  assert.ok(!outside.flow.steps.some(s => s.key === 'a'));
  const outcome = applyReview(flow, { merges: [], removals: [{ step: 'a', kind: 'not_an_activity', reason: '' }] }, set);
  assert.ok(outcome.flow.steps.some(s => s.key === 'a'));
  // Without the candidate set, as before: the review applies.
  assert.ok(!applyReview(flow, { merges: [], removals: [{ step: 'a', kind: 'outcome', reason: '' }] }).flow.steps.some(s => s.key === 'a'));
});

test('the mailbox line names opening the email that brings the case, and the stored words reach only "Log invoice"', () => {
  assert.match(mergeFlow.instructions, /a member that says the work is done by email \(an email sent to someone, or an approval given by reply\), or that it starts by opening the email that brings the case \(an invoice received by email\), states the mailbox group\./);
  const ap = STORED.mailbox.filter((c: { case: string }) => c.case === 'ap-invoice');
  assert.equal(ap.length, 20);
  // In every check since 20 November, the words "open the email" are in the members of "Log invoice" and of no other step.
  for (const c of STORED.mailbox) for (const s of c.steps) if (s.opened.length) assert.match(s.step, /^Log (the )?invoice$/, c.run);
  assert.ok(ap.every((c: { steps: { opened: string[] }[] }) => c.steps.some(s => s.opened.some(w => /First I open the email/.test(w)))));
  // Each process has its mailbox group, and "Log invoice" lacked it in 19 of 20: only the Anthropic check of 6 December had it.
  assert.ok(ap.every((c: { hasMailboxGroup: boolean }) => c.hasMailboxGroup));
  assert.deepEqual(ap.filter((c: { steps: { mailbox: boolean }[] }) => c.steps.some(s => s.mailbox)).map((c: { run: string }) => c.run), ['b0038c30']);
  // In the gold, "Log invoice" has the mailbox, and the steps that only save an approval email ("Enter non-PO invoice") do not.
  const sys = (n: string) => GOLD.steps.find((s: { name: string }) => s.name === n).systemIds;
  assert.ok(sys('Log invoice').includes('sys-mailbox'));
  assert.ok(!sys('Enter non-PO invoice').includes('sys-mailbox'));
});
