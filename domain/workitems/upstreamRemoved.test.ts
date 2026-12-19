// A step taken out of a process after its work items were confirmed (the overnight plan of 13 December 2026, third
// chat, block 2; a fault live today): its requirement stays in the register as "source removed", with its wording
// unchanged, so the board compared the wording, found it the same, and said nothing on the items built for that step.
// Now a requirement whose source left the process counts as removed, as a retired one did. On the made-up invoice
// sample, through the same rules the Work items stage and the confirmation use.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { persisted } from '../requirements/register.ts';
import { removeStep } from '../processModel/patch.ts';
import { planWork } from './plan.ts';
import { reconcileProposals } from './register.ts';
import { upstreamChanges, type WorkItem } from './board.ts';

const gold: ProcessModel = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

test('a step taken out: every item linked to its requirement says it changed upstream, with the requirement removed', () => {
  const before = planWork(gold, emptyDecisions(), [], {});
  const stored = before.register.requirements.map(persisted);
  // Confirmed as the database does: each item keeps the wording of its linked requirements at that moment.
  const items = reconcileProposals(before.d.proposals, []).proposals.map((p, i) => ({
    id: `w${i}`, title: p.title, requirements: p.requirements,
    snapshot: Object.fromEntries(stored.filter(r => p.requirements.includes(r.code)).map(r => [r.code, r.statement])),
  }) as unknown as WorkItem);
  const step = stored.find(r => r.category === 'step')!;
  const after = planWork(removeStep(gold, { stepId: step.stepIds[0]! }).model, emptyDecisions(), stored, {});
  const now = after.register.requirements.map(r => ({ code: r.code, statement: r.statement, state: r.state }));
  assert.equal(now.find(r => r.code === step.code)!.state, 'source_removed');
  const linked = items.filter(i => i.requirements.includes(step.code));
  assert.ok(linked.length > 0);
  for (const i of linked) assert.deepEqual(upstreamChanges(i, now).find(c => c.code === step.code), { code: step.code, before: step.statement, after: null }, i.title);
  // Only there: no other item changed.
  assert.deepEqual(items.filter(i => !i.requirements.includes(step.code) && upstreamChanges(i, now).length).map(i => i.title), []);
});
