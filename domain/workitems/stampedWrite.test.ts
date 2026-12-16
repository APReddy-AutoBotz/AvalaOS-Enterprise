// A board item's write names the stamp the page read (the review of the late evening of 12 December 2026, third chat,
// block 2): once someone else changed the item first, the write is refused as CHANGED_MEANWHILE and nothing is written;
// a deleted item is GONE; without a stamp, as before. The in-browser store here; the Supabase store against a stand-in
// for the network that answers as PostgREST does and moves the stamp on every update, as the database's
// delivery_work_items_touch does (CI only, where the client library is installed). Made-up items only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { StoreError } from '../../journey/store/types.ts';
import { CHANGED_MEANWHILE } from '../docs/readStamp.ts';
import { validateNewItem } from './board.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const refused = (code: string) => (e: unknown) => e instanceof StoreError && e.code === code;

test('the in-browser store: a write with the stamp read goes; with an old one it is refused and nothing is written', async () => {
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  const project = await store.createProject(ws.id, 'Made-up board');
  const item = await store.createWorkItem(project.id, validateNewItem({ type: 'story', title: 'Made-up story' }, []));
  const theirs = await store.updateWorkItem(item.id, { status: 'done' }, item.updatedAt);
  assert.equal(theirs.status, 'done');
  assert.ok(theirs.updatedAt! > item.updatedAt!, 'the stamp moved on');
  await assert.rejects(store.updateWorkItem(item.id, { status: 'in_review' }, item.updatedAt), refused(CHANGED_MEANWHILE));
  assert.equal((await store.getWorkItem(item.id))!.status, 'done', 'nothing written');
  assert.equal((await store.updateWorkItem(item.id, { status: 'in_review' }, theirs.updatedAt)).status, 'in_review', 'mine over theirs, named');
  assert.equal((await store.updateWorkItem(item.id, { title: 'Made-up story, as before' })).title, 'Made-up story, as before', 'no stamp: as before');
  await store.deleteWorkItem(item.id);
  await assert.rejects(store.updateWorkItem(item.id, { status: 'done' }, theirs.updatedAt), refused('GONE'));
  // Completing a sprint moves the stamp of the work it sends back, as the database's trigger does.
  const sprint = await store.createSprint(project.id, { name: 'Sprint 1', goal: '', startsOn: null, endsOn: null } as never);
  const open = await store.createWorkItem(project.id, validateNewItem({ type: 'story', title: 'Made-up open story' }, []));
  const inSprint = await store.updateWorkItem(open.id, { sprintId: sprint.id });
  await store.updateSprint(sprint.id, { state: 'active' });
  await store.closeSprint(sprint.id, null);
  await assert.rejects(store.updateWorkItem(open.id, { status: 'done' }, inSprint.updatedAt), refused(CHANGED_MEANWHILE));
});

type Row = Record<string, unknown>;

/** PostgREST as the store's item writes use it: GET and PATCH on delivery_work_items, filters `eq.`, the stamp moved on update. */
function standIn(rows: Row[]) {
  let tick = 0;
  const filter = (url: URL) => rows.filter(r => [...url.searchParams].every(([k, v]) => ['select', 'order', 'offset', 'limit'].includes(k) || (v.startsWith('eq.') && String(r[k]) === v.slice(3))));
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const one = (headers.get('Accept') ?? '').includes('vnd.pgrst.object');
    let out = filter(url);
    if (method === 'PATCH') {
      const body = JSON.parse(String(init?.body ?? '{}'));
      for (const r of out) Object.assign(r, body, { updated_at: `2026-12-12T16:00:00.${String(++tick).padStart(6, '0')}+00:00` });
    }
    out = out.map(r => ({ ...r }));
    if (one) {
      if (out.length !== 1) return new Response(JSON.stringify({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }), { status: 406, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify(out[0]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return fetch;
}

test('the Supabase store: the write names the stamp; an old stamp is refused, a deleted item is gone, no stamp as before', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const id = '00000000-0000-4000-8000-600000000001';
  const read = '2026-12-12T15:00:00.000001+00:00';
  const rows: Row[] = [{
    id, workspace_id: 'ws', project_id: 'p', parent_id: null, item_type: 'story', title: 'Made-up story', description: '', acceptance_criteria: [], status: 'todo',
    priority: null, owner_id: null, estimate_hours: null, start_date: null, due_date: null, process_id: null, step_ids: [], details: {}, updated_at: read, sort_order: 1, labels: [], sprint_id: null,
  }];
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: standIn(rows) });
  const theirs = await store.updateWorkItem(id, { status: 'done' }, read);
  assert.equal(theirs.status, 'done');
  assert.notEqual(theirs.updatedAt, read, 'the stamp moved on');
  await assert.rejects(store.updateWorkItem(id, { status: 'in_review' }, read), refused(CHANGED_MEANWHILE));
  assert.equal(rows[0]!.status, 'done', 'nothing written');
  assert.equal((await store.updateWorkItem(id, { status: 'in_review' }, theirs.updatedAt)).status, 'in_review');
  assert.equal((await store.updateWorkItem(id, { title: 'Made-up story, as before' })).title, 'Made-up story, as before', 'no stamp: as before');
  rows.length = 0;
  await assert.rejects(store.updateWorkItem(id, { status: 'done' }, read), refused('GONE'));
});
