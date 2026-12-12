// Work items and the process they came from (the overnight plan of 13 December 2026, third chat, block 2): every kind
// of change to a process after its work items were confirmed shows on the right items as "changed upstream", and only
// there; proposing again never doubles an item. Through the same rules the screens use: the Work items stage plans the
// work and reconciles the register and the proposals (`planWork`, `reconcileProposals`); confirming keeps, on each
// item, the wording of its linked requirements, as the database's confirm_proposals does; the board compares that with
// the register as it stands (`upstreamChanges`). On made-up processes only.
//
// "The right items" is said here apart from those rules: a change reaches the requirements whose own words name what
// changed (a step's name, a role's, an application's, a rule's wording), and a step taken out removes its own; the
// items linked to those requirements are the right ones. A step moved changes no requirement's words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { persisted, type StoredRequirement } from '../requirements/register.ts';
import { moveStep, removeStep, updateFact } from '../processModel/patch.ts';
import { planWork } from './plan.ts';
import { reconcileProposals } from './register.ts';
import type { Proposal } from './register.ts';
import { upstreamChanges, type WorkItem } from './board.ts';

const read = (c: string): ProcessModel => JSON.parse(fs.readFileSync(new URL(`../../eval/corpus/${c}/expected.model.json`, import.meta.url), 'utf8'));
const CASES = ['ap-invoice', 'onboarding', 'refunds'];
const lower = (s: string) => s.toLowerCase();

/** The work confirmed on a process as it stands: the register, the confirmed proposals and the board's items. */
function confirmed(m: ProcessModel) {
  const plan = planWork(m, emptyDecisions(), [], {});
  const stored = plan.register.requirements.map(persisted);
  const proposals: Proposal[] = reconcileProposals(plan.d.proposals, []).proposals
    .map(({ sourceRemoved: _s, derivedHash: _h, needsReview: _n, derived: _d, ...p }, i) => ({ ...p, state: 'confirmed', workItemId: `w${i}` }));
  const items = proposals.map(p => ({
    id: p.workItemId!, title: p.title, requirements: p.requirements, stepIds: p.stepIds,
    snapshot: Object.fromEntries(stored.filter(r => p.requirements.includes(r.code)).map(r => [r.code, r.statement])),
  }) as unknown as WorkItem);
  return { stored, proposals, items };
}

/** After a change: which requirements' words changed or went, which items the board marks, what proposing again gives. */
function after(m1: ProcessModel, c: ReturnType<typeof confirmed>) {
  const plan = planWork(m1, emptyDecisions(), c.stored, {});
  const now = plan.register.requirements.map(r => ({ code: r.code, statement: r.statement, state: r.state }));
  const changed = c.stored.filter(r => r.state === 'active').filter(r => { const n = now.find(x => x.code === r.code); return !n || n.state !== 'active' || n.statement !== r.statement; });
  const marked = c.items.filter(i => upstreamChanges(i, now).length > 0);
  const again = reconcileProposals(plan.d.proposals, c.proposals);
  const twice = reconcileProposals(plan.d.proposals, again.proposals.map(({ sourceRemoved: _s, derivedHash: _h, needsReview: _n, derived: _d, ...p }) => p));
  return { changed, marked, again, twice };
}

/** The items linked to any of these requirements. */
const linkedTo = (items: WorkItem[], reqs: StoredRequirement[]) => items.filter(i => i.requirements.some(code => reqs.some(r => r.code === code)));
const titles = (xs: { title: string }[]) => xs.map(x => x.title).sort();

