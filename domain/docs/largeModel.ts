// A large made-up process for the timing tests (overnight plan, round 2, item 7): 150 steps across 12 roles and 8
// applications, 400 answered questions and 40 sources, built with the product's own operations so it is a valid model.
// Nothing here is from a real company. Used by tests only.
import type { ProcessModel, SourceRef } from '../processModel/types.ts';
import { emptyModel } from '../processModel/empty.ts';
import { addFlow, addQuestion, addRole, addStep, addSystem, closeQuestions } from '../processModel/patch.ts';

export const LARGE = { steps: 150, questions: 400, sources: 40 } as const;

/** The 40 sources' keys and titles. */
export const largeSources = (): { key: string; title: string }[] =>
  Array.from({ length: LARGE.sources }, (_, i) => ({ key: `S${i + 1}`, title: `Made-up source ${i + 1}` }));

export function largeModel(): ProcessModel {
  let m = emptyModel('Large made-up process');
  const roles: string[] = [], systems: string[] = [];
  for (let i = 0; i < 12; i++) { const r = addRole(m, { name: `Role ${i + 1}`, kind: 'person_role' }); m = r.model; roles.push(r.roleId); }
  for (let i = 0; i < 8; i++) { const r = addSystem(m, { name: `Application ${i + 1}`, kind: 'erp' }); m = r.model; systems.push(r.systemId); }
  const ids: string[] = [];
  for (let i = 0; i < LARGE.steps; i++) {
    const id = `s-${i + 1}`;
    m = addStep(m, { step: { id, name: `Step ${i + 1} of the made-up work`, taskType: 'user', roleIds: [roles[i % roles.length]!], systemIds: [systems[i % systems.length]!] } }).model;
    ids.push(id);
  }
  for (let i = 1; i < ids.length; i++) m = addFlow(m, { from: ids[i - 1]!, to: ids[i]! }).model;
  // Each step quotes a source, so the documents' source lists and the evidence pack have passages to trace.
  m = { ...m, steps: m.steps.map((s, i): typeof s => ({ ...s, sources: [{ sourceId: `S${(i % LARGE.sources) + 1}`, excerpt: `Step ${i + 1} is done this way`, locator: { lineStart: i + 1 } } as SourceRef] })) };
  for (let i = 0; i < LARGE.questions; i++) {
    const r = addQuestion(m, { target: { kind: 'step', id: ids[i % ids.length]!, field: 'description' }, question: `What exactly happens in made-up case ${i + 1}?`, whyItMatters: 'Made up for the timing test.' });
    m = closeQuestions(r.model, { questionIds: [r.questionId], answer: `It is handled as rule ${i + 1} says (from S${(i % LARGE.sources) + 1}: "case ${i + 1}")` }).model;
  }
  return m;
}
