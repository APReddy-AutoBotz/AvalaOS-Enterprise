// The workspace download, a board and My work in few requests (round 3 of the night of 11 to 12 December 2026, third
// chat, block 1; #431's findings 3, 4 and 5). Proved two ways, on made-up content only:
// 1. The downloaded content file is the same, byte for byte, read the new way and the old way (one request per
//    source and two per board item: the reader's own way back when a joined read fails), through the in-browser store.
// 2. A recording stand-in for the network counts the requests the Supabase store makes for each read, before and
//    after, on a made-up workspace the size of #431's first one, and the joined reads give what the old reads gave.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import type { JourneyStore } from '../../journey/store/types.ts';
import { readWorkspaceContent } from '../../journey/pages/workspaceContent.ts';
import { validateNewItem } from '../workitems/board.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const NOW = () => new Date('2026-12-12T00:00:00Z');

/** The demo's workspace with more made-up board activity and sources, so every joined read has several of each. */
async function workspace() {
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  const process = (await store.listProcesses(ws.id))[0]!;
  for (let i = 1; i <= 3; i++) await store.addSource(process.id, { key: `made-${i}`, title: `Made-up source ${i}`, fileName: `made-${i}.txt`, format: 'txt', kind: 'other', inferred: false, warnings: [], byteSize: 40,
    segments: [{ id: `m${i}`, sourceId: `made-${i}`, kind: 'paragraph', text: `Made-up passage ${i}.`, locator: { paragraph: 1 } as never }] });
  const project = (await store.listProjects(ws.id))[0] ?? await store.createProject(ws.id, 'Made-up board');
  for (let i = 1; i <= 4; i++) await store.createWorkItem(project.id, validateNewItem({ type: 'task', title: `Made-up item ${i}` }, []));
  const items = await store.listWorkItems(project.id);
  for (const [n, item] of items.slice(0, 6).entries()) {
    await store.addComment(item.id, `A made-up comment ${n + 1}`);
    if (n % 2 === 0) await store.addComment(item.id, `A second made-up comment ${n + 1}`);
    await store.updateWorkItem(item.id, { title: `${item.title} (made-up change ${n + 1})` });
  }
  return { store, ws };
}

/** The old way: the joined reads refuse, so the reader asks one source and one item at a time, as it did before. */
const oneByOne = (store: JourneyStore): JourneyStore => {
  const old: JourneyStore = Object.create(store);
  old.listSourceSegments = async () => { throw new Error('the old way'); };
  old.listWorkspaceActivity = async () => { throw new Error('the old way'); };
  return old;
};

/** Counts every store call by name. */
function counted(store: JourneyStore) {
  const calls: Record<string, number> = {};
  const proxy = new Proxy(store, {
    get(target, name, receiver) {
      const v = Reflect.get(target, name, receiver);
      return typeof v === 'function' ? (...args: unknown[]) => { calls[String(name)] = (calls[String(name)] ?? 0) + 1; return v.apply(target, args); } : v;
    },
  }) as JourneyStore;
  return { proxy, calls };
}

test('the downloaded content file is the same, byte for byte, read in few requests and one at a time', async () => {
  const { store, ws } = await workspace();
  const after = counted(store), before = counted(oneByOne(store));
  const now = JSON.stringify(await readWorkspaceContent(after.proxy, ws, undefined, NOW));
  const old = JSON.stringify(await readWorkspaceContent(before.proxy, ws, undefined, NOW));
  assert.equal(now, old);
  assert.ok(JSON.parse(now).problems.length === 0, 'and nothing failed');
  for (const what of ['Made-up passage 3.', 'A second made-up comment 5', '(made-up change 6)']) assert.ok(now.includes(what), what);
  // The reads the old way made one at a time, and the new way's.
  const sources = (await Promise.all((await store.listProcesses(ws.id)).map(p => store.listSources(p.id)))).flat().length;
  const items = (await Promise.all((await store.listProjects(ws.id)).map(b => store.listWorkItems(b.id)))).flat().length;
  assert.equal(before.calls.getSourceSegments, sources);
  assert.equal(before.calls.listComments, items);
  assert.equal(before.calls.listItemHistory, items);
  assert.equal(after.calls.getSourceSegments ?? 0, 0);
  assert.equal(after.calls.listComments ?? 0, 0);
  assert.equal(after.calls.listItemHistory ?? 0, 0);
  assert.equal(after.calls.listSourceSegments, (await store.listProcesses(ws.id)).length);
  assert.equal(after.calls.listWorkspaceActivity, 1);
});

