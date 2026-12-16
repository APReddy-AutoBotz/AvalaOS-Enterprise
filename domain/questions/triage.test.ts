import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { addQuestion, closeQuestions, deferQuestion, routeException, setAccessStatus } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from './triage.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const src = [{ sourceId: 'call-1', locator: {}, excerpt: 'q' }];

function messy(): ProcessModel {
  let m = gold();
  const sap = m.systems.find(s => /SAP/.test(s.name))!;
  // The shape a live extraction gives: one question per SAP transaction, a question about a figure that is known, broad questions.
  m.systems = m.systems.map(s => s.id !== sap.id ? s : { ...s, access: [...s.access, { method: 'ui', name: 'MIRO', operations: ['enter invoice'], access: 'unknown', status: 'stated', sources: src }, { method: 'ui', name: 'FB60', operations: ['post non-PO invoice'], access: 'unknown', status: 'stated', sources: src }] });
  m = addQuestion(m, { target: { kind: 'system', id: sap.id, field: 'access' }, question: 'Is MIRO available for use from SAP?' }).model;
  m = addQuestion(m, { target: { kind: 'system', id: sap.id, field: 'access' }, question: 'Is FB60 available for use from SAP?' }).model;
  const vol = m.meta.metrics.find(x => x.kind === 'volume')!;
  m = addQuestion(m, { target: { kind: 'metric', id: vol.id, field: 'value' }, question: 'Monthly invoice volume is unknown.' }).model;
  m = addQuestion(m, { target: { kind: 'meta' }, question: 'Is SAP configured with the same price tolerance as the AP policy?' }).model;
  m = addQuestion(m, { target: { kind: 'meta' }, question: 'Is the S/4 attachment API active in this landscape?' }).model;
  return m;
}

test('triage merges per-system questions, sets aside what the model already answers, and groups by what an answer changes', () => {
  const m = messy();
  const t = triage(m, assessProcess(m));
  const sap = m.systems.find(s => /SAP/.test(s.name))!;
  const sapItems = t.items.filter(i => i.target.kind === 'system' && i.target.id === sap.id);
  assert.equal(sapItems.length, 1, 'one question for all SAP interfaces');
  assert.equal(sapItems[0].kind, 'access');
  assert.ok(sapItems[0].interfaces!.some(x => /MIRO/.test(x.label)) && sapItems[0].interfaces!.some(x => /FB60/.test(x.label)));
  assert.ok(sapItems[0].questionIds.length >= 2, 'every stored SAP access question is covered');
  assert.equal(sapItems[0].owner, 'it');
  assert.ok(t.alreadyKnown.some(k => /Monthly invoice volume/.test(k.question)));
  assert.equal(t.items.find(i => /price tolerance/.test(i.question))!.owner, 'finance');
  const api = t.items.find(i => /attachment API/.test(i.question))!;
  assert.deepEqual([api.owner, api.group], ['it', 'decides']);
  assert.ok(t.items.length < t.raw, `${t.items.length} to answer of ${t.raw} raised`);
  const order = t.items.map(i => i.group);
  assert.deepEqual(order, [...order].sort((a, b) => ['decides', 'signoff', 'detail'].indexOf(a) - ['decides', 'signoff', 'detail'].indexOf(b)));
});

