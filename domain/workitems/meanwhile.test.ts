// Two people on one board item (the review of the evening of 12 December 2026, third chat, block 3). Made-up items.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkItem } from './board.ts';
import { changedMeanwhile, changedMeanwhileLine, onlyChanged } from './meanwhile.ts';

const item: WorkItem = {
  id: 'i1', projectId: 'p', parentId: null, type: 'story', title: 'Made-up title', description: 'Made up: the description.', acceptance: [], status: 'todo',
  priority: null, ownerId: null, estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [], requirements: [], snapshot: {},
  updatedAt: '2026-12-12T10:00:00.000Z', sortOrder: 1, labels: [], sprintId: 's1',
} as WorkItem;
const base = { title: item.title, description: item.description, estimateHours: null, startDate: null, dueDate: null };

test('the panel\'s Save names only what the person changed', () => {
  assert.deepEqual(onlyChanged(base, { ...base, title: 'My made-up title' }), { title: 'My made-up title' });
  assert.deepEqual(onlyChanged(base, { ...base, description: 'Made up: mine.', estimateHours: 3 }), { description: 'Made up: mine.', estimateHours: 3 });
  assert.deepEqual(onlyChanged(base, { ...base }), {});
});

test('what the save brought back says what someone else changed meanwhile', () => {
  const saved = { ...item, title: 'My made-up title', status: 'in_progress', sprintId: null } as WorkItem;
  const fields = changedMeanwhile(item, saved, { title: 'My made-up title' });
  assert.deepEqual(fields, ['status', 'sprintId']);
  assert.equal(changedMeanwhileLine(fields, item, saved, id => (id === 's1' ? 'Sprint 1' : null)),
    'Your change is saved. Someone else changed this item meanwhile: the status (now In progress) and the sprint (it is no longer in Sprint 1). It is shown as it is now.');
  assert.deepEqual(changedMeanwhile(item, { ...item, title: 'Mine' } as WorkItem, { title: 'Mine' }), [], 'nothing else moved: nothing to say');
  assert.equal(changedMeanwhileLine([], item, item, () => null), '');
  // The stamp changes on every save and is not a field a person changed.
  assert.deepEqual(changedMeanwhile(item, { ...item, updatedAt: '2026-12-12T11:00:00.000Z' } as WorkItem, {}), []);
});

test('the same field changed by both: named, with what it reads now and what was mine', async () => {
  const { sameFieldChanged, fieldLine } = await import('./meanwhile.ts');
  const theirs = { ...item, status: 'in_review', title: 'Their made-up title' } as WorkItem;
  assert.deepEqual(sameFieldChanged(item, theirs, { status: 'done' }), ['status']);
  assert.deepEqual(sameFieldChanged(item, theirs, { description: 'Made up: mine.' }), [], 'a field only I changed: no conflict');
  assert.deepEqual(sameFieldChanged(item, theirs, { status: 'in_review' }), [], 'both set the same: no conflict');
  assert.deepEqual(sameFieldChanged(item, theirs, { title: 'Mine', status: 'done' }), ['title', 'status']);
  const names = { sprint: (id: string) => (id === 's1' ? 'Sprint 1' : null), person: () => 'Ravi Kumar (made up)', item: () => null };
  assert.equal(fieldLine('status', 'in_review', names), 'Status: In review');
  assert.equal(fieldLine('sprintId', null, names), 'Sprint: Backlog (no sprint)');
  assert.equal(fieldLine('sprintId', 's1', names), 'Sprint: Sprint 1');
  assert.equal(fieldLine('ownerId', 'u1', names), 'Owner: Ravi Kumar (made up)');
  assert.equal(fieldLine('title', 'Their made-up title', names), 'Title: Their made-up title');
  assert.equal(fieldLine('estimateHours', 3, names), 'Estimate: 3 h');
});

test('the board read again: new cards in their order; the open item untouched; whole items kept while unchanged', async () => {
  const { refreshed } = await import('./meanwhile.ts');
  const a = { ...item, id: 'a', updatedAt: 't1' } as WorkItem, b = { ...item, id: 'b', updatedAt: 't1' } as WorkItem, c = { ...item, id: 'c', updatedAt: 't1' } as WorkItem;
  const card = (x: WorkItem, at: string, more: Partial<WorkItem> = {}) => ({ ...x, description: '', acceptance: [], updatedAt: at, ...more }) as WorkItem;
  const fresh = [card(b, 't2', { status: 'done' }), card(a, 't2', { title: 'Theirs' }), card(c, 't1'), card({ ...item, id: 'd' } as WorkItem, 't1')];
  const r = refreshed([a, b, c], fresh, new Set(['a', 'b', 'c']), 'a');
  assert.deepEqual(r.items.map(i => i.id), ['b', 'a', 'c', 'd'], 'the new order, with a new item');
  assert.equal(r.items[1], a, 'the open item is exactly as it was');
  assert.equal(r.items[0]!.status, 'done', 'a moved card is taken as read');
  assert.equal(r.items[2], c, 'an unchanged whole item stays whole');
  assert.deepEqual([...r.whole].sort(), ['a', 'c']);
  const gone = refreshed([a, b], [card(b, 't1')], new Set(['a']), 'a');
  assert.deepEqual(gone.items.map(i => i.id), ['b', 'a'], 'the open item, deleted meanwhile, stays until its panel closes');
  assert.deepEqual(refreshed([a, b], [card(b, 't1')], new Set(), null).items.map(i => i.id), ['b'], 'a deleted item goes');
});
