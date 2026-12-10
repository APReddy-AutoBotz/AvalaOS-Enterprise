// The made-up drafts the call replay's set M briefs from (package C, C2; plan `claude/package-c-plan-26-nov.md`,
// section 8.2). Each is what a first reading of a short description might have given before the call: a few steps,
// some with no role or no application, and one stored question, so the briefing has a real list to ask. They are
// built with the product's own operations, so they are valid models; nothing here is from a real company.
import type { ProcessModel } from '../../../domain/processModel/types.ts';
import { emptyModel } from '../../../domain/processModel/empty.ts';
import { addFlow, addQuestion, addRole, addStep, addSystem } from '../../../domain/processModel/patch.ts';

type Build = { m: ProcessModel };
const role = (b: Build, name: string) => { const r = addRole(b.m, { name, kind: 'person_role' }); b.m = r.model; return r.roleId; };
const system = (b: Build, name: string, kind: Parameters<typeof addSystem>[1]['kind']) => { const r = addSystem(b.m, { name, kind }); b.m = r.model; return r.systemId; };
const step = (b: Build, id: string, name: string, roleIds: string[], systemIds: string[]) => { b.m = addStep(b.m, { step: { id, name, taskType: 'user', roleIds, systemIds } }).model; };
const flow = (b: Build, ids: string[]) => { for (let i = 1; i < ids.length; i++) b.m = addFlow(b.m, { from: ids[i - 1]!, to: ids[i]! }).model; };

/** D1, expense claims at a made-up freight company. */
export function d1Draft(): ProcessModel {
  const b: Build = { m: emptyModel('Expense claims') };
  const clerk = role(b, 'Expense clerk'), manager = role(b, 'Line manager');
  role(b, 'Finance controller');
  const inbox = system(b, 'Finance inbox', 'email'), payroll = system(b, 'Payroll system', 'erp');
  system(b, 'Bank portal', 'portal');
  step(b, 's-receive', 'Receive the claim form', [clerk], [inbox]);
  step(b, 's-check', 'Check receipts and amounts', [clerk], []);
  step(b, 's-approve', 'Approve the claim', [manager], []);
  step(b, 's-payroll', 'Enter the claim into the payroll export', [], [payroll]);
  step(b, 's-reconcile', 'Reconcile the payroll export with the bank statement', [clerk], []);
  flow(b, ['s-receive', 's-check', 's-approve', 's-payroll', 's-reconcile']);
  b.m = addQuestion(b.m, { target: { kind: 'meta', field: 'flow' }, question: 'Above what amount does a claim also need the finance controller\'s approval?', whyItMatters: 'It decides which claims take the longer route.' }).model;
  return b.m;
}

/** D2, contractor access to a made-up building site. */
export function d2Draft(): ProcessModel {
  const b: Build = { m: emptyModel('Contractor site access') };
  const pm = role(b, 'Project manager'), coordinator = role(b, 'Site coordinator'), security = role(b, 'Security');
  const gate = system(b, 'Gatekeeper', 'other');
  system(b, 'Training provider website', 'portal');
  step(b, 's-request', 'Raise the access request', [pm], []);
  step(b, 's-induction', 'Check the induction certificate', [coordinator], []);
  step(b, 's-book', 'Book a new induction', [], []);
  step(b, 's-badge', 'Print the badge and load it into the gate system', [security], [gate]);
  step(b, 's-report', 'Build the weekly on-site report', [], [gate]);
  flow(b, ['s-request', 's-induction', 's-book', 's-badge', 's-report']);
  b.m = addQuestion(b.m, { target: { kind: 'meta', field: 'flow' }, question: 'How long is a contractor badge valid?', whyItMatters: 'It decides when access must be checked again.' }).model;
  return b.m;
}

/**
 * D3, employee onboarding at a made-up logistics company (tranche 3, the second made-up domain; calls' accuracy plan,
 * 9 December 2026). HR onboarding is where the sixteenth release's walk found a task's owner read as the process's
 * owner, so this draft leaves the process's owner and objective unknown and gives the orientation step an owner of its
 * own. The owner cases O1 to O4 brief from it too.
 */
