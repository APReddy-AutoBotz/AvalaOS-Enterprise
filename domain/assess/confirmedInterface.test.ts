// The assessment's line after a person confirms an application's interfaces (#451's finding, review of 12 December
// 2026). On the invoice sample, confirming SAP's three interfaces made the line "SAP S/4HANA has a confirmed API, but
// it is not known to cover this work" quote "But we have not activated it in our Gateway." and "Available in the
// product, not available in our landscape.": the passages the reading kept for the supplier invoice API, which a
// person's confirmation does not remove. Now an interface the sources confirm is quoted first, and one only a person
// confirmed is said to be so and quotes nothing. No score changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from './process.ts';
import { triage } from '../questions/triage.ts';
import { planQuestions } from '../questions/firstList.ts';
import { buildAnswer } from '../questions/answer.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const NOT_ON = /not activated|not available in our landscape/i;

/** The sample with SAP's three unconfirmed interfaces confirmed by a person, as Closing the gaps and Discovery record it. */
function sapConfirmed(): ProcessModel {
  const item = planQuestions(triage(gold, assessProcess(gold)), gold).now.find(i => i.target.kind === 'system' && i.target.id === 'sys-sap')!;
  return buildAnswer(item, gold, { statuses: Object.fromEntries(item.interfaces!.map(x => [x.index, 'confirmed' as const])) })!.op(gold).model;
}
const iface = (m: ProcessModel, stepId: string) => {
  const api = assessProcess(m).steps.find(r => r.stepId === stepId)!.scores.find(x => x.approach === 'api')!;
  return { factor: api.factors.find(f => f.id === 'interface')!, score: api.score };
};

test('after a person confirms SAP\'s interfaces, no line quotes a passage that said one was not switched on', () => {
  const m = sapConfirmed();
  assert.ok(m.systems.find(s => s.id === 'sys-sap')!.access.some(a => a.status === 'user-confirmed' && a.sources.some(r => NOT_ON.test(r.excerpt))),
    'the confirmed record still holds the passages it was read from, so the line must not quote them');
  for (const r of assessProcess(m).steps) {
    for (const s of r.scores) for (const f of s.factors.filter(x => x.id === 'interface')) {
      for (const q of f.sources) assert.doesNotMatch(q.excerpt, NOT_ON, `${r.stepId}: ${f.text}`);
    }
  }
});

test('the step the confirmed API covers says a person confirmed it, and quotes nothing for it; the score is as before the fix', () => {
  const { factor, score } = iface(sapConfirmed(), 's-post');
  assert.equal(factor.text, 'SAP S/4HANA has an API covering this work, confirmed by a person');
  assert.deepEqual(factor.sources, []);
  assert.equal(score, 72);
});

test('a step that no confirmed API is known to cover quotes the interface the sources confirm, as before the answer', () => {
  const before = iface(gold, 's-miro').factor;
  const after = iface(sapConfirmed(), 's-miro').factor;
  assert.equal(after.text, 'SAP S/4HANA has a confirmed API, but it is not known to cover this work');
  assert.deepEqual(after.sources.map(r => r.excerpt), before.sources.map(r => r.excerpt));
  assert.match(after.sources[0]!.excerpt, /API_PURCHASEORDER_PROCESS_SRV/);
});

test('an application whose only confirmed API a person confirmed says so, with no quote', () => {
  // The sample with SAP's two interfaces the sources confirm set back to "reported": only the person's three remain.
  const m = sapConfirmed();
  const sap = m.systems.find(s => s.id === 'sys-sap')!;
  const only: ProcessModel = { ...m, systems: m.systems.map(s => (s.id !== sap.id ? s : { ...s, access: s.access.map(a => (a.method === 'api' && a.status !== 'user-confirmed' ? { ...a, access: 'reported' as const } : a)) })) };
  const { factor } = iface(only, 's-miro');
  assert.equal(factor.text, 'SAP S/4HANA has an API confirmed by a person, but it is not known to cover this work');
  assert.deepEqual(factor.sources, []);
});

test('only the words and quotes change: every score after the answer is as before it, but the covered step\'s', () => {
  const was = assessProcess(gold).steps, now = assessProcess(sapConfirmed()).steps;
  const moved = now.filter(r => JSON.stringify(r.scores.map(x => x.score)) !== JSON.stringify(was.find(x => x.stepId === r.stepId)!.scores.map(x => x.score)));
  assert.deepEqual(moved.map(r => r.stepId), ['s-post']);
});
