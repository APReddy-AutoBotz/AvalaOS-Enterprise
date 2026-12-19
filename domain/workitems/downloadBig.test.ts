// A board past 1,000 items downloads every item with its sprint's name (the review of the evening of 12 December
// 2026, third chat, block 1: #473 on #450). The board's download reads the items whole through the store
// (`listWorkItems`, page by page past the server's 1,000 rows a request since #450), then writes the file with each
// item's sprint by name (#473). Here the Supabase store reads 2,500 made-up items through a recording stand-in for
// the network, as `cards.test.ts` does, and the file is built as `BoardPage` builds it. Runs where the client library
// is installed (CI). Every item here is made up for Avala OS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toAzureCsv, toJiraCsv } from './export.ts';

type Row = Record<string, unknown>;

/** A fetch that answers as PostgREST does for these reads, at most 1,000 rows a request. */
function standIn(rows: Row[]) {
  const urls: URL[] = [];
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
    const offset = Number(url.searchParams.get('offset') ?? 0), limit = Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000);
    out = out.slice(offset, offset + limit);
    const cols = (url.searchParams.get('select') ?? '*').split(',');
    if (cols[0] !== '*') out = out.map(r => Object.fromEntries(cols.filter(c => c in r).map(c => [c, r[c]])));
    return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return { fetch, urls };
}

/** RFC 4180, as `csv` writes it. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && s[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

test('the Supabase store: a board of 2,500 downloads every item once, each with its sprint\'s name, the backlog with none', async (t) => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  const board = '00000000-0000-4000-8000-200000000002';
  const sprints = [
    { id: '00000000-0000-4000-8000-500000000001', name: 'Made-up sprint 1' },
    { id: '00000000-0000-4000-8000-500000000002', name: 'Made-up sprint 2' },
  ];
  const sprintOf = (i: number) => (i % 3 === 2 ? null : sprints[i % 3]!);
  const rows: Row[] = Array.from({ length: 2500 }, (_, i) => ({
    id: `00000000-0000-4000-8000-4${String((i * 7919) % 100000).padStart(11, '0')}`, workspace_id: 'ws', project_id: board, parent_id: null, item_type: 'story',
    title: `Made-up item ${i}`, description: `Made up: what item ${i} is for.`, acceptance_criteria: [`Made up: given ${i}, then it is done.`],
    status: ['todo', 'in_progress', 'done'][i % 3], priority: null, owner_id: null, estimate_hours: null, start_date: null, due_date: null, process_id: null, step_ids: [],
    details: { requirements: [], snapshot: {} }, updated_at: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(), sort_order: Math.floor(i / 2), labels: [],
    sprint_id: sprintOf(i)?.id ?? null,
  }));
  const net = standIn(rows);
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: net.fetch });
  // As BoardPage's download: every item whole, then the file with the sprint's name.
  const full = await store.listWorkItems(board);
  assert.equal(full.length, 2500, 'every item, past the server\'s 1,000 a request');
  assert.ok(net.urls.length >= 3, 'read in pages');
  const sprintName = (id: string) => sprints.find(x => x.id === id)?.name ?? null;

  const [head, ...jira] = parseCsv(toJiraCsv(full, () => null, sprintName));
  const title = head!.indexOf('Summary'), description = head!.indexOf('Description');
  assert.equal(jira.length, 2500);
  assert.equal(new Set(jira.map(r => r[title])).size, 2500, 'every item once');
  const wrong = jira.filter(r => {
    const i = Number(r[title]!.replace('Made-up item ', ''));
    const want = sprintOf(i)?.name;
    return want ? !r[description]!.includes(`Sprint: ${want}`) : r[description]!.includes('Sprint: ');
  });
  assert.deepEqual(wrong.map(r => r[title]), [], 'each item with its own sprint, the backlog with none');

  const [aHead, ...azure] = parseCsv(toAzureCsv(full, () => null, sprintName));
  const aTitle = aHead!.indexOf('Title 1'), aDescription = aHead!.indexOf('Description');
  assert.equal(azure.length, 2500);
  assert.deepEqual(azure.filter(r => {
    const want = sprintOf(Number(r[aTitle]!.replace('Made-up item ', '')))?.name;
    return want ? !r[aDescription]!.includes(`Sprint: ${want}`) : r[aDescription]!.includes('Sprint: ');
  }).map(r => r[aTitle]), []);
});
