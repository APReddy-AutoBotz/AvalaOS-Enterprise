// The team's own status columns (block 3 of the review of 12 December 2026): the rule, on made-up boards only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BoardError, COLUMNS } from './board.ts';
import { WORKING } from './flow.ts';
import { checkColumns, columnsOf, COLUMN_LIMITS, COLUMN_WORDS, DEFAULT_COLUMNS, firstColumn, importColumn, inUse, isDone, isWorking, kindOf, labelOf, newColumnKey, type BoardColumn } from './columns.ts';

/** A made-up team's board: their own names, a review by the business that counts as done, a vendor wait held apart. */
const team: BoardColumn[] = [
  { key: 'todo', label: 'Backlog', kind: 'todo' },
  { key: 'ready', label: 'Ready to build', kind: 'todo' },
  { key: 'in_progress', label: 'Building', kind: 'working' },
  { key: 'testing', label: 'UAT', kind: 'working' },
  { key: 'accepted', label: 'Accepted by the business', kind: 'done' },
  { key: 'vendor', label: 'Waiting for the vendor', kind: 'held' },
];
const refused = (f: () => unknown, words: string) => assert.throws(f, (e: unknown) => e instanceof BoardError && e.message === words);

test('the eight columns, as kinds, count exactly as Avala OS counts today', () => {
  assert.deepEqual(DEFAULT_COLUMNS.map(c => [c.key, c.label]), COLUMNS.map(c => [c.id, c.label]));
  for (const c of COLUMNS) {
    assert.equal(isDone(DEFAULT_COLUMNS, c.id), c.id === 'done', c.id);
    assert.equal(isWorking(DEFAULT_COLUMNS, c.id), WORKING.includes(c.id), c.id);
  }
  assert.deepEqual(DEFAULT_COLUMNS.filter(c => c.kind === 'held').map(c => c.key), ['blocked', 'on_hold']);
  assert.equal(firstColumn(DEFAULT_COLUMNS), 'todo');
  // They pass the rule themselves.
  assert.deepEqual(checkColumns(DEFAULT_COLUMNS), DEFAULT_COLUMNS);
});

test('a team\'s own columns: the kind decides what is done, started and held, whatever the name', () => {
  // Set from the eight: those the team does not show stay, retired, for the history.
  const fromEight = [...team, ...DEFAULT_COLUMNS.filter(c => !team.some(t => t.key === c.key)).map(c => ({ ...c, retired: true }))];
  const cols = checkColumns(fromEight, DEFAULT_COLUMNS, ['todo', 'ready', 'accepted']);
  assert.deepEqual(inUse(cols), team);
  assert.equal(isDone(cols, 'done'), true, 'the old Done still counts as done in the history');
  assert.equal(isDone(team, 'accepted'), true);
  assert.equal(isDone(team, 'testing'), false);
  assert.equal(isWorking(team, 'testing'), true);
  assert.equal(kindOf(team, 'vendor'), 'held');
  assert.equal(kindOf(team, 'done'), null, 'a status the board does not know');
  assert.equal(labelOf(team, 'accepted'), 'Accepted by the business');
  assert.equal(labelOf(team, 'gone'), 'gone');
  assert.equal(firstColumn(team), 'todo');
  // Names are tidied, never changed otherwise.
  assert.equal(checkColumns([{ key: 'a', label: '  To   do ', kind: 'todo' }, { key: 'b', label: 'Done', kind: 'done' }])[0]!.label, 'To do');
});

test('what a board refuses, in plain words', () => {
  const two = (a: Partial<BoardColumn>, b: Partial<BoardColumn> = {}) => [{ key: 'a', label: 'A', kind: 'todo', ...a }, { key: 'b', label: 'B', kind: 'done', ...b }] as BoardColumn[];
  refused(() => checkColumns([{ key: 'a', label: 'A', kind: 'todo' }]), COLUMN_WORDS.tooFew);
  refused(() => checkColumns(two({}, { retired: true })), COLUMN_WORDS.tooFew);
  const many = Array.from({ length: COLUMN_LIMITS.inUse + 1 }, (_, i) => ({ key: `c${i}`, label: `C${i}`, kind: i === 0 ? 'todo' : 'done' })) as BoardColumn[];
  refused(() => checkColumns(many), COLUMN_WORDS.tooMany);
  const kept = Array.from({ length: COLUMN_LIMITS.all + 1 }, (_, i) => ({ key: `c${i}`, label: `C${i}`, kind: i === 0 ? 'todo' : 'done', retired: i > 2 })) as BoardColumn[];
  refused(() => checkColumns(kept), COLUMN_WORDS.tooManyAll);
  refused(() => checkColumns(two({ label: '   ' })), COLUMN_WORDS.noLabel);
  refused(() => checkColumns(two({ label: 'x'.repeat(COLUMN_LIMITS.label + 1) })), COLUMN_WORDS.longLabel);
  refused(() => checkColumns(two({}, { label: ' a ' })), COLUMN_WORDS.sameLabel('a'));
  refused(() => checkColumns(two({ key: 'A' })), COLUMN_WORDS.badKey);
  refused(() => checkColumns(two({ key: '1a' })), COLUMN_WORDS.badKey);
  refused(() => checkColumns(two({ kind: 'started' as never })), COLUMN_WORDS.badKey);
  refused(() => checkColumns(two({}, { key: 'a' })), COLUMN_WORDS.sameKey);
  refused(() => checkColumns(two({ kind: 'working' })), COLUMN_WORDS.firstNotTodo);
  refused(() => checkColumns(two({}, { kind: 'working' })), COLUMN_WORDS.noDone);
  // A retired column may share a name with one in use: it is not shown.
  assert.equal(checkColumns([...two({}), { key: 'c', label: 'A', kind: 'working', retired: true }]).length, 3);
});