test('a board\'s requirement codes and My work\'s own items, in one read each, give what the old reads gave', async () => {
  const { store, ws } = await workspace();
  const codes = await store.listRequirementCodes(ws.id);
  for (const p of await store.listProcesses(ws.id)) {
    const old = (await store.listRequirements(p.id)).map(r => ({ code: r.code, statement: r.statement, state: r.state }));
    assert.deepEqual(codes[p.id] ?? [], old, p.name);
  }
  const projects = await store.listProjects(ws.id);
  const all = (await Promise.all(projects.map(b => store.listWorkItems(b.id)))).flat();
  const owners = [...new Set(all.map(i => i.ownerId).filter((x): x is string => Boolean(x)))];
  assert.ok(owners.length > 0, 'the demo has items with an owner');
  for (const o of owners) assert.deepEqual(await store.listOwnWorkItems(projects.map(b => b.id), o), all.filter(i => i.ownerId === o));
  assert.deepEqual(await store.listOwnWorkItems([], owners[0]!), []);
});

// --- 2. The Supabase store against a recording stand-in for the network: a few tables, answered as PostgREST does. ---

type Row = Record<string, unknown>;
/** Made-up rows the size of #431's first workspace: 30 processes, 90 sources, 2 boards, 400 items. */
function tables() {
  const ws = '00000000-0000-4000-8000-000000000001';
  const pid = (i: number) => `00000000-0000-4000-8000-1000000000${String(i).padStart(2, '0')}`;
  const bid = (i: number) => `00000000-0000-4000-8000-20000000000${i}`;
  const iid = (i: number) => `00000000-0000-4000-8000-3${String(i).padStart(11, '0')}`;
  const uid = (i: number) => `00000000-0000-4000-8000-4${String(i).padStart(11, '0')}`;
  const t = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString().replace('Z', '+00:00');
  const process_sources = Array.from({ length: 90 }, (_, i) => ({ id: `00000000-0000-4000-8000-5${String(i).padStart(11, '0')}`, workspace_id: ws, process_id: pid(i % 30), created_at: t(i), segments: [{ id: `g${i}`, text: `Made-up passage ${i}` }] }));
  const requirements = Array.from({ length: 750 }, (_, i) => ({ workspace_id: ws, process_id: pid(i % 30), code: `FR-${String(Math.floor(i / 30) + 1).padStart(3, '0')}`, statement: `Made-up statement ${i}`, state: i % 9 === 0 ? 'retired' : 'active', sort_order: Math.floor(i / 30) }));
  const delivery_work_items = Array.from({ length: 400 }, (_, i) => ({ id: iid(i), workspace_id: ws, project_id: bid(i % 2), parent_id: null, item_type: 'task', title: `Made-up item ${i}`, description: '', acceptance_criteria: [], status: 'todo', priority: null, owner_id: uid(i % 20), estimate_hours: null, start_date: null, due_date: null, process_id: pid(i % 30), step_ids: [], details: {}, updated_at: t(i), sort_order: i, labels: [], sprint_id: null }));
  const delivery_work_item_comments = Array.from({ length: 800 }, (_, i) => ({ id: `00000000-0000-4000-8000-6${String(i).padStart(11, '0')}`, workspace_id: ws, work_item_id: iid(i % 400), author_id: uid(i % 20), body: `Made-up comment ${i}`, created_at: t(1000 + i), edited_at: null }));
  // Item 0 has 250 changes, so the newest 200 rule is tried; the rest have two or three each.
  const delivery_work_item_events = Array.from({ length: 1450 }, (_, i) => ({ id: i + 1, workspace_id: ws, work_item_id: i < 250 ? iid(0) : iid(1 + (i % 399)), actor_id: uid(i % 20), kind: 'changed', field: 'title', old_value: `a${i}`, new_value: `b${i}`, created_at: t(3000 + i) }));
  return { ws, pid, bid, uid, data: { process_sources, requirements, delivery_work_items, delivery_work_item_comments, delivery_work_item_events } as Record<string, Row[]> };
}

