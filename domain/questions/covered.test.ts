// Rules in domain/questions that no test named until night 2, item 7: closed gaps, the objective-and-owner matter,
// a conflict's value, the ways-in choice, how to answer, the first list's weight and cover, the interview's
// "not known" and heading, and the choices for a step fact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { gaps } from '../processModel/selectors.ts';
import { reopenQuestions } from '../processModel/patch.ts';
import { assessProcess } from '../assess/process.ts';
import { triage, type TriageItem } from './triage.ts';
import { record, choicesFor } from './answer.ts';
import { closingQuestion, closedByPerson, gapClosed, openGapsOf, untrackedOpenGaps, NEVER_CLOSED } from './closedGaps.ts';
import { matterOf, sameMatter } from './matter.ts';
import { conflictValue } from './conflictValue.ts';
import { NO_WAY_IN, NO_WAY_IN_NOTE, settlesWaysIn, waysEdit, waysInterfaces, waysMissing, waysNote, WAYS_NEED_API_OR_SCREENS } from './ways.ts';
import { howToAnswer } from './packs.ts';
import { coveredBy, weightFor } from './firstList.ts';
import { questionHeading, saysNotKnown } from './interview.ts';

const gold = (): ProcessModel => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const itemsOf = (m: ProcessModel) => triage(m, assessProcess(m)).items;
const item = (over: Partial<TriageItem> & Pick<TriageItem, 'key' | 'target' | 'question'>): TriageItem =>
  ({ questionIds: [], kind: 'free', group: 'decides', affects: [], ...over }) as TriageItem;

test('closed gaps: a gap a person answered is closed, left out of the open lists, and open again when reopened', () => {
  const m = gold();
  const g = gaps(m).find(x => x.kind === 'step_without_role')!;
  assert.equal(closedByPerson(m, g.target), false);
  assert.ok(openGapsOf(m).some(x => x.label === g.label));
  assert.ok(untrackedOpenGaps(m).some(x => x.label === g.label));
  const gapItem = itemsOf(m).find(i => i.target.kind === g.target.kind && i.target.id === g.target.id && i.target.field === g.target.field)!;
  const closed = record(gapItem, 'Not applicable to this process.')(m).model;
  const q = closingQuestion(closed, g.target)!;
  assert.equal(q.answer, 'Not applicable to this process.');
  assert.ok(closedByPerson(closed, g.target) && gapClosed(closed, g));
  assert.ok(!openGapsOf(closed).some(x => x.label === g.label));
  assert.ok(!untrackedOpenGaps(closed).some(x => x.label === g.label));
  const reopened = reopenQuestions(closed, { questionIds: [q.id] }).model;
  assert.equal(closedByPerson(reopened, g.target), false);
  assert.ok(openGapsOf(reopened).some(x => x.label === g.label));
});

test('closed gaps: an application\'s access is never closed by words, even with an answered question on it', () => {
  const m = gold();
  const access = gaps(m).find(x => x.kind === 'system_access_unknown')!;
  assert.ok(NEVER_CLOSED.has(access.kind));
  const accessItem = itemsOf(m).find(i => i.target.kind === 'system' && i.target.id === access.target.id)!;
  const answered = record({ ...accessItem, questionIds: [] }, 'They said it is fine.')(m).model;
  assert.ok(closedByPerson(answered, access.target), 'a stored question on it is answered');
  assert.equal(gapClosed(answered, access), false, 'but the gap is not closed');
  assert.ok(openGapsOf(answered).some(x => x.label === access.label));
});

test('the matter: the structured objective or owner, or a free question asking for it alone; anything else is no matter', () => {
  assert.equal(matterOf({ target: { kind: 'meta', field: 'objective' }, text: 'x' }), 'objective');
  assert.equal(matterOf({ target: { kind: 'meta', field: 'owner' }, text: 'x' }), 'owner');
  assert.equal(matterOf({ target: { kind: 'meta' }, text: 'What is the objective of this process?' }), 'objective');
  assert.equal(matterOf({ target: { kind: 'meta' }, text: 'Who owns this process as a whole?' }), 'owner');
  assert.equal(matterOf({ target: { kind: 'meta' }, text: 'What is the objective and who owns it?' }), null);
  assert.equal(matterOf({ target: { kind: 'meta', field: 'name' }, text: 'Who is the owner?' }), null, 'another field');
  assert.equal(matterOf({ target: { kind: 'step', id: 's-1' }, text: 'Who is the owner?' }), null, 'a step');
  assert.equal(matterOf({ text: 'Who is the owner?' }), null, 'no target');
  assert.ok(sameMatter({ target: { kind: 'meta', field: 'owner' }, text: '' }, { target: { kind: 'meta' }, text: 'Who is the process owner?' }));
  assert.ok(!sameMatter({ target: { kind: 'meta', field: 'owner' }, text: '' }, { target: { kind: 'meta', field: 'objective' }, text: '' }));
  assert.ok(!sameMatter({ target: { kind: 'meta' }, text: 'Why?' }, { target: { kind: 'meta' }, text: 'Why?' }), 'two questions about neither are not one matter');
});

