// A board of thousands (plan `claude/plan-12-to-13-dec.md`, third chat, block 3), on made-up items only: a board's
// cards are its items without their long texts, in the same order, read in pages; an item opened is read whole. The
// Supabase store's part runs where its client library is installed (CI), against a recording stand-in for the network.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { validateNewItem, lanesOf, type WorkItem } from './board.ts';
import { asCard, CARD_PAGE, withFull } from './cards.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const LONG = 'Made up for Avala OS: a description as long as a real one, with the context the team needs. '.repeat(8);

test('in the browser\'s store: the same items in the same order, without their texts; an item read whole; the lanes the same', async () => {
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  const project = await store.createProject(ws.id, 'Made-up board');
  const made: WorkItem[] = [];
  for (let i = 0; i < 450; i++) {
    const n = validateNewItem({ type: i % 50 === 0 ? 'epic' : 'story', title: `Made-up item ${i}`, description: LONG }, made);
    made.push(await store.createWorkItem(project.id, n));
  }
  const items = await store.listWorkItems(project.id);
  const cards = await store.listBoardCards(project.id);
  assert.equal(cards.length, 450);
  assert.deepEqual(cards.map(c => c.id), items.map(i => i.id), 'the same order');
  assert.deepEqual(cards, items.map(asCard), 'every field but the texts');
  assert.ok(cards.every(c => c.description === '' && c.acceptance.length === 0));
  assert.ok(items.every(i => i.description === LONG));
  // The lanes and counts the board shows are the same from the cards.
  const lane = (xs: WorkItem[]) => lanesOf(xs).map(l => [l.epic?.id ?? null, l.items.map(x => `${x.id}:${x.status}`)]);
  assert.deepEqual(lane(cards), lane(items));
  // An item opened is read whole, and takes its card's place without moving anything.
  const opened = await store.getWorkItem(cards[7]!.id);
  assert.deepEqual(opened, items[7]);
  const next = withFull(cards, opened!);
  assert.deepEqual(next.map(c => c.id), cards.map(c => c.id));
  assert.equal(next[7]!.description, LONG);
  assert.equal(next[8]!.description, '');
  assert.equal(await store.getWorkItem('00000000-0000-4000-8000-000000000000'), null);
});

type Row = Record<string, unknown>;

/** A fetch that answers as PostgREST does for these reads, at most `cap` rows a request, and records each request and its size. */
function recordingFetch(rows: Row[], cap = 1000) {
  const urls: URL[] = [];
  const bytes: number[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    urls.push(url);
    let out = [...rows];
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'offset', 'limit'].includes(k)) continue;
      if (v.startsWith('eq.')) out = out.filter(r => String(r[k]) === v.slice(3));
      else throw new Error(`the stand-in does not know ${k}=${v}`);
    }
    const order = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map(o => o.split('.')[0]!);
    out.sort((a, b) => { for (const c of order) { const x = a[c] as never, y = b[c] as never; if (x !== y) return x < y ? -1 : 1; } return 0; });
    const offset = Number(url.searchParams.get('offset') ?? 0), limit = Math.min(Number(url.searchParams.get('limit') ?? cap), cap);
    out = out.slice(offset, offset + limit);
    const cols = (url.searchParams.get('select') ?? '*').split(',');
    if (cols[0] !== '*') out = out.map(r => Object.fromEntries(cols.filter(c => c in r).map(c => [c, r[c]])));
    const body = JSON.stringify(out);
    bytes.push(body.length);
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return { fetch, urls, bytes };
}

test('the Supabase store: a board of 4,000 read whole, in pages, its cards a fraction of the size; an item read whole', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const board = '00000000-0000-4000-8000-200000000001';
  const ts = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString().replace('Z', '+00:00');
  // 4,000 items; several share a place in the order, so the id decides between them.
  const rows: Row[] = Array.from({ length: 4000 }, (_, i) => ({
    id: `00000000-0000-4000-8000-3${String((i * 7919) % 100000).padStart(11, '0')}`, workspace_id: 'ws', project_id: board, parent_id: null, item_type: 'story',
    title: `Made-up item ${i}`, description: LONG, acceptance_criteria: [`Made up: given ${i}, when it runs, then it is done.`, 'Made up: a second criterion.'],
    status: ['todo', 'in_progress', 'done'][i % 3], priority: null, owner_id: null, estimate_hours: null, start_date: null, due_date: null, process_id: null, step_ids: [],
    details: { requirements: [`FR-${i % 40}`], snapshot: { [`FR-${i % 40}`]: `Made-up statement ${i % 40}` } }, updated_at: ts(i), sort_order: Math.floor(i / 3), labels: [], sprint_id: null,
  }));
  const net = recordingFetch(rows);
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: net.fetch });
  const whole = await store.listWorkItems(board);
  const wholeRequests = net.urls.length, wholeBytes = net.bytes.reduce((a, b) => a + b, 0);
  const cards = await store.listBoardCards(board);
  const cardRequests = net.urls.length - wholeRequests, cardBytes = net.bytes.slice(wholeRequests).reduce((a, b) => a + b, 0);
  assert.equal(whole.length, 4000, 'every item, past the server\'s 1,000 a request');
  assert.equal(new Set(whole.map(i => i.id)).size, 4000, 'none twice');
  assert.deepEqual(cards, whole.map(asCard), 'the same cards in the same order');
  // Pages: 1,000 a request for the whole items (4, then the empty one); 500 for the cards (8, then the empty one).
  assert.equal(wholeRequests, 5);
  assert.equal(cardRequests, Math.ceil(4000 / CARD_PAGE) + 1);
  const cardUrls = net.urls.slice(wholeRequests);
  assert.ok(cardUrls.every(u => !u.searchParams.get('select')!.split(',').includes('description') && !u.searchParams.get('select')!.split(',').includes('acceptance_criteria')), 'the cards ask for no long text');
  assert.ok(cardUrls.every(u => u.searchParams.get('order') === 'sort_order.asc,id.asc'));
  t.diagnostic(`bytes for 4,000 items: whole ${wholeBytes}, cards ${cardBytes}`);
  assert.ok(cardBytes < wholeBytes / 2, `cards ${cardBytes} against ${wholeBytes}`);
  // One item, read whole when it opens.
  const one = await store.getWorkItem(whole[1234]!.id);
  assert.deepEqual(one, whole[1234]);
});
