// The team's own status columns read everywhere (third chat, 19 December 2026; plan `claude/plan-board-columns-13-dec.md`):
// the board, sprints, the cycle time and burndown, the history, the export, the Jira import, My work and Ask Avala count
// by a column's kind, and the eight count exactly as before. Made-up boards and items only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoardError, lanesOf, validateEdit, validateNewItem, type WorkItem } from './board.ts';
import { addColumn, checkColumns, DEFAULT_COLUMNS, keysFromNames, moveColumn, setRetired, type BoardColumn } from './columns.ts';
import { burndown, cycleTime, sprintCycleTime } from './flow.ts';
import { closeEffect, sprintSummary, type Sprint } from './sprints.ts';
import { describeEvent, type ItemEvent } from './collab.ts';
import { changedMeanwhileLine, fieldLine } from './meanwhile.ts';
import { toAzureCsv, toJiraCsv } from './export.ts';
import { planJiraImport } from './jiraImport.ts';
import { itemsFor } from '../work/home.ts';
import { boardFacts } from '../assistant/board.ts';

// A made-up team's board: "Accepted by the business" is its done column, "Waiting for the vendor" is held apart,
// "To do" is retired and the rest of the eight kept, retired.
const TEAM: BoardColumn[] = [
  { key: 'ready', label: 'Ready to build', kind: 'todo' },
  { key: 'in_progress', label: 'Building', kind: 'working' },
  { key: 'uat', label: 'UAT', kind: 'working' },
  { key: 'accepted', label: 'Accepted by the business', kind: 'done' },
  { key: 'vendor', label: 'Waiting for the vendor', kind: 'held' },
  ...DEFAULT_COLUMNS.filter(c => c.key !== 'in_progress').map(c => ({ ...c, retired: true })),
];

const item = (id: string, status: string, more: Partial<WorkItem> = {}): WorkItem => ({
  id, projectId: 'p1', parentId: null, type: 'task', title: `Made-up ${id}`, description: '', acceptance: [], status, priority: null,
  ownerId: null, estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [], requirements: [], snapshot: {},
  updatedAt: '2026-12-19T09:00:00.000Z', sortOrder: 0, labels: [], sprintId: null, ...more,
});

test('the team\'s columns are a shape the board takes, and the eight still are', () => {
  assert.deepEqual(checkColumns(TEAM, DEFAULT_COLUMNS, ['ready', 'accepted']).map(c => c.key), TEAM.map(c => c.key));
  assert.equal(checkColumns(DEFAULT_COLUMNS).length, 8);
});

test('editing a draft: move, retire, bring back, add; a new column takes its key from its name', () => {
  const moved = moveColumn(TEAM, 'uat', -1);
  assert.deepEqual(moved.filter(c => !c.retired).map(c => c.key), ['ready', 'uat', 'in_progress', 'accepted', 'vendor']);
  assert.deepEqual(moveColumn(TEAM, 'ready', -1).map(c => c.key), TEAM.map(c => c.key), 'the first cannot move further left');
  assert.deepEqual(moveColumn(TEAM, 'vendor', 1).map(c => c.key), TEAM.map(c => c.key), 'the last shown cannot move onto a retired one');
  const retired = setRetired(TEAM, 'uat', true);
  assert.equal(retired.find(c => c.key === 'uat')!.retired, true);
  const back = setRetired(retired, 'uat', false);
  assert.deepEqual(back.find(c => c.key === 'uat'), { key: 'uat', label: 'UAT', kind: 'working' });
  const added = addColumn(TEAM);
  assert.deepEqual(added[5], { key: 'new_column', label: 'New column', kind: 'working' }, 'after the last column shown');
  const named = added.map(c => (c.key === 'new_column' ? { ...c, label: 'Security review' } : c));
  const keyed = keysFromNames(named, TEAM);
  assert.equal(keyed[5]!.key, 'security_review');
  assert.deepEqual(keyed.filter((_, i) => i !== 5).map(c => c.key), TEAM.map(c => c.key), 'the board\'s own columns keep their keys');
  assert.equal(keysFromNames([...TEAM, { key: 'x', label: 'UAT', kind: 'working', retired: true }], TEAM).at(-1)!.key, 'uat_2', 'a key never taken twice');
});

