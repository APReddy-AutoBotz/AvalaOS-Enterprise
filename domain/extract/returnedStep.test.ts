// "Return invoice to vendor" (the walk's finding 4, and the made-up sample's step missed most often): the flow merge
// was told that returning a case is an end event unless the procedure lists it as a numbered step. The sample's SOP
// folds the return into its check of mandatory fields (§6.3), but its flowchart draws "Return invoice to vendor
// (AP-T01)" as a task of the AP Clerk, before the end event "Invoice returned". A task a flowchart draws is now a step.
// On the stored checks (domain/extract/fixtures/stored-steps.json) and on the cases' own flowcharts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mergeFlow } from './tasks.ts';
import { parseDrawio } from '../flowchart/drawio.ts';
import { graphToSegments } from '../flowchart/graph.ts';
import type { ProcessModel } from '../processModel/types.ts';

const read = (url: URL) => JSON.parse(fs.readFileSync(url, 'utf8'));
interface StoredRun { run: string; case: string; date: string; key: string; missedSteps: string[]; extraSteps: string[]; endEvents: string[]; returnSteps?: { name: string; description: string }[] }
const RUNS: StoredRun[] = read(new URL('./fixtures/stored-steps.json', import.meta.url)).runs;
const AP = RUNS.filter(r => r.case === 'ap-invoice');

test('the instruction: a task a flowchart draws before the end is a step', () => {
  assert.match(mergeFlow.instructions, /outcomes that end or pause the case, such as rejecting, holding or returning it \(those are end events or decision outcomes, unless the procedure lists them as a numbered step with its own work, or a flowchart draws them as a task of their own before the event that ends the case\)/);
});

test('the stored checks: every one made the return an end event; since 20 November, no check on the platform key read the AP-T01 return as a step', () => {
  assert.equal(AP.length, 32);
  assert.ok(AP.every(r => r.endEvents.some(e => /returned to vendor/i.test(e))));
  assert.equal(AP.filter(r => r.missedSteps.includes('Return invoice to vendor')).length, 23);
  const since = AP.filter(r => r.date >= '2026-11-20');
  assert.equal(since.length, 18);
  // Where the scorer found "Return invoice to vendor" on the platform key, the step it matched is the return of a
  // rejected non-PO invoice, another activity: the incomplete invoice's return (template AP-T01) is in none of them.
  for (const r of since.filter(x => x.key.startsWith('platform') && !x.missedSteps.includes('Return invoice to vendor'))) {
    assert.ok(r.returnSteps!.length > 0, r.run);
    for (const s of r.returnSteps!) assert.match(s.description, /not theirs or not valid|rejected/i, r.run);
  }
  // Only the Anthropic check of 6 December read it.
  const read = since.filter(r => r.returnSteps?.some(s => /AP-T01|incomplete or incorrect/i.test(s.description)));
  assert.deepEqual(read.map(r => [r.run, r.key]), [['b0038c30', 'workspace (Anthropic)']]);
});