/** A fetch that answers as PostgREST does for the filters, order and paging the store uses, and records each request. */
function recordingFetch(data: Record<string, Row[]>, cap = 1000) {
  const requests: string[] = [];
  const urls: URL[] = [];
  const value = (v: string) => (v === 'null' ? null : v);
  const fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const table = url.pathname.split('/').pop()!;
    requests.push(table);
    urls.push(url);
    let rows = [...(data[table] ?? [])];
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'offset', 'limit'].includes(k)) continue;
      if (v.startsWith('eq.')) rows = rows.filter(r => String(r[k]) === v.slice(3));
      else if (v.startsWith('in.(')) { const set = new Set(v.slice(4, -1).split(',').map(x => x.replace(/^"|"$/g, ''))); rows = rows.filter(r => set.has(String(r[k]))); }
      else if (v.startsWith('is.')) rows = rows.filter(r => r[k] === value(v.slice(3)));
      else throw new Error(`the stand-in does not know ${k}=${v}`);
    }
    const order = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map(o => { const [col, dir] = o.split('.'); return { col: col!, desc: dir === 'desc' }; });
    rows.sort((a, b) => { for (const o of order) { const x = a[o.col] as never, y = b[o.col] as never; if (x !== y) return (x < y ? -1 : 1) * (o.desc ? -1 : 1); } return 0; });
    // The server's own cap: at most 1,000 rows a request on Supabase today, or what the test sets.
    const offset = Number(url.searchParams.get('offset') ?? 0), limit = Math.min(Number(url.searchParams.get('limit') ?? cap), cap);
    rows = rows.slice(offset, offset + limit);
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return { fetch, requests, urls };
}