test('the board: new work goes to the first column, moves only to a column shown, progress counts the done kind', () => {
  const items = [item('a', 'accepted'), item('b', 'uat'), item('c', 'vendor')];
  assert.equal(validateNewItem({ type: 'task', title: 'Made-up new' }, items, TEAM).status, 'ready');
  assert.equal(validateNewItem({ type: 'task', title: 'Made-up new' }, items).status, 'todo', 'the eight, as before');
  assert.equal(validateEdit(items[1]!, { status: 'accepted' }, items, TEAM).status, 'accepted');
  assert.throws(() => validateEdit(items[1]!, { status: 'done' }, items, TEAM), BoardError, 'a retired column takes no item');
  assert.throws(() => validateEdit(items[1]!, { status: 'accepted' }, items), BoardError, 'the eight do not know it');
  assert.equal(lanesOf(items, TEAM)[0]!.done, 1);
  assert.equal(lanesOf(items)[0]!.done, 0, 'on the eight only "done" is done');
});

const sprint: Sprint = { id: 's1', projectId: 'p1', name: 'Made-up sprint 1', goal: '', startsOn: '2026-12-14', endsOn: '2026-12-18', state: 'active', startedAt: '2026-12-14T08:00:00.000Z', closedAt: null };
const ev = (id: number, workItemId: string, at: string, field: ItemEvent['field'], oldValue: string | null, newValue: string | null): ItemEvent =>
  ({ id: String(id), workItemId, actorId: null, kind: field ? 'changed' : 'created', field, oldValue, newValue, createdAt: at });

test('sprints: the summary and completing count the done kind', () => {
  const items = [item('a', 'accepted', { sprintId: 's1' }), item('b', 'uat', { sprintId: 's1' }), item('c', 'vendor', { sprintId: 's1' })];
  assert.deepEqual(sprintSummary(sprint, items, TEAM), { done: 1, open: 2, total: 3 });
  assert.deepEqual(sprintSummary(sprint, items), { done: 0, open: 3, total: 3 });
  assert.match(closeEffect(sprint, items, null, TEAM), /2 unfinished items will go back to the backlog\. 1 done item stays/);
});

test('cycle time and burndown: started is the working kind, finished the done kind, an old status read by today\'s kind', () => {
  const a = item('a', 'accepted', { sprintId: 's1' });
  const events = [ev(1, 'a', '2026-12-14T09:00:00.000Z', 'status', 'ready', 'in_progress'), ev(2, 'a', '2026-12-16T09:00:00.000Z', 'status', 'in_progress', 'accepted')];
  const t = cycleTime({ item: a, events }, TEAM);
  assert.equal(t.kind, 'done');
  assert.equal(t.kind === 'done' && t.days, 2);
  assert.equal(cycleTime({ item: a, events }).kind, 'open', 'the eight do not count "accepted" as done');
  assert.equal(sprintCycleTime(sprint, [{ item: a, events }], TEAM).counted, 1);
  // An item finished in "done" before the team retired it is still finished: the retired column keeps its kind.
  const old = item('o', 'done', { sprintId: 's1' });
  const b = burndown(sprint, [{ item: a, events }, { item: old, events: [] }], '2026-12-16T12:00:00.000Z', TEAM);
  assert.equal(b.kind, 'drawn');
  if (b.kind === 'drawn') {
    assert.deepEqual(b.points.map(p => p.left), [1, 1, 1, 0], 'start, 14th, 15th, now: "done" (retired) counts as done throughout');
    assert.equal(b.points.at(-1)!.inSprint, 2);
  }
});