test('answering removes items: interfaces settled, questions closed, exceptions routed, deferred items go last with their owner', () => {
  let m = messy();
  const sap = m.systems.find(s => /SAP/.test(s.name))!;
  let t = triage(m, assessProcess(m));
  const item = t.items.find(i => i.key === `system:${sap.id}`)!;
  for (const x of item.interfaces!) m = setAccessStatus(m, { systemId: sap.id, index: x.index, access: 'confirmed' }).model;
  m = closeQuestions(m, { questionIds: item.questionIds, answer: 'All confirmed by the SAP team.' }).model;
  m = closeQuestions(m, { questionIds: t.alreadyKnown.map(k => k.questionId), answer: 'Already recorded in the model.' }).model;
  t = triage(m, assessProcess(m));
  assert.equal(t.items.some(i => i.key === `system:${sap.id}`), false);
  assert.equal(t.alreadyKnown.length, 0);

  const route = t.items.find(i => i.target.kind === 'exception');
  if (route) {
    m = routeException(m, { exceptionId: route.target.id!, roleId: m.roles[0].id }).model;
    assert.equal(triage(m, assessProcess(m)).items.some(i => i.key === route.key), false);
  }
  const tol = t.items.find(i => /price tolerance/.test(i.question))!;
  m = deferQuestion(m, { questionIds: tol.questionIds, owner: 'Finance Controller' }).model;
  const after = triage(m, assessProcess(m));
  const deferred = after.items.find(i => /price tolerance/.test(i.question))!;
  assert.deepEqual([deferred.deferred, deferred.assignedTo], [true, 'Finance Controller']);
  assert.equal(after.items.at(-1)!.deferred, true);
});

test('a gap without a stored question can be deferred: it is recorded as a question with its owner', () => {
  const m = gold();
  const t = triage(m, assessProcess(m));
  const gap = t.items.find(i => i.questionIds.length === 0)!;
  const next = deferQuestion(m, { questionIds: [], owner: 'AP Team Lead', gap: { target: gap.target, question: gap.question } }).model;
  const q = next.openQuestions.at(-1)!;
  assert.deepEqual([q.status, q.owner, q.question], ['deferred', 'AP Team Lead', gap.question]);
});

test('notes: questions and notes become segments; findings become proposals that fit each question, or are dropped', async () => {
  const { notesSegments, proposalsFrom } = await import('./notes.ts');
  const m = messy();
  const t = triage(m, assessProcess(m));
  const sap = t.items.find(i => i.kind === 'access')!;
  const free = t.items.find(i => /price tolerance/.test(i.question))!;
  const items = [sap, free];
  const { segments, ids } = notesSegments(m, items, 'MIRO can be used by the bot user.\n\nFB60 is not available to us.\n\nWe will align SAP to the 2% policy next month.');
  assert.deepEqual(segments.map(s => s.id), ['q:1', 'q:2', 'n:1', 'n:2', 'n:3']);
  assert.match(segments[0].text, /Interface \d+: UI: MIRO/);
  const miro = sap.interfaces!.find(x => /MIRO/.test(x.label))!.index, fb60 = sap.interfaces!.find(x => /FB60/.test(x.label))!.index;
  const f = (questionId: string, value: string, iface: string, segmentId: string) => ({ questionId, value, interface: iface, certainty: 'stated' as const, segmentId, excerpt: 'quoted' });
  const props = proposalsFrom(m, items, ids, [
    f('1', 'confirmed', String(miro), 'n:1'), f('1', 'confirmed_absent', String(fb60), 'n:2'), f('1', 'maybe', String(miro), 'n:1'),
    f('2', 'SAP will be aligned to the 2% policy next month.', '', 'n:3'), f('2', 'from the question', '', 'q:2'), f('9', 'x', '', 'n:1'),
  ]);
  assert.equal(props.length, 2);
  const p1 = props.find(p => p.itemKey === sap.key)!;
  assert.deepEqual([p1.answer.statuses![miro], p1.answer.statuses![fb60]], ['confirmed', 'confirmed_absent']);
  assert.match(p1.display, /MIRO: can be used; .*FB60: not available/);
  assert.equal(props.find(p => p.itemKey === free.key)!.answer.text, 'SAP will be aligned to the 2% policy next month.');
});

test('notes: a role answer must name a role of the process', async () => {
  const { notesSegments, proposalsFrom } = await import('./notes.ts');
  const m = gold();
  const t = triage(m, assessProcess(m));
  const route = t.items.find(i => i.kind === 'role');
  if (!route) return;
  const { ids } = notesSegments(m, [route], 'The AP Team Lead handles those.');
  const ok = proposalsFrom(m, [route], ids, [{ questionId: '1', value: 'AP Team Lead', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'The AP Team Lead handles those.' }]);
  assert.equal(ok[0].display, 'AP Team Lead');
  assert.equal(proposalsFrom(m, [route], ids, [{ questionId: '1', value: 'The night shift', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'x' }]).length, 0);
});