/** The kinds of change, each picking from the process what it changes, and the words that change in its requirements. */
type Kind = { name: string; change: (m: ProcessModel) => { model: ProcessModel; was?: string; is?: string; gone?: string } | null };
const KINDS: Kind[] = [
  { name: 'a step renamed', change: m => { const s = m.steps.find(x => m.steps.length > 1 && x.name.length > 3)!; return { model: updateFact(m, { target: { kind: 'step', id: s.id, field: 'name' }, value: 'Made-up new step name' }).model, was: s.name, is: 'Made-up new step name' }; } },
  { name: 'a step taken out', change: m => { const s = m.steps.find((x, i) => i > 0 && x.systemIds.length) ?? m.steps[1]!; return { model: removeStep(m, { stepId: s.id }).model, gone: s.id }; } },
  { name: 'a step moved', change: m => { const s = m.steps[1]!; return { model: moveStep(m, { stepId: s.id, after: m.steps[m.steps.length - 1]!.id }).model }; } },
  { name: 'a rule changed', change: m => { const r = m.rules.find(x => x.condition.trim() && x.action.trim()); return r ? { model: updateFact(m, { target: { kind: 'rule', id: r.id, field: 'action' }, value: 'Made up: send it back to the requester' }).model, was: r.action, is: 'Made up: send it back to the requester' } : null; } },
  { name: 'a role renamed', change: m => { const r = m.roles.find(x => m.steps.some(s => s.roleIds.includes(x.id)))!; return { model: updateFact(m, { target: { kind: 'role', id: r.id, field: 'name' }, value: 'Made-up role' }).model, was: r.name, is: 'Made-up role' }; } },
  { name: 'a step given another role', change: m => { const s = m.steps.find(x => x.roleIds.length)!; const r = m.roles.find(x => !s.roleIds.includes(x.id))!; return { model: updateFact(m, { target: { kind: 'step', id: s.id, field: 'roleIds' }, value: [r.id] }).model }; } },
  { name: 'an application renamed', change: m => { const y = m.systems.find(x => m.steps.some(s => s.systemIds.includes(x.id)))!; return { model: updateFact(m, { target: { kind: 'system', id: y.id, field: 'name' }, value: 'Made-up application' }).model, was: y.name, is: 'Made-up application' }; } },
  { name: 'a step given another application', change: m => { const s = m.steps.find(x => x.systemIds.length)!; const y = m.systems.find(x => !s.systemIds.includes(x.id))!; return { model: updateFact(m, { target: { kind: 'step', id: s.id, field: 'systemIds' }, value: [y.id] }).model }; } },
];

/**
 * Named, not fixed (listed in the report, with advice): a rule's own requirement (BR) is linked to no item, so a
 * change to the rule marks nothing, although the step stories whose criteria quote the rule now read an old rule. A
 * step given another role changes no requirement's words unless the step has a person's check, so the story's
 * "As the <role>" line, the item's own text, is not compared either.
 */
const NAMED: Record<string, (r: ReturnType<typeof after>, c: ReturnType<typeof confirmed>) => void> = {
  'a rule changed': (r, c) => {
    assert.ok(r.changed.length > 0 && r.changed.every(x => x.kind === 'BR'), 'only the rule\'s own requirement changes its words');
    assert.deepEqual(linkedTo(c.items, r.changed), [], 'and no item links it');
  },
};

for (const name of CASES) {
  const m0 = read(name);
  for (const kind of KINDS) {
    test(`${name} (made up), ${kind.name}: the right items marked "changed upstream", only those; proposing again doubles nothing`, () => {
      const c = confirmed(m0);
      const ch = kind.change(structuredClone(m0));
      if (!ch) return;
      const r = after(ch.model, c);

      // The right items, and only those.
      assert.deepEqual(titles(r.marked), titles(linkedTo(c.items, r.changed)));
      if (ch.was && ch.is) {
        // Each requirement whose words changed named the old words and names the new; none that named them is left.
        const before = c.stored.filter(x => x.state === 'active' && lower(x.statement).includes(lower(ch.was!).replace(/\.$/, '').slice(0, 40)));
        for (const x of r.changed) assert.ok(lower(x.statement).includes(lower(ch.was).replace(/\.$/, '').slice(0, 40)), `${x.code}: ${x.statement}`);
        for (const x of before) assert.ok(r.changed.some(y => y.code === x.code), `${x.code} named "${ch.was}" and did not change`);
      }
      if (ch.gone) for (const own of c.stored.filter(x => x.state === 'active' && JSON.stringify(x.stepIds) === JSON.stringify([ch.gone]) && (x.category === 'step' || x.category === 'human'))) {
        assert.ok(r.changed.some(x => x.code === own.code), `the step's own requirement ${own.code} is gone`);
      }
      if (kind.name === 'a step moved') assert.deepEqual(r.changed.map(x => x.code), [], 'a move changes no requirement\'s words');
      if (NAMED[kind.name]) NAMED[kind.name]!(r, c);
      else if (kind.name !== 'a step moved') assert.ok(r.marked.length > 0 || r.changed.length === 0, 'a change that reaches the register reaches items');

      // Proposing again: every confirmed proposal is still confirmed with its item, none is proposed a second time,
      // and a second pass changes nothing more.
      const confirmedNow = r.again.proposals.filter(p => p.workItemId);
      assert.equal(confirmedNow.length, c.proposals.length, 'every confirmed item keeps its proposal');
      assert.ok(confirmedNow.every(p => p.state === 'confirmed'));
      const fresh = r.again.proposals.filter(p => !c.proposals.some(o => o.key === p.key));
      for (const p of fresh) {
        const twin = c.proposals.find(o => o.type === p.type && o.title === p.title && JSON.stringify(o.stepIds) === JSON.stringify(p.stepIds));
        assert.equal(twin, undefined, `"${p.title}" proposed again beside its confirmed twin`);
      }
      assert.deepEqual(r.twice.changed, [], 'proposing a second time changes nothing more');
    });
  }
}