export function d3Draft(): ProcessModel {
  const b: Build = { m: emptyModel('Employee onboarding') };
  const coordinator = role(b, 'HR coordinator'), manager = role(b, 'Hiring manager');
  role(b, 'IT service desk');
  role(b, 'Payroll administrator');
  const hr = system(b, 'HR system', 'erp'), portal = system(b, 'Service desk portal', 'portal');
  const payroll = system(b, 'Payroll system', 'erp');
  step(b, 's-offer', 'Send the signed offer to HR', [manager], []);
  step(b, 's-record', 'Create the employee record', [coordinator], [hr]);
  step(b, 's-accounts', 'Request the laptop and accounts', [], [portal]);
  step(b, 's-orientation', 'Schedule the orientation meetings', [coordinator], []);
  step(b, 's-payroll', 'Add the new starter to payroll', [], [payroll]);
  step(b, 's-checkin', 'Hold the first-week check-in', [manager], []);
  flow(b, ['s-offer', 's-record', 's-accounts', 's-orientation', 's-payroll', 's-checkin']);
  b.m = addQuestion(b.m, { target: { kind: 'meta', field: 'flow' }, question: 'How many working days before the start date must the laptop be requested?', whyItMatters: 'It decides when the request has to go out.' }).model;
  return b.m;
}

/**
 * Employee onboarding at Corvel Analytics, the second chat's made-up onboarding company: the company of the discovery
 * replay's transcript D3 (`eval/discovery/d3-onboarding.txt`) and of the onboarding process the other measures use
 * (`eval/ask/hr/model.ts`), with the same people and applications (Workday HCM, ServiceNow, the Learning portal). What a
 * first reading of a short description might have given before the call: a few steps, some with no role or no
 * application, the process's owner and objective unknown, and one stored question the call answers (five working
 * days). Written for set A's A-D3, so the transcript is read against a draft of the same company (overnight plan,
 * round 2, 9 December 2026). Nothing here is from a real company.
 */
export function corvelDraft(): ProcessModel {
  const b: Build = { m: emptyModel('Employee onboarding') };
  const coordinator = role(b, 'HR coordinator'), manager = role(b, 'Hiring manager');
  const it = role(b, 'IT service desk'), facilities = role(b, 'Facilities');
  role(b, 'Payroll administrator');
  const workday = system(b, 'Workday HCM', 'erp'), servicenow = system(b, 'ServiceNow', 'workflow');
  const learning = system(b, 'Learning portal', 'portal');
  step(b, 's-record', 'Create the employee record', [coordinator], [workday]);
  step(b, 's-request', 'Request a laptop and accounts', [], [servicenow]);
  step(b, 's-accounts', 'Create the accounts', [it], []);
  step(b, 's-badge', 'Order the access badge', [facilities], []);
  step(b, 's-orientation', 'Schedule the orientation meetings', [], []);
  step(b, 's-payroll', 'Set up payroll', [], []);
  step(b, 's-training', 'Assign mandatory training', [], [learning]);
  step(b, 's-checkin', 'Hold the 30-day check-in', [manager], []);
  flow(b, ['s-record', 's-request', 's-accounts', 's-badge', 's-orientation', 's-payroll', 's-training', 's-checkin']);
  b.m = addQuestion(b.m, { target: { kind: 'meta', field: 'flow' }, question: 'How many working days before the start date must the laptop and accounts be requested?', whyItMatters: 'It decides when the request has to go out.' }).model;
  return b.m;
}

export const DRAFTS: Record<string, () => ProcessModel> = { D1: d1Draft, D2: d2Draft, D3: d3Draft };

/**
 * The discovery replay's made-up transcripts set A reads, each with the draft written for the same made-up company.
 * The discovery replay's D3 transcript is Corvel Analytics (Workday, ServiceNow, five working days), a different
 * company from the call replay's own D3 draft (an HR system, a service desk portal, ten working days in M3), so set A
 * reads it against `corvelDraft`, never against `d3Draft` (review chat, 9 December 2026; overnight plan, round 2).
 */
export const SET_A_DRAFTS: Readonly<Record<string, () => ProcessModel>> = { D1: d1Draft, D2: d2Draft, D3: corvelDraft };
export const SET_A_TRANSCRIPTS: readonly string[] = Object.keys(SET_A_DRAFTS);
