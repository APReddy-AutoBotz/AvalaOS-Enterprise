// The handling of an exception is a step in the refunds and onboarding golds, as in ap-invoice's (owner, 20 December
// 2026): refunds "Pass the request to the seller" and "Ask a store manager"; onboarding "Move the start date",
// "Contact the new starter" and "Disable the accounts". Each from its case's own sources. And what the four stored
// checks of these cases (domain/extract/fixtures/stored-small-cases.json) score against the new golds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { validateModel } from '../../domain/processModel/validate.ts';
import { loadCase } from '../run.ts';
import { DEFAULT_TARGETS, score } from '../scorer.ts';

const STEPS: Record<string, { name: string; role: string; systems: string[]; exception: string; quoted: string[] }[]> = {
  refunds: [
    { name: 'Pass the request to the seller', role: 'r-agent', systems: ['sys-returns'], exception: 'x-marketplace', quoted: ['sop'] },
    // The SOP names no application for asking a store manager.
    { name: 'Ask a store manager', role: 'r-agent', systems: [], exception: 'x-outside-window', quoted: ['sop'] },
  ],
  onboarding: [
    // No source names an application for these three.
    { name: 'Move the start date', role: 'r-hr', systems: [], exception: 'x-check-late', quoted: ['sop'] },
    { name: 'Contact the new starter', role: 'r-manager', systems: [], exception: 'x-no-show', quoted: ['sop', 'call-1'] },
    { name: 'Disable the accounts', role: 'r-it', systems: [], exception: 'x-no-show', quoted: ['sop', 'call-1'] },
  ],
};

for (const [id, steps] of Object.entries(STEPS)) {
  test(`${id}: the gold has each exception's handling as a step, with its role, applications and quotes`, () => {
    const { gold } = loadCase(id);
    for (const want of steps) {
      const s = gold.steps.find(x => x.name === want.name);
      assert.ok(s, want.name);
      assert.deepEqual([s.roleIds, s.systemIds, s.exceptionIds], [[want.role], want.systems, [want.exception]], want.name);
      assert.deepEqual(s.sources.map(r => r.sourceId), want.quoted, want.name);
      assert.ok(gold.exceptions.some(x => x.id === want.exception), want.exception);
    }
    // Every step, the new ones too, can be reached from the start, and every exception's handling is a step.
    const v = validateModel(gold);
    assert.deepEqual(v.issues.filter(i => i.code === 'UNREACHABLE'), []);
    for (const x of gold.exceptions) assert.ok(gold.steps.some(s => s.exceptionIds.includes(x.id) && s.sources.some(r => x.sources.some(q => q.excerpt === r.excerpt))), x.id);
  });
}

// The stored checks, against the new golds. Only the steps, roles and applications are kept in the fixture: the gold
// change moves the step measures and, through the steps now matched, roles and applications; nothing else.
interface Stored { run: string; case: string; storedStepPrecision: number; roles: { id: string; name: string }[]; systems: { id: string; name: string; kind: string }[]; steps: { id: string; name: string; roleIds: string[]; systemIds: string[] }[] }
const RUNS: Stored[] = JSON.parse(fs.readFileSync(new URL('../../domain/extract/fixtures/stored-small-cases.json', import.meta.url), 'utf8')).runs;
const model = (r: Stored) => ({
  meta: { metrics: [], objective: { value: null, status: 'unknown' }, owner: { value: null, status: 'unknown' } },
  roles: r.roles.map(x => ({ ...x, sources: [] })), systems: r.systems.map(x => ({ ...x, access: [], sources: [] })),
  steps: r.steps.map(s => ({ ...s, sources: [] })), rules: [], exceptions: [], openQuestions: [], conflicts: [],
}) as unknown as ProcessModel;
const pct = (x: number) => Math.round(x * 1000) / 10;

test('the four stored checks: step precision against the new golds', () => {
  const rows = RUNS.map(r => {
    const card = score(loadCase(r.case).gold, model(r));
    return [r.case, r.run, pct(r.storedStepPrecision), pct(card.stepPrecision), pct(card.stepRecall), card.extraSteps];
  });
  assert.deepEqual(rows, [
    ['onboarding', '83c84c71', 75, 100, 100, []],
    ['onboarding', 'bb2dd8ee', 69.2, 92.3, 100, ['Notify background check complete']],
    ['refunds', 'eeb4b6c1', 81.8, 100, 100, []],
    ['refunds', '5d0c103c', 75, 91.7, 100, ['Review refunds report']],
  ]);
  // The 90% step precision target (DEFAULT_TARGETS): all four failed it; all four pass it now.
  assert.equal(DEFAULT_TARGETS.stepPrecision, 0.9);
  assert.ok(RUNS.every(r => r.storedStepPrecision < DEFAULT_TARGETS.stepPrecision));
  assert.ok(RUNS.every(r => score(loadCase(r.case).gold, model(r)).stepPrecision >= DEFAULT_TARGETS.stepPrecision));
});

test('the four stored checks: roles unchanged, applications up a little, as the new steps are matched', () => {
  const rows = RUNS.map(r => {
    const card = score(loadCase(r.case).gold, model(r));
    return [r.run, pct(card.roleAccuracy), pct(card.systemAccuracy)];
  });
  assert.deepEqual(rows, [['83c84c71', 100, 95.8], ['bb2dd8ee', 100, 95.8], ['eeb4b6c1', 100, 95.5], ['5d0c103c', 100, 95.5]]);
});
