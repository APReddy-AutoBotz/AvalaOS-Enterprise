// A board's own columns in both stores (third chat, 19 December 2026): the in-browser store holds the database's rules
// (migration board_columns: none removed, none retired while it holds work, an item only in a column shown, new work in
// the first column, completing a sprint by the done kind); the Supabase store reads `board_columns` and, where the
// migration is not applied yet, reads the boards as before without them (CI only, where the client library is
// installed). Made-up boards only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { StoreError } from '../../journey/store/types.ts';
import { validateNewItem } from './board.ts';
import { DEFAULT_COLUMNS, setRetired, type BoardColumn } from './columns.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const refusedWith = (status: number, words: RegExp) => (e: unknown) => e instanceof StoreError && e.status === status && words.test(e.message);

// "To do" renamed "Ready to build"; "Done" is the business's acceptance; In review retired.
const TEAM: BoardColumn[] = setRetired(DEFAULT_COLUMNS.map(c => (c.key === 'todo' ? { ...c, label: 'Ready to build' } : c.key === 'done' ? { ...c, label: 'Accepted by the business' } : { ...c })), 'in_review', true);

test('the in-browser store keeps a board\'s columns with the database\'s rules', async () => {
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  const project = await store.createProject(ws.id, 'Made-up board');
  assert.equal(project.boardColumns, null, 'a new board has the eight');
  assert.equal((await store.listProjects(ws.id)).find(p => p.id === project.id)!.boardColumns, null);
  const a = await store.createWorkItem(project.id, validateNewItem({ type: 'task', title: 'Made-up a' }, []));
  await store.updateWorkItem(a.id, { status: 'in_review' });

  // A column holding work cannot be retired; none can be removed; the shape is checked.
  await assert.rejects(store.saveBoardColumns(project.id, TEAM), refusedWith(400, /"In review" still holds 1 item/));
  await store.updateWorkItem(a.id, { status: 'testing' });
  await assert.rejects(store.saveBoardColumns(project.id, TEAM.filter(c => c.key !== 'on_hold')), refusedWith(400, /"On hold" cannot be removed, only retired/));
  await assert.rejects(store.saveBoardColumns(project.id, TEAM.map(c => (c.key === 'done' ? { ...c, kind: 'working' as const } : c))), refusedWith(400, /One column at least must count as done/));
  const saved = await store.saveBoardColumns(project.id, TEAM);
  assert.deepEqual(saved.map(c => c.label), TEAM.map(c => c.label));
  assert.deepEqual((await store.listProjects(ws.id)).find(p => p.id === project.id)!.boardColumns, saved);

  // An item goes only to a column shown.
  await assert.rejects(store.updateWorkItem(a.id, { status: 'in_review' }), refusedWith(400, /That column is not on this board/));
  await assert.rejects(store.updateWorkItem(a.id, { status: 'accepted' }), refusedWith(400, /That column is not on this board/));

  // With "To do" retired, new work, confirmed proposals' default and an import's "todo" go to the first column.
  const noTodo = await store.saveBoardColumns(project.id, [{ key: 'ready', label: 'Ready', kind: 'todo' }, ...setRetired(saved, 'todo', true)]);
  assert.equal(noTodo[0]!.key, 'ready');
  const b = await store.createWorkItem(project.id, { ...validateNewItem({ type: 'task', title: 'Made-up b' }, []), status: 'todo' });
  assert.equal(b.status, 'ready');
  await assert.rejects(store.saveBoardColumns(project.id, saved), refusedWith(400, /"Ready" cannot be removed/));

  // Completing a sprint moves what is not of a done kind.
  const sprint = await store.createSprint(project.id, { name: 'Sprint 1', goal: '', startsOn: null, endsOn: null } as never);
  await store.updateWorkItem(a.id, { sprintId: sprint.id, status: 'done' });
  await store.updateWorkItem(b.id, { sprintId: sprint.id });
  await store.updateSprint(sprint.id, { state: 'active' });
  assert.equal(await store.closeSprint(sprint.id, null), 1);
  assert.equal((await store.getWorkItem(a.id))!.sprintId, sprint.id, 'done work stays with its sprint');
});

type Row = Record<string, unknown>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** PostgREST on delivery_projects, with or without the column of migration board_columns. */
function standIn(rows: Row[], hasColumn: boolean, writes: { body: unknown }[]) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const select = url.searchParams.get('select') ?? '';
    if (!hasColumn && (select.includes('board_columns') || String(init?.body ?? '').includes('board_columns'))) {
      return json({ code: '42703', message: 'column delivery_projects.board_columns does not exist', details: null, hint: null }, 400);
    }
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    let out = rows.filter(r => !id || r.id === id);
    if (method === 'PATCH') { const body = JSON.parse(String(init?.body ?? '{}')); writes.push({ body }); for (const r of out) Object.assign(r, body); }
    out = out.map(r => Object.fromEntries(select.split(',').map(c => c.trim()).filter(Boolean).map(c => [c, r[c]])));
    return json(out);
  }) as typeof globalThis.fetch;
}

test('the Supabase store reads a board\'s columns, and reads the boards as before where the database has none yet', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const rows: Row[] = [
    { id: 'p1', workspace_id: 'ws', name: 'Made-up invoices', description: '', board_columns: TEAM },
    { id: 'p2', workspace_id: 'ws', name: 'Made-up payroll', description: '', board_columns: null },
  ];
  const writes: { body: unknown }[] = [];
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: standIn(rows, true, writes) });
  const projects = await store.listProjects('ws');
  assert.deepEqual(projects.map(p => p.boardColumns?.find(c => c.key === 'done')?.label ?? p.boardColumns), ['Accepted by the business', null]);
  const saved = await store.saveBoardColumns('p2', TEAM);
  assert.deepEqual(writes, [{ body: { board_columns: TEAM } }]);
  assert.equal(saved.length, TEAM.length);
  await assert.rejects(store.saveBoardColumns('p9', TEAM), refusedWith(403, /editor or admin/), 'no row written: not allowed');

  // Before migration board_columns: the boards as before, with no columns at all; saving says why it cannot.
  const before = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: standIn(rows.map(({ board_columns: _c, ...r }) => r), false, []) });
  const old = await before.listProjects('ws');
  assert.deepEqual(old.map(p => p.name), ['Made-up invoices', 'Made-up payroll']);
  assert.ok(old.every(p => !('boardColumns' in p)), 'no Columns setting is offered');
  await assert.rejects(before.saveBoardColumns('p1', TEAM), refusedWith(501, /cannot keep a board's own columns yet/));
});