// The rule could add a step a gold does not have only where a flowchart draws a task the gold does not list. Both
// cases' flowcharts draw none: every task box is a step of the gold (by the gold's name or one of its aliases, matched
// here by hand).
const TASK_TO_GOLD: Record<string, Record<string, string>> = {
  'ap-invoice': {
    'Save PDF to SharePoint and log in AP tracker': 'Log invoice',
    'Scan paper invoice to mailbox': 'Scan paper invoice',
    'Check mandatory fields': 'Check mandatory fields',
    'Validate vendor and GSTIN in SAP': 'Validate vendor',
    'Return invoice to vendor (AP-T01)': 'Return invoice to vendor',
    'Search SAP and tracker for duplicates': 'Check for duplicates',
    'Raise ServiceNow request and hold invoice': 'Raise vendor master request',
    'Enter invoice against PO (MIRO)': 'Enter PO invoice',
    'Email invoice to approver(s) per DoA': 'Request non-PO approval',
    'Review and approve invoice': 'Approve non-PO invoice',
    'Three-way match: PO, GR, invoice': 'Three-way match',
    'Park invoice (MIR7) and request GR': 'Park invoice and request goods receipt',
    'Post goods receipt (MIGO)': 'Post goods receipt',
    'Enter non-PO invoice in FB60': 'Enter non-PO invoice',
    'Park invoice and refer variance to buyer': 'Park invoice and refer variance',
    'Post invoice and attach PDF in SAP': 'Post invoice and attach PDF',
    'Review invoice before posting (four-eyes)': 'Review high-value invoice',
    'Investigate price or quantity variance': 'Investigate variance',
    'Update AP tracker to Posted': 'Update tracker to Posted',
    'Amend PO (ME22N)': 'Amend purchase order',
    'Request credit note or revised invoice': 'Request credit note or revised invoice',
  },
  refunds: {
    'Receive refund request': 'Receive the refund request',
    'Check order and return window': 'Check the order and the return window',
    'Receive returned item': 'Receive the returned item',
    'Inspect item': 'Inspect the item',
    'Approve refund': 'Approve a refund above the limit',
    'Refund payment card': 'Refund the payment card',
    'Issue store credit': 'Issue store credit',
    'Record refund in ledger': 'Record the refund in the ledger',
    'Tell the customer': 'Tell the customer',
  },
};
const FLOWCHART: Record<string, string> = { 'ap-invoice': 'ap-invoice/sources/05-AP-Invoice-AsIs.drawio', refunds: 'refunds/sources/02-Refunds-AsIs.drawio' };

for (const [caseId, file] of Object.entries(FLOWCHART)) {
  test(`${caseId}: every task its flowchart draws is a step of the gold`, async () => {
    const xml = fs.readFileSync(new URL(`../../eval/corpus/${file}`, import.meta.url), 'utf8');
    const tasks = graphToSegments(await parseDrawio(xml), 'flow').map(s => s.text.split('\n')).filter(l => /^Task in lane /.test(l[1] ?? '')).map(l => l[0]!);
    const gold: ProcessModel = read(new URL(`../../eval/corpus/${caseId}/expected.model.json`, import.meta.url));
    assert.deepEqual(tasks.sort(), Object.keys(TASK_TO_GOLD[caseId]!).sort());
    for (const t of tasks) assert.ok(gold.steps.some(s => s.name === TASK_TO_GOLD[caseId]![t]), `${t} -> ${TASK_TO_GOLD[caseId]![t]}`);
  });
}

test('the ap-invoice flowchart draws the return as a task, before its own end event', async () => {
  const xml = fs.readFileSync(new URL('../../eval/corpus/ap-invoice/sources/05-AP-Invoice-AsIs.drawio', import.meta.url), 'utf8');
  const texts = graphToSegments(await parseDrawio(xml), 'flow').map(s => s.text);
  assert.ok(texts.includes('Return invoice to vendor (AP-T01)\nTask in lane AP Clerk.\nNext: Invoice returned.'));
  assert.ok(texts.includes('Invoice returned\nEnd event in lane Vendor.'));
});

// Refunds and onboarding: every extra step of their checks is the handling of one of the gold's exceptions. The
// reading is told to make an exception's handling a step, and ap-invoice's gold has such steps (investigate the
// variance, amend the order, ask for a credit note); these two golds keep it in the exception only. A choice about
// the golds, for the owner, not a fault of the reading: nothing is changed for it here.
test('refunds and onboarding: every extra step read twice is an exception\'s handling in the gold', () => {
  const HANDLING: Record<string, string[]> = {
    refunds: ['Pass request to seller', 'Ask store manager'],
    onboarding: ['Move start date', 'Contact new starter', 'Disable accounts'],
  };
  for (const [caseId, extras] of Object.entries(HANDLING)) {
    const gold: ProcessModel = read(new URL(`../../eval/corpus/${caseId}/expected.model.json`, import.meta.url));
    const runs = RUNS.filter(r => r.case === caseId);
    assert.equal(runs.length, 2);
    for (const e of extras) {
      assert.ok(runs.every(r => r.extraSteps.includes(e)), e);
      const word = e.split(' ')[0]!.toLowerCase();
      assert.ok(gold.exceptions.some(x => x.handling.toLowerCase().includes(word)), `${e}: ${word}`);
    }
  }
});
