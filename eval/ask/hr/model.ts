// A second made-up domain for the accuracy measures (tranche 3 of claude/ba-assistant-readiness-review-6-dec.md):
// employee onboarding, the domain where the walk of 30 November 2026 found a task's owner taken as the process's.
// MADE UP FOR AVALA OS: not a real company, person or process. Built by rule from the model's own operations,
// so it is always a valid model; nothing here is read from a source, and no fact is confirmed.
import type { ProcessModel } from '../../../domain/processModel/types.ts';
import { emptyModel } from '../../../domain/processModel/empty.ts';
import { addQuestion, addRole, addStep, addSystem, type OpResult } from '../../../domain/processModel/patch.ts';

export const HR_PROCESS = 'Employee onboarding (made-up)';

/** The made-up onboarding process: ten steps, several without a role or an application, owner and objective unknown; 27 open questions. */
export function hrModel(): ProcessModel {
  let m = emptyModel(HR_PROCESS);
  const run = <T extends OpResult>(r: T): T => { m = r.model; return r; };
  const role = (name: string, kind: 'person_role' | 'team' | 'external' = 'person_role') => run(addRole(m, { name, kind })).roleId;
  const sys = (name: string, kind: Parameters<typeof addSystem>[1]['kind']) => run(addSystem(m, { name, kind })).systemId;
  const coordinator = role('HR coordinator');
  const manager = role('Hiring manager');
  const it = role('IT service desk', 'team');
  const facilities = role('Facilities', 'team');
  const payroll = role('Payroll administrator');
  role('New starter', 'external');
  const workday = sys('Workday HCM', 'erp');
  const servicenow = sys('ServiceNow', 'workflow');
  sys('Microsoft Entra ID', 'other');
  sys('Payroll system', 'erp');
  const learning = sys('Learning portal', 'portal');
  const step = (name: string, roleIds: string[], systemIds: string[]) => run(addStep(m, { step: { name, taskType: 'user', roleIds, systemIds } })).stepId;
  step('Receive the signed offer', [coordinator], [workday]);
  step('Create the employee record', [coordinator], [workday]);
  step('Request a laptop and accounts', [], [servicenow]);
  step('Create the accounts', [it], []);
  step('Order the access badge', [facilities], []);
  step('Schedule the orientation meetings', [], []);
  step('Set up payroll', [payroll], []);
  step('Assign mandatory training', [], [learning]);
  step('Welcome the new starter on day one', [manager], []);
  step('Hold the 30-day check-in', [], []);
  const ask = (question: string) => run(addQuestion(m, { target: { kind: 'meta' }, question }));
  ask('How many people start each month?');
  ask('How long does onboarding take from signed offer to first day?');
  ask('Who approves the equipment for a new starter?');
  ask('What happens when a new starter does not turn up on day one?');
  ask('Which background checks must be complete before the first day?');
  ask('How are contractors onboarded differently from employees?');
  ask('When must the accounts be ready before the first day?');
  ask('What does the 30-day check-in cover?');
  ask('What equipment does a new starter get?');
  ask('Which payroll cut-off applies to a new starter?');
  return m;
}
