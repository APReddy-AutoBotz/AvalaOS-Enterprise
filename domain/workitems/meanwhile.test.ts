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
