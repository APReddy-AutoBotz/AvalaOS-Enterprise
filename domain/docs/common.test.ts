// What every document shares (overnight plan, round 2, item 9): the control block, facts as cells, figures in words,
// and an application's ways in, summed up and listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SystemRef } from '../processModel/types.ts';
import { emptyModel } from '../processModel/empty.ts';
import { accessSummary, accessText, controlOf, factCell, metricText, sourceList, type DocInput } from './common.ts';

test('the control block: the process, the revision, its status and date; typical content said when there is any', () => {
  const input = { model: emptyModel('Made-up process'), revision: { label: 'Revision 3', state: 'approved', date: '10 December 2026' } } as unknown as DocInput;
  assert.deepEqual(controlOf(input).map(r => [r.key, r.value]), [['Process', 'Made-up process'], ['Revision', 'Revision 3'], ['Status', 'Approved'], ['Date', '10 December 2026']]);
  const draft = { ...input, revision: { ...input.revision, state: 'working' } } as unknown as DocInput;
  assert.equal(controlOf(draft).find(r => r.key === 'Status')!.value, 'Working draft');
});

test('a fact as a cell: its value with its status, else "Not provided"', () => {
  assert.deepEqual(factCell({ value: 'AP Clerk', status: 'stated', sources: [] }), { text: 'AP Clerk', status: 'stated' });
  assert.deepEqual(factCell({ value: null, status: 'unknown', sources: [] }), { text: 'Not provided', missing: true });
  assert.deepEqual(factCell({ value: 'x', status: 'unknown', sources: [] }), { text: 'Not provided', missing: true });
  assert.deepEqual(factCell(undefined), { text: 'Not provided', missing: true });
  assert.deepEqual(factCell({ value: 40, status: 'user-confirmed', sources: [] }, v => `${v} min`), { text: '40 min', status: 'user-confirmed' });
});

test('figures and sources in words', () => {
  assert.equal(metricText({ value: 9500, unit: 'invoices/month' } as never), '9,500 invoices/month');
  assert.equal(metricText({ value: null, range: [10, 12], unit: 'minutes' } as never), '10 to 12 minutes');
  assert.equal(metricText({ value: null, unit: '%' } as never), '%');
  assert.equal(sourceList([{ sourceId: 'S1' }, { sourceId: 'S2' }, { sourceId: 'S1' }]), 'S1, S2');
});

test('an application\'s ways in: summed up by method and status, and listed one by one', () => {
  const sys = (access: SystemRef['access']) => ({ id: 'sys-1', name: 'Made-up ERP', kind: 'erp', inScope: true, access, status: 'stated', sources: [] }) as unknown as SystemRef;
  assert.equal(accessSummary(sys([])), 'Not provided');
  const ways = sys([
    { method: 'api', access: 'confirmed', name: 'Invoices API', operations: [] },
    { method: 'api', access: 'confirmed_absent', operations: [] },
    { method: 'ui', access: 'reported', operations: [] },
  ] as unknown as SystemRef['access']);
  assert.equal(accessSummary(ways), 'API: 1 confirmed, 1 not available. Screens: reported, not confirmed');
  assert.equal(accessText(ways), 'API (Invoices API): confirmed; API: not available; UI: reported, not confirmed');
});