test('a conflict\'s value: a figure\'s number, a single-text field\'s words, nothing for the rest', () => {
  const m = gold();
  const onMetric = { id: 'k', target: { kind: 'metric' as const, id: 'm-1', field: 'value' }, summary: 's', values: [] } as never;
  assert.deepEqual(conflictValue(m, onMetric, '9,000 to 10,000 per month'), { value: 9000 });
  assert.deepEqual(conflictValue(m, onMetric, 'about -2.5 a day'), { value: -2.5 });
  assert.deepEqual(conflictValue(m, onMetric, 'nine thousand'), {}, 'no digits, no value');
  const onName = { id: 'k', target: { kind: 'step' as const, id: 's-check', field: 'name' }, summary: 's', values: [] } as never;
  assert.deepEqual(conflictValue(m, onName, 'Check the fields'), { value: 'Check the fields' });
  const onRoles = { id: 'k', target: { kind: 'step' as const, id: 's-check', field: 'roleIds' }, summary: 's', values: [] } as never;
  assert.deepEqual(conflictValue(m, onRoles, 'The clerk'), {}, 'a list is not written from words');
  const onMeta = { id: 'k', target: { kind: 'meta' as const, field: 'owner' }, summary: 's', values: [] } as never;
  assert.deepEqual(conflictValue(m, onMeta, 'The AP lead'), {}, 'the brief\'s fields are written by their own edit');
});

test('ways in: six unknown; only the API or the screens, or "No way in", settle it; the words and the edit follow', () => {
  assert.deepEqual(waysInterfaces().map(w => [w.index, w.label, w.access]), [[0, 'API', 'unknown'], [1, 'Screens', 'unknown'], [2, 'File', 'unknown'], [3, 'Database', 'unknown'], [4, 'Event', 'unknown'], [5, 'Email', 'unknown']]);
  assert.equal(settlesWaysIn({}), false);
  assert.equal(settlesWaysIn({ statuses: { 5: 'confirmed_absent' } }), false, 'email alone');
  assert.equal(waysMissing({ statuses: { 5: 'confirmed_absent' } }), WAYS_NEED_API_OR_SCREENS);
  assert.equal(waysMissing({}), null, 'nothing chosen: nothing to say');
  assert.equal(waysNote({ statuses: { 5: 'confirmed_absent' } }), null);
  assert.equal(waysEdit('sys-sap', { statuses: { 5: 'confirmed_absent' } }), null);
  assert.ok(settlesWaysIn({ statuses: { 1: 'confirmed' } }));
  assert.equal(waysNote({ statuses: { 0: 'reported', 5: 'confirmed_absent' } }), 'Ways in: API exists, not confirmed for use; Email not available.');
  assert.equal(waysNote({ pick: NO_WAY_IN }), NO_WAY_IN_NOTE);
  const m = gold();
  const sys = 'sys-workday';
  const two = waysEdit(sys, { statuses: { 0: 'confirmed', 2: 'reported' } })!;
  assert.equal(two.length, 2);
  const after = two.reduce((x, op) => op(x).model, m);
  const access = after.systems.find(s => s.id === sys)!.access;
  assert.ok(access.some(a => a.method === 'api' && a.access === 'confirmed') && access.some(a => a.method === 'file' && a.access === 'reported'));
  const none = waysEdit(sys, { pick: NO_WAY_IN })!.reduce((x, op) => op(x).model, m).systems.find(s => s.id === sys)!;
  assert.ok(none.access.some(a => a.method === 'api' && a.access === 'confirmed_absent') && none.access.some(a => a.method === 'ui' && a.access === 'confirmed_absent'));
  assert.equal(none.uiAllowed?.value, false);
});

test('how to answer: one line for each kind, naming the process\'s own roles and applications', () => {
  const m = gold();
  const base = { key: 'k', target: { kind: 'meta' as const }, question: 'q' };
  assert.match(howToAnswer(item({ ...base, kind: 'role' }), m), /^Name the role, for example one of: .*AP Clerk/);
  assert.equal(howToAnswer(item({ ...base, kind: 'role' }), { ...m, roles: [] }), 'Name the role.');
  assert.match(howToAnswer(item({ ...base, kind: 'system' }), m), /SAP S\/4HANA/);
  assert.equal(howToAnswer(item({ ...base, kind: 'system' }), { ...m, systems: [] }), 'Name the application.');
  assert.match(howToAnswer(item({ ...base, kind: 'number' }), m), /^A number, with its unit/);
  assert.equal(howToAnswer(item({ ...base, kind: 'access', interfaces: [{ index: 0, label: 'API', access: 'unknown' }, { index: 1, label: 'Screens', access: 'unknown' }] }), m), 'For each, say whether it can be used, exists but is not confirmed, or is not available: API; Screens.');
  assert.match(howToAnswer(item({ ...base, kind: 'ways' }), m), /"No way in"/);
  assert.equal(howToAnswer(item({ ...base, kind: 'text' }), m), 'In your own words.');
  assert.match(howToAnswer(item({ ...base, kind: 'free' }), m), /say who confirmed it/);
  assert.equal(howToAnswer(item({ ...base, kind: 'choice', choices: [['yes', 'Yes'], ['no', 'No']] }), m), 'One of: Yes, No.');
});