test('a column is retired, never removed; a retired column holds no item', () => {
  const before = DEFAULT_COLUMNS.map(c => ({ ...c }));
  const without = before.filter(c => c.key !== 'in_review');
  refused(() => checkColumns(without, before), COLUMN_WORDS.removed('In review'));
  const retired = before.map(c => (c.key === 'in_review' ? { ...c, retired: true } : c));
  assert.equal(inUse(checkColumns(retired, before, ['todo', 'done'])).length, 7);
  refused(() => checkColumns(retired, before, ['todo', 'in_review', 'in_review']), COLUMN_WORDS.holdsItems('In review', 2));
  // A retired column still says what it counted as, for the history.
  assert.equal(kindOf(retired, 'in_review'), 'working');
  // And can be brought back.
  assert.equal(inUse(checkColumns(before, retired)).length, 8);
});

test('stored columns are read without trusting them: anything that fails the rule gives the eight', () => {
  assert.deepEqual(columnsOf(null), DEFAULT_COLUMNS);
  assert.deepEqual(columnsOf('made up'), DEFAULT_COLUMNS);
  assert.deepEqual(columnsOf([{ key: 'a', label: 'A', kind: 'done' }, { key: 'b', label: 'B', kind: 'todo' }]), DEFAULT_COLUMNS);
  assert.deepEqual(columnsOf(team), team);
  assert.deepEqual(columnsOf([...team, { key: 'old', label: 'Old', kind: 'working', retired: 1 }]).at(-1), { key: 'old', label: 'Old', kind: 'working', retired: true });
});

test('a new column\'s key comes from its name and is never one already taken', () => {
  assert.equal(newColumnKey('Accepted by the business', team), 'accepted_by_the_business');
  assert.equal(newColumnKey('Building', team), 'building');
  assert.equal(newColumnKey('Ready', [...team, { key: 'ready_2', label: 'x', kind: 'todo' }]), 'ready_3');
  assert.equal(newColumnKey('2nd review', team), 'c_2nd_review');
  assert.equal(newColumnKey('Révision', team), 'revision');
  assert.equal(newColumnKey('???', team), 'column');
  for (const k of [newColumnKey('Accepted by the business', team), newColumnKey('???', team)]) assert.match(k, /^[a-z][a-z0-9_]{0,39}$/);
});

test('an imported item goes to the team\'s column of its name, else its kind\'s first column', () => {
  assert.equal(importColumn(team, 'UAT', 'In Progress'), 'testing');
  assert.equal(importColumn(team, 'accepted by the business', 'Done'), 'accepted');
  // A name Avala OS knows, whose column the team still shows.
  assert.equal(importColumn(team, 'In Progress', 'In Progress', 'in_progress'), 'in_progress');
  // A name Avala OS knows, whose column the team does not show: by Jira's category, else by what the name meant.
  assert.equal(importColumn(team, 'Done', 'Done', 'done'), 'accepted');
  assert.equal(importColumn(team, 'Closed', '', 'done'), 'accepted');
  assert.equal(importColumn(team, 'Code review', 'In Progress', 'in_review'), 'in_progress');
  // Nothing fits.
  assert.equal(importColumn(team, 'Parked by legal', ''), null);
  assert.equal(importColumn([{ key: 'a', label: 'A', kind: 'todo' }, { key: 'b', label: 'B', kind: 'done' }], 'Blocked', '', 'blocked'), null);
});

test('the database\'s eight are the rule\'s eight, with the same kinds (migration board_columns)', () => {
  const sql = fs.readFileSync(new URL('../../supabase/migrations/20261212150000_board_columns.sql', import.meta.url), 'utf8');
  const m = /default_board_columns\(\) returns jsonb[\s\S]*?select '(\[[^']*\])'::jsonb/.exec(sql);
  assert.ok(m, 'the eight are in the migration');
  assert.deepEqual(JSON.parse(m![1]!), DEFAULT_COLUMNS);
  // And the shape the database checks is the rule's: its limits are written there.
  assert.match(sql, new RegExp(`jsonb_array_length\\(c\\) <= ${COLUMN_LIMITS.all}\\b`));
  assert.match(sql, new RegExp(`count\\(\\*\\) between 2 and ${COLUMN_LIMITS.inUse}\\b`));
  assert.match(sql, new RegExp(`length\\(e ->> 'label'\\) not between 1 and ${COLUMN_LIMITS.label}\\b`));
});