// The owner, 24 November 2026: the assessment does not route through a device (NON_INTEGRABLE in
// domain/assess/scoring.ts, today a scanner), so its access question cannot change the recommendation.
// It is still asked, for the documents, grouped as Detail and without "Assessment: N steps use it".
test('a device\'s access question is still asked, as Detail, without the assessment among what it affects', () => {
  const m = gold();
  const items = triage(m, assessProcess(m)).items;
  const scanner = items.find(i => i.key === 'system:sys-scanner')!;
  assert.ok(scanner, 'still asked');
  assert.equal(scanner.group, 'detail');
  assert.deepEqual(scanner.affects, ['PDD 2.2 Applications']);
  assert.equal(scanner.uses, undefined);
  // An application the assessment does route through keeps its group.
  assert.equal(items.find(i => i.key === 'system:sys-sap')!.group, 'decides');
  // The same application recorded as another kind, used by the same step, would change the recommendation.
  const asOther: ProcessModel = { ...m, systems: m.systems.map(s => (s.id === 'sys-scanner' ? { ...s, kind: 'other' as const } : s)) };
  const other = triage(asOther, assessProcess(asOther)).items.find(i => i.key === 'system:sys-scanner')!;
  assert.equal(other.group, 'decides');
  assert.match(other.affects[0]!, /^Assessment: 1 step uses it$/);
});

// Review chat's walk, 28 November 2026: "Process objective is unknown." and "Process owner is unknown." read as
// statements on Discovery's cards. A gap is asked as a question; the documents keep the label as their note.
test('a gap is asked as a question; a stored question whose text is exactly its label too; groups and stored text unchanged', async () => {
  const { gaps, gapWording } = await import('../processModel/selectors.ts');
  const unknown = { value: null, status: 'unknown' as const, sources: [] };
  const g = gold();
  const gw = g.gateways.find(x => x.type === 'exclusive')!;
  const first = g.flows.find(f => f.from === gw.id)!;
  let m: ProcessModel = { ...g, meta: { ...g.meta, objective: unknown, owner: unknown, metrics: [...g.meta.metrics, { ...g.meta.metrics[0]!, id: 'm-x', label: 'Invoices per month', value: null, range: undefined }] },
    flows: g.flows.filter(f => f.from !== gw.id || f === first), openQuestions: [] };
  const byTarget = (k: string) => gaps(m).find(x => `${x.target.kind}:${x.target.id ?? ''}:${x.target.field ?? ''}` === k)!;
  const wording = {
    'meta::objective': ['Process objective is unknown.', 'What is the objective of this process as a whole?'],
    'meta::owner': ['Process owner is unknown.', 'Who owns this process as a whole?'],
    'metric:m-x:value': ['Invoices per month is unknown.', 'What is the figure for "Invoices per month"?'],
    [`gateway:${gw.id}:`]: [`Decision "${gw.question}" has only one outcome.`, `What other outcomes does the decision "${gw.question}" have?`],
  };
  for (const [k, [label, question]] of Object.entries(wording)) assert.deepEqual([byTarget(k).label, byTarget(k).question], [label, question], k);
  // A gap whose label is already a question keeps it.
  for (const x of gaps(m).filter(y => y.kind === 'step_without_role' || y.kind === 'step_without_system' || y.kind === 'system_access_unknown')) assert.equal(x.question, x.label);
  const t = triage(m, assessProcess(m));
  const item = (q: string) => t.items.find(i => i.question === q);
  for (const [, [label, question]] of Object.entries(wording)) {
    assert.ok(item(question), question);
    assert.ok(!item(label!), `not asked as "${label}"`);
  }
  assert.equal(item('Who owns this process as a whole?')!.group, 'signoff');
  // A figure's question stored by a reading with the label as its text: asked as the question, stored text unchanged.
  m = addQuestion(m, { target: { kind: 'metric', id: 'm-x', field: 'value' }, question: 'Invoices per month is unknown.' }).model;
  const t2 = triage(m, assessProcess(m));
  const stored = t2.items.find(i => i.target.kind === 'metric' && i.target.id === 'm-x')!;
  assert.equal(stored.question, 'What is the figure for "Invoices per month"?');
  assert.equal(stored.questionIds.length, 1, 'the stored question, not the gap');
  assert.equal(m.openQuestions.at(-1)!.question, 'Invoices per month is unknown.');
  assert.equal(stored.group, t.items.find(i => i.target.kind === 'metric' && i.target.id === 'm-x')!.group);
  // A stored question in other words is asked in its own words.
  const other = addQuestion(m, { target: { kind: 'meta', field: 'owner' }, question: 'Who signs off the process?' }).model;
  assert.ok(triage(other, assessProcess(other)).items.some(i => i.question === 'Who signs off the process?'));
  assert.equal(gapWording(m, { kind: 'step', id: 'x' }), null);
});