test('the Supabase store against a recording stand-in: the requests before and after, and the same answers', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const { ws, pid, bid, uid, data } = tables();
  const net = recordingFetch(data);
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: net.fetch });
  const count = async <T,>(read: () => Promise<T>) => { const n = net.requests.length; const r = await read(); return { r, requests: net.requests.length - n }; };
  const boards = [bid(0), bid(1)];

  // The download's board part: each item's comments and history (before), the workspace's two reads (after).
  const items = (await Promise.all(boards.map(b => store.listWorkItems(b)))).flat();
  const beforeBoard = await count(async () => {
    const out: { comments: Record<string, unknown>; history: Record<string, unknown> } = { comments: {}, history: {} };
    for (const i of items) { const [c, h] = await Promise.all([store.listComments(i.id), store.listItemHistory(i.id)]); if (c.length) out.comments[i.id] = c; if (h.length) out.history[i.id] = h; }
    return out;
  });
  const afterBoard = await count(() => store.listWorkspaceActivity(ws));
  assert.deepEqual(afterBoard.r, beforeBoard.r, 'the same comments and history, item by item');
  assert.equal((afterBoard.r.history[items[0]!.id] ?? []).length, 200, 'the newest 200 of an item, as before');
  // The sources' text: one request per source (before), a few pages per process (after).
  const processes = Array.from({ length: 30 }, (_, i) => pid(i));
  const beforeText = await count(async () => { let n = 0; for (const p of processes) for (const s of data.process_sources!.filter(x => x.process_id === p)) { await store.getSourceSegments(s.id as string); n++; } return n; });
  const afterText = await count(async () => { let n = 0; for (const p of processes) n += Object.keys(await store.listSourceSegments(p)).length; return n; });
  assert.equal(afterText.r, beforeText.r);
  // A board's requirement codes: each process's register (before), the workspace's codes (after).
  const onBoard = [...new Set(items.filter(i => i.projectId === bid(0)).map(i => i.processId!))];
  const beforeCodes = await count(async () => Object.fromEntries(await Promise.all(onBoard.map(async p => [p, (await store.listRequirements(p)).map(r => ({ code: r.code, statement: r.statement, state: r.state }))]))));
  const afterCodes = await count(() => store.listRequirementCodes(ws));
  for (const p of onBoard) assert.deepEqual(afterCodes.r[p], beforeCodes.r[p], p);
  // My work: every item of both boards (before), the person's own (after).
  const beforeMine = await count(async () => (await Promise.all(boards.map(b => store.listWorkItems(b)))).flat().filter(i => i.ownerId === uid(3)));
  const afterMine = await count(() => store.listOwnWorkItems(boards, uid(3)));
  assert.deepEqual(afterMine.r, beforeMine.r);

  const counts = {
    'download, board comments and history': [beforeBoard.requests, afterBoard.requests],
    "download, the sources' text": [beforeText.requests, afterText.requests],
    'a board, requirement codes': [beforeCodes.requests, afterCodes.requests],
    'My work, the work items': [beforeMine.requests, afterMine.requests],
  };
  t.diagnostic(`requests before and after: ${JSON.stringify(counts)}`);
  assert.deepEqual(counts, {
    // Each joined read ends with one empty page (domain/store/allPages.ts): the server may answer fewer rows than asked.
    'download, board comments and history': [800, 5],
    "download, the sources' text": [90, 60],
    'a board, requirement codes': [15, 2],
    // Each board's whole read is paged too since block 3 of 12 to 13 December 2026, so a board past 1,000 is read whole.
    'My work, the work items': [4, 2],
  });
  // Every paged read ends its order with the id, so a page boundary never misses or repeats a row.
  const ordered = (table: string) => net.urls.filter(u => u.pathname.endsWith(`/${table}`) && u.searchParams.has('offset')).map(u => u.searchParams.get('order'));
  assert.ok(ordered('requirements').every(o => o === 'process_id.asc,sort_order.asc,id.asc'), String(ordered('requirements')));
  assert.ok(ordered('delivery_work_items').every(o => o === 'sort_order.asc,id.asc'), String(ordered('delivery_work_items')));
});

test('a server that answers 500 rows a page: every joined read still gives every row, once', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const { ws, pid, bid, uid, data } = tables();
  const full = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: recordingFetch(data).fetch });
  const net = recordingFetch(data, 500);
  const small = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: net.fetch });
  const a = await small.listWorkspaceActivity(ws);
  assert.deepEqual(a, await full.listWorkspaceActivity(ws));
  assert.equal(Object.values(a.comments).flat().length, 800);
  assert.equal(Object.values(a.history).flat().length, 1450 - 50, 'all but the 50 oldest of the item with 250');
  assert.deepEqual(await small.listRequirementCodes(ws), await full.listRequirementCodes(ws));
  assert.equal(Object.values(await small.listRequirementCodes(ws)).flat().length, 750);
  assert.deepEqual(await small.listOwnWorkItems([bid(0), bid(1)], uid(3)), await full.listOwnWorkItems([bid(0), bid(1)], uid(3)));
  assert.deepEqual(Object.keys(await small.listSourceSegments(pid(0))).length, 3);
  // Comments 500, 300, then empty; changes 500, 500, 450, then empty.
  assert.equal(net.requests.filter(x => x === 'delivery_work_item_comments').length, 3);
  assert.equal(net.requests.filter(x => x === 'delivery_work_item_events').length, 4);
});
