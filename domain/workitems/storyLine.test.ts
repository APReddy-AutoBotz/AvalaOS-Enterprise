// Work items as user stories, option A of claude/plan-work-items-as-stories-13-dec.md (the plan's advice; kept open for
// the owner, rule 29): "so that" from what the step produces when recorded, else the objective's first clause; "I want"
// without the applications; an exception's handling as recorded. Nothing is filled in that the record does not hold.
// The invoice sample and made-up changes to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { planWork } from './plan.ts';
import { firstClause, storyLine, storyWhy } from './derive.ts';

const gold = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8')) as ProcessModel;
const lines = (m: ProcessModel) => {
  const { d } = planWork(m, { overrides: [] } as never, [], {} as never);
  return new Map(d.proposals.filter(p => p.type === 'story').map(p => [p.title, p.description.split('\n')[0]!]));
};
const copy = (): ProcessModel => JSON.parse(JSON.stringify(gold));

test('the sample: no line repeats the whole objective; the applications are left to "Today"; an exception says its handling', () => {
  const l = lines(gold);
  assert.equal(l.get('Log invoice'), 'As the AP Clerk, I want the solution to log invoice, so that the AP tracker row is ready.');
  assert.equal(l.get('Handle "GSTIN mismatch"'), 'As the AP Clerk, I want the solution to catch each "GSTIN mismatch" case and handle it as recorded: return to vendor for a corrected invoice, so that the process meets its objective: pay suppliers accurately and on time.');
  assert.equal(l.get('Handle "Price variance beyond tolerance"'), 'As the Buyer (Procurement), I want the solution to bring me each "Price variance beyond tolerance" case with the reason shown, handled as recorded: park; refer to buyer, so that the process meets its objective: pay suppliers accurately and on time.');
  for (const [title, line] of l) {
    assert.ok(!line.includes('reduce receipt-to-posting'), `${title}: the objective whole`);
    assert.ok(!/ in .+ \(.+\) and /.test(line), `${title}: the applications named`);
  }
  // The board's content is the same: the same items, titles and criteria, the same requirements not planned (on
  // `next` at 031f4694, with no stored requirements, the same call gives these numbers).
  const after = planWork(gold, { overrides: [] } as never, [], {} as never);
  assert.equal(after.d.proposals.length, 49);
  assert.equal(after.d.notPlanned.length, 10);
});

test('a step whose output a later step uses: the story says what it makes ready, and for which step', () => {
  const m = copy();
  const steps = m.steps;
  const log = steps.find(s => s.name === 'Log invoice')!;
  const next = steps.find(s => s.id !== log.id && s.name === 'Validate vendor')!;
  next.inputs = [...next.inputs, 'AP tracker row'];
  assert.equal(lines(m).get('Log invoice'), 'As the AP Clerk, I want the solution to log invoice, so that the AP tracker row is ready for "Validate vendor".');
  log.outputs = ['AP tracker row', 'Invoice PDF in SharePoint'];
  assert.match(lines(m).get('Log invoice')!, /so that the AP tracker row and the invoice PDF in SharePoint are ready for "Validate vendor"\.$/);
});

test('nothing recorded is said: no objective, no "so that"; no handling, no "as agreed"; no role, no line', () => {
  const m = copy();
  m.meta.objective = { ...m.meta.objective, value: '', status: 'unknown' };
  const l = lines(m);
  assert.equal(l.get('Handle "GSTIN mismatch"'), 'As the AP Clerk, I want the solution to catch each "GSTIN mismatch" case and handle it as recorded: return to vendor for a corrected invoice.');
  m.exceptions.find(e => e.name === 'GSTIN mismatch')!.handling = '';
  assert.equal(lines(m).get('Handle "GSTIN mismatch"'), 'As the AP Clerk, I want the solution to catch each "GSTIN mismatch" case.');
  for (const line of lines(m).values()) assert.ok(!line.includes('as agreed'));
  assert.equal(storyLine(undefined, 'x', 'y'), null);
});

test('the objective\'s first clause, and why from the step alone', () => {
  assert.equal(firstClause('Pay suppliers accurately and on time; reduce cycle time.'), 'pay suppliers accurately and on time');
  assert.equal(firstClause('Close the month in 3 days. Then report.'), 'close the month in 3 days');
  assert.equal(firstClause('Version 2.5 of the payroll run; on time'), 'version 2.5 of the payroll run');
  assert.equal(firstClause(null), null);
  assert.equal(storyWhy(gold, undefined, null), null);
});
