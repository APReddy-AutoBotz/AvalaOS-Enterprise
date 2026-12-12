// A big made-up process for the end-to-end timing and reading checks (round 2 of the night of 11 to 12 December 2026,
// third chat, block 1): 150 steps across 15 roles and 12 applications, 20 decision points with labelled ways out, 60
// rules and 40 exceptions, 40 sources, 80 open questions and 200 answered. MADE UP FOR AVALA OS: not a real company,
// person or process. Built by rule, the same every time, so a timing today can be compared with one tomorrow. Some step
// names are long on purpose, to show what a map does with a name that does not fit. Used by tests only.
import type { BusinessRule, ExceptionPath, Flow, Gateway, OpenQuestion, ProcessEvent, ProcessModel, Role, SourceRef, Step, SystemRef } from '../processModel/types.ts';
import { emptyModel } from '../processModel/empty.ts';

export const BIG = { steps: 150, roles: 15, systems: 12, gateways: 20, rules: 60, exceptions: 40, sources: 40, open: 80, answered: 200 } as const;
export const BIG_NAME = 'Supplier claims at a made-up distributor (big, made-up)';

/** The 40 sources' keys and titles. */
export const bigSources = (): { key: string; title: string }[] =>
  Array.from({ length: BIG.sources }, (_, i) => ({ key: `B${i + 1}`, title: `Made-up claims source ${String(i + 1).padStart(2, '0')}` }));

const VERBS = ['Check', 'Record', 'Approve', 'Match', 'Send', 'Review', 'Update', 'Confirm', 'Request', 'File'];
const THINGS = ['the claim form', 'the delivery note', 'the supplier record', 'the credit note', 'the price list', 'the stock count', 'the claim total', 'the bank details', 'the approval', 'the case notes'];
/** Every seventh step's name is long, the way people write them. */
const LONG = ' against the last three months of claims from the same made-up supplier and the agreed terms';

const src = (i: number, what: string): SourceRef[] => [{ sourceId: `B${(i % BIG.sources) + 1}`, excerpt: `${what} is done this way`, locator: { lineStart: (i % 40) + 1 } }];

export function bigModel(): ProcessModel {
  const m = emptyModel(BIG_NAME);
  const roles: Role[] = Array.from({ length: BIG.roles }, (_, i) => ({ id: `r-${i + 1}`, name: `Made-up claims role ${i + 1}`, kind: 'person_role', inScope: true, status: 'stated', sources: src(i, `Role ${i + 1}`) }));
  const systems: SystemRef[] = Array.from({ length: BIG.systems }, (_, i) => ({ id: `a-${i + 1}`, name: `Made-up claims application ${i + 1}`, kind: (['erp', 'workflow', 'portal', 'other'] as const)[i % 4], inScope: true, access: [], status: 'stated', sources: src(i, `Application ${i + 1}`) }));
  const rules: BusinessRule[] = Array.from({ length: BIG.rules }, (_, i) => ({ id: `br-${i + 1}`, name: `Made-up claims rule ${i + 1}`, condition: `The claim is of made-up type ${i + 1}`, action: `Apply made-up limit ${i + 1}`, status: 'stated', sources: src(i, `Rule ${i + 1}`) }));
  // Steps work in blocks of ten, each block led by one role and handing over within it, so the lanes cross.
  const steps: Step[] = Array.from({ length: BIG.steps }, (_, i) => ({
    id: `s-${i + 1}`,
    name: `${VERBS[i % VERBS.length]} ${THINGS[Math.floor(i / VERBS.length) % THINGS.length]} for step ${i + 1}${i % 7 === 3 ? LONG : ''}`,
    description: `Made-up step ${i + 1}.`,
    roleIds: [roles[(Math.floor(i / 10) + (i % 3 === 2 ? 1 : 0)) % BIG.roles]!.id],
    systemIds: i % 5 === 4 ? [] : [systems[i % BIG.systems]!.id],
    taskType: 'user', inputs: [], outputs: [],
    ruleIds: i < 120 && i % 2 === 0 ? [rules[(i / 2) % BIG.rules]!.id] : [],
    exceptionIds: [],
    status: 'stated', sources: src(i, `Step ${i + 1}`),
  }));
  const exceptions: ExceptionPath[] = Array.from({ length: BIG.exceptions }, (_, i) => {
    const at = steps[(i * 3 + 1) % BIG.steps]!;
    at.exceptionIds.push(`ex-${i + 1}`);
    return { id: `ex-${i + 1}`, kind: i % 4 === 0 ? 'application' : 'business', name: `Made-up claims exception ${i + 1}`, trigger: `Made-up case ${i + 1} does not fit`, stepIds: [at.id], handling: `Passed to the made-up team for case ${i + 1}`, routedToRoleId: roles[i % BIG.roles]!.id, status: 'stated', sources: src(i, `Exception ${i + 1}`) };
  });
  const events: ProcessEvent[] = [
    { id: 'ev-start', kind: 'start', name: 'Claim received', status: 'stated', sources: src(0, 'The start') },
    { id: 'ev-end', kind: 'end', name: 'Claim settled', status: 'stated', sources: src(1, 'The end') },
    { id: 'ev-refused', kind: 'end', name: 'Claim refused and the supplier told', status: 'stated', sources: src(2, 'A refusal') },
  ];
  // A decision after every seventh step: "Yes" goes on, "No" skips two steps (rework done elsewhere); the last one's
  // "No" ends the claim refused.
  const gateways: Gateway[] = [];
  const flows: Flow[] = [{ id: 'f-start', from: 'ev-start', to: 's-1' }];
  const decisionAfter = new Map<number, number>();
  for (let g = 1; g <= BIG.gateways; g++) decisionAfter.set(g * 7, g);
  for (let i = 1; i <= BIG.steps; i++) {
    const g = decisionAfter.get(i);
    const next = i === BIG.steps ? 'ev-end' : `s-${i + 1}`;
    if (!g) { flows.push({ id: `f-${i}`, from: `s-${i}`, to: next }); continue; }
    gateways.push({ id: `g-${g}`, type: 'exclusive', question: g % 4 === 0 ? `Is the made-up claim ${g} within the limit the supplier agreed in writing?` : `Claim ${g} complete?`, status: 'stated', sources: src(g, `Decision ${g}`) });
    flows.push({ id: `f-${i}`, from: `s-${i}`, to: `g-${g}` });
    flows.push({ id: `f-g${g}-yes`, from: `g-${g}`, to: next, label: 'Yes' });
    const no = g === BIG.gateways ? 'ev-refused' : `s-${i + 3}`;
    flows.push({ id: `f-g${g}-no`, from: `g-${g}`, to: no, label: g % 5 === 0 ? 'No, the supplier is asked for the missing papers' : 'No', ...(g % 3 === 0 ? { isException: true } : {}) });
  }
  const questions: OpenQuestion[] = Array.from({ length: BIG.open + BIG.answered }, (_, i) => {
    const answered = i >= BIG.open;
    return {
      id: `q-${i + 1}`, target: { kind: 'step', id: steps[i % BIG.steps]!.id, field: 'description' },
      question: `What happens in made-up claims case ${i + 1}?`, whyItMatters: 'Made up for the big-process test.', owner: null,
      status: answered ? 'answered' : 'open',
      ...(answered ? { answer: `It is handled as made-up rule ${(i % BIG.rules) + 1} says.` } : {}),
    } as OpenQuestion;
  });
  return { ...m, roles, systems, rules, steps, exceptions, events, gateways, flows, openQuestions: questions };
}
