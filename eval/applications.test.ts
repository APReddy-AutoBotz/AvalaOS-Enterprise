// The applications measure, step by step, on the stored checks of the three made-up cases
// (domain/extract/fixtures/stored-applications.json), and the flow merge's line for steps done by email.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applicationsBreakdown, applicationsLines } from './applications.ts';
import { score } from './scorer.ts';
import { mergeFlow } from '../domain/extract/tasks.ts';
import type { ProcessModel, SystemRef } from '../domain/processModel/types.ts';

const read = (url: URL) => JSON.parse(fs.readFileSync(url, 'utf8'));
interface StoredRun { run: string; case: string; date: string; key: string; storedScore: number; systems: { id: string; name: string; kind: SystemRef['kind'] }[]; steps: { id: string; name: string; systemIds: string[] }[] }
const RUNS: StoredRun[] = read(new URL('../domain/extract/fixtures/stored-applications.json', import.meta.url)).runs;
const GOLD: Record<string, ProcessModel> = {
  'ap-invoice': read(new URL('./corpus/ap-invoice/expected.model.json', import.meta.url)),
  refunds: read(new URL('./corpus/refunds/expected.model.json', import.meta.url)),
  onboarding: read(new URL('./corpus/onboarding/expected.model.json', import.meta.url)),
};
const round = (x: number) => Math.round(x * 10_000) / 10_000;
const AP = RUNS.filter(r => r.case === 'ap-invoice');
const AFTER = ['cbcdb25f', '0b6c4dbc'];

test('the breakdown gives every stored check its own measure, the same as the scorer', () => {
  assert.equal(RUNS.length, 22);
  for (const r of RUNS) {
    const model = { meta: { metrics: [], objective: { value: null, status: 'unknown' }, owner: { value: null, status: 'unknown' } }, roles: [], rules: [], exceptions: [], openQuestions: [], conflicts: [], systems: r.systems.map(s => ({ ...s, access: [], sources: [] })), steps: r.steps.map(s => ({ ...s, roleIds: [], sources: [] })) } as unknown as ProcessModel;
    const b = applicationsBreakdown(GOLD[r.case]!, r);
    // Refunds' and onboarding's golds count the handling of an exception as a step since 20 December 2026 (owner),
    // after these checks were stored: their measure against today's gold is a little higher than the stored one.
    assert.equal(round(b.value), NOW[r.run] ?? r.storedScore, r.run);
    assert.equal(round(b.value), round(score(GOLD[r.case]!, model).systemAccuracy), r.run);
  }
});
const NOW: Record<string, number> = { '83c84c71': 0.9583, bb2dd8ee: 0.9583, eeb4b6c1: 0.9545, '5d0c103c': 0.9545 };

// What the two checks after the twenty-fourth release lost, against the check before it (a1ced6ea, 18 December).
test('the checks before and after the release, step by step', () => {
  const lines = (run: string) => applicationsLines(applicationsBreakdown(GOLD['ap-invoice']!, AP.find(r => r.run === run)!));
  assert.deepEqual(lines('a1ced6ea'), [
    'Applications: 88.9% over 21 matched steps; 4 steps lose points',
    '  0.67 Log invoice; missing: AP shared mailbox',
    '  0.50 Raise vendor master request (read as "Request vendor master change"); missing: AP tracker',
    '  0.00 Approve non-PO invoice; missing: AP shared mailbox',
    '  0.50 Enter non-PO invoice; missing: SharePoint library "AP Invoices"',
  ]);
  assert.deepEqual(lines('cbcdb25f'), [
    'Applications: 82.5% over 19 matched steps; 5 steps lose points; not matched, so not scored: Return invoice to vendor, Request non-PO approval',
    '  0.67 Log invoice; missing: AP shared mailbox',
    '  0.00 Check mandatory fields; extra: AP tracker',
    '  0.50 Raise vendor master request (read as "Raise request and hold invoice"); missing: AP tracker',
    '  0.00 Approve non-PO invoice (read as "Review and approve invoice"); missing: AP shared mailbox',
    '  0.50 Update tracker to Posted (read as "Close record"); extra: SAP S/4HANA',
  ]);
  assert.deepEqual(lines('0b6c4dbc'), [
    'Applications: 83.3% over 19 matched steps; 6 steps lose points; not matched, so not scored: Return invoice to vendor, Request credit note or revised invoice',
    '  0.67 Log invoice; missing: AP shared mailbox',
    '  0.33 Raise vendor master request (read as "Request vendor master change"); missing: AP tracker; extra: SAP S/4HANA',
    '  0.67 Park invoice and request goods receipt (read as "Park invoice for GR"); missing: AP shared mailbox',
    '  0.67 Park invoice and refer variance (read as "Park variance invoice"); missing: AP shared mailbox',
    '  0.00 Approve non-PO invoice; missing: AP shared mailbox',
    '  0.50 Update tracker to Posted (read as "Close record"); extra: SAP S/4HANA',
  ]);
});