test('the first list\'s weight: the objective and owner first, then an application by its steps, then a figure, then the rest', () => {
  const objective = item({ key: 'gap:unknown_value:meta::objective', target: { kind: 'meta', field: 'objective' }, question: 'What is the objective of this process as a whole?', kind: 'text' });
  assert.equal(weightFor(objective), 1000);
  assert.equal(weightFor(item({ key: 's', target: { kind: 'system', id: 'sys-sap', field: 'access' }, question: 'q', uses: 3 })), 230);
  assert.equal(weightFor(item({ key: 'f', target: { kind: 'metric', field: 'volume' }, question: 'q' })), 150);
  assert.equal(weightFor(item({ key: 'o', target: { kind: 'meta' }, question: 'q', also: [{} as never, {} as never] })), 110);
  assert.equal(weightFor(item({ key: 'd', target: { kind: 'meta' }, question: 'q', group: 'detail' as never })), 0);
  // Documenting it as it is: sign-off questions lead, the rest weigh nothing.
  assert.equal(weightFor(item({ key: 's', target: { kind: 'system', id: 'x' }, question: 'q', uses: 3 }), { asIs: true }), 0);
  assert.equal(weightFor(item({ key: 'g', target: { kind: 'meta' }, question: 'q', group: 'signoff' as never }), { asIs: true }), 100);
});

test('the first list\'s cover: a free question is covered by the application, figure or route question that asks the same', () => {
  const m = gold();
  const sap = item({ key: 'system:sys-sap', target: { kind: 'system', id: 'sys-sap', field: 'access' }, question: 'Which SAP S/4HANA interfaces can the automation use?', kind: 'access' });
  const time = item({ key: 'q-aht', target: { kind: 'metric', field: 'handling_time' }, question: 'What is the handling time?' });
  const route = item({ key: 'r', target: { kind: 'exception', id: 'x-gstin', field: 'routedToRoleId' }, question: 'Who handles it?' });
  const all = [sap, time, route];
  const free = (question: string) => item({ key: question, target: { kind: 'meta' }, question });
  assert.equal(coveredBy(free('Is there an API in SAP for posting invoices?'), all, m), sap);
  assert.equal(coveredBy(free('How long does one invoice take, the handling time?'), all, m), time);
  assert.equal(coveredBy(free('Who handles a GSTIN mismatch?'), all, m), route);
  assert.equal(coveredBy(free('Is there an API in Workday?'), all, m), null, 'another application');
  assert.equal(coveredBy(free('Why are invoices late?'), all, m), null);
  assert.equal(coveredBy(sap, all, m), null, 'only a free question is covered');
  assert.equal(coveredBy(free('Is there an API in SAP?'), [{ ...sap, deferred: true } as TriageItem], m), null, 'not by a question set aside');
});

test('the interview: "not known" in a short answer only; the heading counts the question and names its group', () => {
  assert.ok(saysNotKnown('No idea, you would have to ask the AP lead.'));
  assert.ok(saysNotKnown("I'm not sure."));
  assert.ok(!saysNotKnown('Two working days.'));
  assert.ok(!saysNotKnown(`I am not sure ${'about the exact figure but the team handles roughly nine thousand invoices every month across all the plants we run '.repeat(1)}`), 'a long answer that says more is read');
  const h = questionHeading(item({ key: 'k', target: { kind: 'meta', field: 'owner' }, question: 'q', kind: 'text' }), 2, 7);
  assert.match(h, /^Question 2 of 7 · \S/);
  const settles = questionHeading(item({ key: 'k', target: { kind: 'system', id: 'sys-sap' }, question: 'q', affects: ['Settles whether the API covers "Post"'] }), 1, 1);
  assert.equal(settles, 'Question 1 of 1 · Settles the decided approach');
});

test('the choices for a step fact: the input\'s forms, what it writes, else yes or no', () => {
  assert.deepEqual(choicesFor('input').map(c => c[0]), ['structured', 'semi_structured', 'unstructured', 'paper']);
  assert.deepEqual(choicesFor('write').map(c => c[0]), ['none', 'record', 'financial', 'irreversible']);
  assert.equal(choicesFor('judgment').length, 2);
});
