import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkItem } from '../workitems/board.ts';
import { asksQuestions, dutyOf, homeSummary, itemsFor, namedOn, needsByProcess, needsFor, openOn, processesFor, questionsLanding, type Person, type ProcessFacts } from './home.ts';

const ba: Person = { userId: 'ba', access: 'editor', canApprove: false, job: 'business_analyst' };
const sa: Person = { userId: 'sa', access: 'editor', canApprove: false, job: 'solution_architect' };
const dev: Person = { userId: 'dev', access: 'editor', canApprove: false, job: 'developer' };
const approver: Person = { userId: 'ap', access: 'viewer', canApprove: true, job: 'approver' };
const viewer: Person = { userId: 'vw', access: 'viewer', canApprove: false, job: null };
const admin: Person = { userId: 'ad', access: 'admin', canApprove: true, job: null };

const proc = (more: Partial<ProcessFacts> = {}): ProcessFacts => ({ id: 'p1', name: 'Vendor invoices', analystId: null, architectId: null, approverId: null, status: 'draft', openQuestions: 3, proposalsWaiting: 5, ...more });

test('a named person gets only their own duty; others do not, even with the matching job', () => {
  const p = proc({ analystId: 'ba', architectId: 'sa', approverId: 'ap' });
  assert.deepEqual(needsFor(ba, [p]).map(n => n.duty), ['analyst']);
  assert.deepEqual(needsFor(sa, [p]).map(n => n.duty), ['architect']);
  assert.deepEqual(needsFor(approver, [p]).map(n => n.duty), ['approver']);
  assert.deepEqual(needsFor({ ...ba, userId: 'other-ba' }, [p]), []);
  assert.equal(needsFor(ba, [p])[0]!.unassigned, false);
});

test('a duty nobody holds shows to everyone with the matching role, marked unassigned', () => {
  const p = proc();
  assert.deepEqual(needsFor(ba, [p]).map(n => [n.duty, n.unassigned]), [['analyst', true]]);
  assert.deepEqual(needsFor(sa, [p]).map(n => [n.duty, n.unassigned]), [['architect', true]]);
  assert.deepEqual(needsFor(approver, [p]).map(n => [n.duty, n.unassigned]), [['approver', true]]);
  assert.deepEqual(needsFor(admin, [p]).map(n => n.duty), ['analyst', 'architect', 'approver']);
  assert.deepEqual(needsFor(dev, [p]), []);
  assert.deepEqual(needsFor(viewer, [p]), []);
});

test('entries come from the process state and vanish when it is done', () => {
  const texts = (p: ProcessFacts) => needsFor(admin, [p]).map(n => n.text);
  assert.deepEqual(texts(proc({ status: 'none', openQuestions: 0, proposalsWaiting: 0 })), ['Add sources and start the process model']);
  assert.deepEqual(texts(proc({ status: 'approved', openQuestions: 1, proposalsWaiting: 1 })), ['1 open question to answer', '1 work item waiting to be confirmed to the board']);
  assert.deepEqual(texts(proc({ status: 'approved', openQuestions: 0, proposalsWaiting: 0 })), []);
  assert.deepEqual(texts(proc({ status: 'changed', openQuestions: 0, proposalsWaiting: 0 })), ['Changes since the approved revision are waiting for approval']);
});

test('an entry opens the stage where the work is done', () => {
  assert.deepEqual(needsFor(admin, [proc()]).map(n => n.stage), ['documents', 'work-items', 'process']);
});

test('a named approver without approval rights is not given the duty', () => {
  assert.equal(dutyOf(viewer, { analystId: null, architectId: null, approverId: viewer.userId }, 'approver'), 'named');
  assert.equal(dutyOf(viewer, { analystId: null, architectId: null, approverId: null }, 'approver'), null);
});

test('processes: mine are those I am named on; unnamed ones are listed for editors and admins only', () => {
  const ps = [proc({ id: 'a', analystId: 'ba' }), proc({ id: 'b' }), proc({ id: 'c', architectId: 'sa' })];
  assert.deepEqual(processesFor(ba, ps).mine.map(p => p.id), ['a']);
  assert.deepEqual(processesFor(ba, ps).unassigned.map(p => p.id), ['b']);
  assert.deepEqual(processesFor(viewer, ps).unassigned, []);
});