test('the history, and what changed meanwhile, name the team\'s columns', () => {
  const names = { person: () => undefined, item: () => undefined, sprint: () => undefined, status: (k: string) => TEAM.find(c => c.key === k)?.label ?? k };
  assert.equal(describeEvent(ev(1, 'a', '2026-12-14T09:00:00.000Z', 'status', 'uat', 'accepted'), names).text, 'changed the status from UAT to Accepted by the business');
  assert.equal(describeEvent(ev(1, 'a', '2026-12-14T09:00:00.000Z', 'status', 'todo', 'testing'), { ...names, status: undefined }).text, 'changed the status from To do to Testing');
  const shown = item('a', 'uat'), saved = item('a', 'accepted');
  assert.match(changedMeanwhileLine(['status'], shown, saved, () => null, names.status), /the status \(now Accepted by the business\)/);
  assert.equal(fieldLine('status', 'vendor', { sprint: () => null, person: () => null, item: () => null, status: names.status }), 'Status: Waiting for the vendor');
});

test('the export names the team\'s columns; Azure adds no tag for a not-started column', () => {
  const items = [item('a', 'accepted'), item('b', 'ready')];
  const jira = toJiraCsv(items, () => null, () => null, TEAM);
  assert.match(jira, /Accepted by the business/);
  assert.match(jira, /Ready to build/);
  const azure = toAzureCsv(items, () => null, () => null, TEAM);
  assert.match(azure, /Accepted by the business/);
  assert.doesNotMatch(azure, /Ready to build/);
  assert.match(toJiraCsv([item('c', 'in_review')], () => null), /In review/, 'the eight, as before');
});

test('the Jira import puts work in the team\'s columns: by name, else by what Jira\'s status means', () => {
  const csv = 'Summary,Issue Type,Status,Status Category\nMade-up one,Task,UAT,In Progress\nMade-up two,Task,Closed,Done\nMade-up three,Task,Weird,\nMade-up four,Task,Blocked,To Do\n';
  const plan = planJiraImport(csv, [], TEAM);
  assert.deepEqual(plan.items.map(i => i.status), ['uat', 'accepted', 'ready', 'ready']);
  assert.ok(plan.notes.some(n => n.includes('"Weird" came in as Ready to build')), plan.notes.join(' | '));
  assert.deepEqual(planJiraImport(csv, []).items.map(i => i.status), ['in_progress', 'done', 'todo', 'blocked'], 'the eight, as before');
});

test('My work lists what is not finished on its own board', () => {
  const mine = [item('a', 'accepted', { ownerId: 'u1' }), item('b', 'uat', { ownerId: 'u1' })];
  assert.deepEqual(itemsFor('u1', mine, '2026-12-19', i => TEAM.find(c => c.key === i.status)?.kind === 'done').map(x => x.item.id), ['b']);
  assert.deepEqual(itemsFor('u1', mine, '2026-12-19').map(x => x.item.id).sort(), ['a', 'b'], 'without the board\'s columns, only "done" is finished');
});

test('Ask Avala counts by the board\'s columns: their names, open by the done kind, held work apart', () => {
  const items = [item('a', 'accepted'), item('b', 'uat'), item('c', 'vendor')];
  const ctx = { project: { id: 'p1', name: 'Made-up invoices' }, items, sprints: [], members: [], processes: [], today: '2026-12-19' };
  const facts = boardFacts('', { ...ctx, columns: TEAM });
  const text = (id: string) => facts.find(f => f.id === `b:${id}`)!.text;
  assert.match(text('summary'), /3 items: 1 uat, 1 accepted by the business, 1 waiting for the vendor\..*Open \(not done\): 2\./);
  assert.match(text('on-hold'), /1 item is held apart, in "Waiting for the vendor": "Made-up c"\./);
  assert.equal(text('blocked'), 'No item on the board is blocked.');
  // The eight: unchanged words.
  const eight = boardFacts('', { ...ctx, items: [item('d', 'on_hold'), item('e', 'done')] });
  assert.match(eight.find(f => f.id === 'b:on-hold')!.text, /^1 item is on hold: "Made-up d"\.$/);
  assert.match(eight.find(f => f.id === 'b:summary')!.text, /Open \(not done\): 1\./);
});