// Every loss in every ap-invoice check on the platform key, counted by kind: the ones the release's two checks show
// are all in the checks before it, and the mailbox is the most frequent.
test('every loss of the 17 checks on the platform key, by kind: none is new in the two after the release', () => {
  const platform = AP.filter(r => r.key.startsWith('platform'));
  assert.equal(platform.length, 17);
  const count = new Map<string, { before: number; after: number }>();
  for (const r of platform) {
    const b = applicationsBreakdown(GOLD['ap-invoice']!, r);
    const kinds = [
      ...b.losses.flatMap(l => [...l.missing.map(m => `${l.gold}: no ${m}`), ...l.extra.map(e => `${l.gold}: adds ${e}`)]),
      ...b.unmatched.map(u => `not matched: ${u}`),
    ];
    for (const k of new Set(kinds)) {
      const c = count.get(k) ?? { before: 0, after: 0 };
      if (AFTER.includes(r.run)) c.after++; else c.before++;
      count.set(k, c);
    }
  }
  const of = (k: string) => count.get(k) ?? { before: 0, after: 0 };
  // In both checks after the release, and in most before it.
  assert.deepEqual(of('Log invoice: no AP shared mailbox (Microsoft 365)'), { before: 15, after: 2 });
  assert.deepEqual(of('Approve non-PO invoice: no AP shared mailbox (Microsoft 365)'), { before: 13, after: 2 });
  assert.deepEqual(of('not matched: Return invoice to vendor'), { before: 12, after: 2 });
  assert.deepEqual(of('Raise vendor master request: no AP tracker (Excel on SharePoint)'), { before: 10, after: 2 });
  assert.deepEqual(of('Update tracker to Posted: adds SAP S/4HANA'), { before: 9, after: 2 });
  // Gone in both checks after the release, though in most before it.
  assert.deepEqual(of('Enter non-PO invoice: no SharePoint library "AP Invoices"'), { before: 12, after: 0 });
  // Every loss of the two checks after the release is a kind seen before it, but one step not matched.
  const onlyAfter = [...count].filter(([, c]) => c.after > 0 && c.before === 0).map(([k]) => k);
  assert.deepEqual(onlyAfter, ['not matched: Request credit note or revised invoice']);
});

test('the means: before the release 88.6% over seven checks since 23 November, after it 82.9% over two', () => {
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const since = AP.filter(r => r.key.startsWith('platform') && r.date >= '2026-11-23');
  assert.equal(round(mean(since.filter(r => !AFTER.includes(r.run)).map(r => r.storedScore))), 0.8864);
  assert.equal(round(mean(since.filter(r => AFTER.includes(r.run)).map(r => r.storedScore))), 0.829);
  // Before 23 November, on the same key, two checks were lower still (the reading split's first days).
  assert.deepEqual(AP.filter(r => r.key.startsWith('platform') && r.storedScore < 0.85).map(r => [r.run, r.storedScore]),
    [['d714b013', 0.7143], ['f35d6983', 0.8083], ['cbcdb25f', 0.8246], ['0b6c4dbc', 0.8333]]);
});

test('the flow merge: a member that says the work is done by email states the mailbox group', () => {
  assert.match(mergeFlow.instructions, /"systems" are all the system groups used in it\. Use only what members state, in their "systems" or in their words: a member that says the work is done by email \(an email sent to someone, or an approval given by reply\), or that it starts by opening the email that brings the case \(an invoice received by email\), states the mailbox group\./);
  // The systems paragraph's rule for a generic "email" stays.
  assert.match(mergeFlow.instructions, /A generic "email" belongs to the mailbox the process uses\./);
});