const item = (id: string, more: Partial<WorkItem>): WorkItem => ({ id, projectId: 'p', parentId: null, type: 'task', title: id, description: '', acceptance: [], status: 'todo', priority: null, ownerId: 'dev', estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [], requirements: [], snapshot: {}, updatedAt: '', ...more });

test('my items: only mine, open, not epics; overdue first, then soonest due, then priority', () => {
  const items = [
    item('later', { dueDate: '2026-12-20' }), item('overdue', { dueDate: '2026-11-01' }), item('soon-low', { dueDate: '2026-11-20', priority: 'low' }), item('soon-high', { dueDate: '2026-11-20', priority: 'high' }),
    item('undated', {}), item('done', { status: 'done' }), item('theirs', { ownerId: 'x' }), item('epic', { type: 'epic' }),
  ];
  const out = itemsFor('dev', items, '2026-11-13');
  assert.deepEqual(out.map(o => o.item.id), ['overdue', 'soon-high', 'soon-low', 'later', 'undated']);
  assert.deepEqual(out.map(o => o.overdue), [true, false, false, false, false]);
});

test('needs are grouped by process, in the order the processes appear', () => {
  const needs = needsFor(admin, [proc(), proc({ id: 'p2', name: 'Refunds', status: 'none', openQuestions: 0, proposalsWaiting: 0 })]);
  const groups = needsByProcess(needs);
  assert.deepEqual(groups.map(g => [g.processName, g.needs.length]), [['Vendor invoices', 3], ['Refunds', 1]]);
});

test('the summary counts what the page lists, and says so when nothing waits', () => {
  const two = needsFor(admin, [proc(), proc({ id: 'p2', name: 'Refunds', status: 'none', openQuestions: 0, proposalsWaiting: 0 })]);
  assert.equal(homeSummary(two, []), '4 things need you across 2 processes.');
  const one = needsFor(admin, [proc({ status: 'approved', proposalsWaiting: 0 })]);
  assert.equal(homeSummary(one, [{ overdue: true }, { overdue: false }]), '1 thing needs you on Vendor invoices. 2 board items are yours, 1 overdue.');
  assert.equal(homeSummary([], [{ overdue: false }]), '1 board item is yours.');
  assert.equal(homeSummary([], []), 'Nothing needs you right now.');
});

test('a process row says what is open, from counts only', () => {
  assert.deepEqual(openOn(proc()), ['3 open questions', '5 work items to confirm']);
  assert.deepEqual(openOn(proc({ status: 'none', openQuestions: 0, proposalsWaiting: 0 })), ['No sources yet']);
  assert.deepEqual(openOn(proc({ status: 'approved', openQuestions: 1, proposalsWaiting: 0 })), ['1 open question']);
  assert.deepEqual(openOn(proc({ status: 'approved', openQuestions: 0, proposalsWaiting: 0 })), []);
});

test('the people named on a process: each once, with every duty they hold', () => {
  assert.deepEqual(namedOn(proc({ analystId: 'ba', architectId: 'sa', approverId: 'ba' })), [{ userId: 'ba', duties: ['analyst', 'approver'] }, { userId: 'sa', duties: ['architect'] }]);
  assert.deepEqual(namedOn(proc()), []);
});

test('with the first list worked out, only what people must answer now and answers to confirm are needs; what can wait is listed, not asked', () => {
  const ba: Person = { userId: 'ba', access: 'editor', canApprove: false, job: 'business_analyst' };
  const p = proc({ analystId: 'ba', proposalsWaiting: 0, status: 'approved', openQuestions: 66, questions: { now: 7, found: 2, wait: 50 } });
  assert.deepEqual(needsFor(ba, [p]).map(n => n.text), ['7 questions only your people can answer', '2 answers found in the sources to confirm']);
  assert.deepEqual(openOn(p), ['7 questions to answer now', '2 answers to confirm', '50 can wait until sign-off']);
  const later = proc({ analystId: 'ba', proposalsWaiting: 0, status: 'approved', openQuestions: 40, questions: { now: 0, found: 0, wait: 40 } });
  assert.deepEqual(needsFor(ba, [later]), []);
  // The weekday email knows only the stored count: unchanged.
  assert.deepEqual(needsFor(ba, [proc({ analystId: 'ba', proposalsWaiting: 0, status: 'approved', openQuestions: 3 })]).map(n => n.text), ['3 open questions to answer']);
});

