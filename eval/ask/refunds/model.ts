// A third made-up domain for the accuracy measures (night 2, item 6): customer refunds at a made-up retailer,
// Kestrel Lane Homewares. MADE UP FOR AVALA OS: not a real company, person or process. Built by rule from the
// model's own operations, so it is always a valid model; nothing here is read from a source, and no fact is
// confirmed. The company's facts for a made-up call are in eval/refunds-company-facts.md.
import type { ProcessModel } from '../../../domain/processModel/types.ts';
import { emptyModel } from '../../../domain/processModel/empty.ts';
import { addQuestion, addRole, addStep, addSystem, type OpResult } from '../../../domain/processModel/patch.ts';

export const REFUNDS_PROCESS = 'Customer refunds (made-up)';

/** The made-up refunds process: eleven steps, several without a role or an application, owner and objective unknown. */
export function refundsModel(): ProcessModel {
  let m = emptyModel(REFUNDS_PROCESS);
  const run = <T extends OpResult>(r: T): T => { m = r.model; return r; };
  const role = (name: string, kind: 'person_role' | 'team' | 'external' = 'person_role') => run(addRole(m, { name, kind })).roleId;
  const sys = (name: string, kind: Parameters<typeof addSystem>[1]['kind']) => run(addSystem(m, { name, kind })).systemId;
  const agent = role('Customer service agent');
  role('Store manager');
  const warehouse = role('Returns warehouse team', 'team');
  const clerk = role('Finance refunds clerk');
  role('Payments team', 'team');
  role('Customer', 'external');
  const service = sys('Salesforce Service Cloud', 'workflow');
  const ledger = sys('Oracle NetSuite', 'erp');
  const payments = sys('Adyen', 'portal');
  sys('Returns portal', 'portal');
  const tracker = sys('Refunds tracker (Excel)', 'spreadsheet');
  const step = (name: string, roleIds: string[], systemIds: string[]) => run(addStep(m, { step: { name, taskType: 'user', roleIds, systemIds } })).stepId;
  step('Receive the refund request', [agent], [service]);
  step('Check the order and the return window', [agent], []);
  step('Receive the returned item', [warehouse], []);
  step('Inspect the item', [], []);
  step('Approve a refund above the limit', [], []);
  step('Refund the payment card', [], [payments]);
  step('Issue store credit', [], []);
  step('Record the refund in the ledger', [clerk], [ledger]);
  step('Tell the customer', [agent], []);
  step('Handle a chargeback', [], []);
  step('Review the weekly refunds report', [], [tracker]);
  const ask = (question: string) => run(addQuestion(m, { target: { kind: 'meta' }, question }));
  ask('How many refund requests come in each week?');
  ask('How many days does a customer have to return an item?');
  ask('Above what amount does a refund need approval?');
  ask('How long does a refund take to reach the customer?');
  ask('What happens when a returned item is damaged?');
  ask('When is store credit given instead of money back?');
  ask('How are refunds for items sold by marketplace sellers handled?');
  ask('Who may make an exception to the return window?');
  ask('How long does it take to handle one refund request?');
  return m;
}