// Review chat's walk of preview 295, 1 December 2026: a call's end reading took "The HR coordinator owns scheduling the
// orientation meetings." as the answer to "Who owns this process?". The process-wide questions say they mean the whole
// process; reading answers from notes (Closing the gaps, a call, Discovery) is sent the same words.
test('the process-wide gaps ask about the process as a whole, and notes are read against those words', async () => {
  const { notesSegments } = await import('./notes.ts');
  const unknown = { value: null, status: 'unknown' as const, sources: [] };
  const g = gold();
  const m: ProcessModel = { ...g, meta: { ...g.meta, owner: unknown, objective: unknown }, openQuestions: [] };
  const t = triage(m, assessProcess(m));
  const owner = t.items.find(i => i.target.kind === 'meta' && i.target.field === 'owner')!;
  const objective = t.items.find(i => i.target.kind === 'meta' && i.target.field === 'objective')!;
  assert.equal(owner.question, 'Who owns this process as a whole?');
  assert.equal(objective.question, 'What is the objective of this process as a whole?');
  const sent = notesSegments(m, [owner, objective], 'The HR coordinator owns scheduling the orientation meetings.').segments.map(x => x.text).join('\n');
  assert.match(sent, /Who owns this process as a whole\?/);
  assert.match(sent, /What is the objective of this process as a whole\?/);
});

// Found by the walk from an answer to the documents (13 December 2026): on a process whose approach is already decided,
// "Not known, ask someone" on a step's fact stored the question as left with someone, and the choice was asked again
// as if nobody had been asked, the stored question listed apart in words.
test('a decided step\'s fact left with someone stays with them, asked once, and is still answered by a choice', async () => {
  const { decideApproach } = await import('../processModel/patch.ts');
  const { buildAnswer } = await import('./answer.ts');
  const m = decideApproach(JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8')) as ProcessModel, { approach: 'rpa', reason: 'Made-up: one RPA platform', by: null, at: '2026-12-13T00:00:00.000Z' }).model;
  const item = triage(m, assessProcess(m)).items.find(i => i.kind === 'choice')!;
  assert.ok(item, 'a decided process asks a step\'s fact by a choice');
  const left = deferQuestion(m, { questionIds: [], owner: 'Made-up SAP Basis lead', gap: { target: item.target, question: item.question } }).model;
  const items = triage(left, assessProcess(left)).items;
  const same = items.filter(i => i.target.kind === item.target.kind && i.target.id === item.target.id && i.target.field === item.target.field);
  assert.equal(same.length, 1, 'asked once');
  assert.deepEqual([same[0]!.kind, same[0]!.deferred, same[0]!.assignedTo], ['choice', true, 'Made-up SAP Basis lead']);
  // The person it was left with answers by the choice: the fact is set and the stored question closed.
  const answered = buildAnswer(same[0]!, left, { pick: same[0]!.choices![0]![0] })!.op(left).model;
  assert.ok(answered.openQuestions.filter(q => same[0]!.questionIds.includes(q.id)).every(q => q.status === 'answered'));
  assert.equal(triage(answered, assessProcess(answered)).items.some(i => i.key === same[0]!.key), false);
});