test('questions open Closing the gaps on Documents, else on the Assessment stage, else nowhere', () => {
  assert.deepEqual(questionsLanding(['sources', 'process', 'assessment', 'documents', 'flows', 'work-items']), { stage: 'documents', gaps: 'documents' });
  assert.deepEqual(questionsLanding(['sources', 'process', 'assessment', 'documents', 'flows']), { stage: 'documents', gaps: 'documents' });
  assert.deepEqual(questionsLanding(['sources', 'process', 'assessment']), { stage: 'assessment', gaps: 'assessment' }, 'the "Assess" set-up');
  assert.deepEqual(questionsLanding(['sources', 'process', 'documents', 'flows']), { stage: 'documents', gaps: 'documents' }, 'documented as it is');
  assert.deepEqual(questionsLanding(['sources', 'process']), { stage: 'process', gaps: null });
  const p: ProcessFacts = { id: 'p1', name: 'P', analystId: 'u1', architectId: 'u1', approverId: 'u1', status: 'changed', openQuestions: 0, questions: { now: 1, found: 1, wait: 0 }, proposalsWaiting: 2 };
  const me: Person = { userId: 'u1', access: 'editor', canApprove: true, job: 'business_analyst' };
  assert.deepEqual(needsFor(me, [p]).map(n => [n.text, asksQuestions(n)]), [
    ['1 question only your people can answer', true], ['1 answer found in the sources to confirm', true],
    ['2 work items waiting to be confirmed to the board', false], ['Changes since the approved revision are waiting for approval', false],
  ]);
  assert.equal(asksQuestions({ duty: 'analyst', stage: 'documents', kind: 'comments' }), false, 'review comments are read on Documents, not answered');
});

// The review chat's walk, 22 December 2026: a process with sources was still told to add sources.
test('a process with sources and no steps is told to start the model from them, not to add sources', () => {
  const texts = (p: ProcessFacts) => needsFor(ba, [p]).map(n => [n.text, n.stage]);
  const none = { openQuestions: 0, proposalsWaiting: 0 };
  const fromSources = [['Start the process model from its sources', 'sources']], add = [['Add sources and start the process model', 'sources']];
  assert.deepEqual(texts(proc({ status: 'none', sources: 2, ...none })), fromSources);
  assert.deepEqual(texts(proc({ status: 'draft', noSteps: true, sources: 1, ...none })), fromSources);
  assert.deepEqual(texts(proc({ status: 'none', sources: 0, ...none })), add);
  assert.deepEqual(texts(proc({ status: 'none', ...none })), add, 'not read (the weekday email): as before');
  assert.deepEqual(texts(proc({ status: 'draft', noSteps: false, sources: 1, ...none })), [], 'with steps it is started');
  // The process's own row says the same.
  assert.deepEqual(openOn(proc({ status: 'none', sources: 2, ...none })), ['No steps yet']);
  assert.deepEqual(openOn(proc({ status: 'none', sources: 0, ...none })), ['No sources yet']);
});

// The release walk of 19 December 2026, finding 6: "Made-up scans try" had sources only and no reading, yet My work
// told its approver "A revision is waiting for approval". A working draft with no steps has nothing to approve.
test('a working draft with no steps is a process to start, not a revision waiting for approval', () => {
  const texts = (p: ProcessFacts) => needsFor(admin, [p]).map(n => n.text);
  const empty = proc({ status: 'draft', noSteps: true, openQuestions: 0, proposalsWaiting: 0 });
  assert.deepEqual(texts(empty), ['Add sources and start the process model']);
  assert.deepEqual(needsFor(approver, [empty]), [], 'nothing for the approver');
  assert.deepEqual(needsFor(ba, [empty]).map(n => [n.duty, n.stage]), [['analyst', 'sources']]);
  // With steps, the draft waits for approval as before; and changes since an approved version always do.
  assert.deepEqual(texts(proc({ status: 'draft', noSteps: false, openQuestions: 0, proposalsWaiting: 0 })), ['A revision is waiting for approval']);
  assert.deepEqual(texts(proc({ status: 'changed', noSteps: true, openQuestions: 0, proposalsWaiting: 0 })), ['Changes since the approved revision are waiting for approval']);
  // Where the model was not read (noSteps absent), nothing changes.
  assert.deepEqual(texts(proc({ status: 'draft', openQuestions: 0, proposalsWaiting: 0 })), ['A revision is waiting for approval']);
});
