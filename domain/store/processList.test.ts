// My work, Processes and the Portfolio in one read (plan `claude/plan-12-to-13-dec.md`, third chat, block 2; #431's
// finding 1). Proved three ways, on made-up content only:
// 1. The Portfolio's effort is the same from the first edits of each kind as from History's every edit (`firstEdits`).
// 2. The cards are the same, byte for byte, read in one and one process at a time, through the in-browser store.
// 3. A recording stand-in for the network counts the Supabase store's requests before and after, on a made-up
//    workspace of 30 processes, and the cards come out the same. (The database function itself is held to each
//    read's own statement by supabase/tests/process_list_facts.sql.)
// 2 and 3 load the screens' own code, which needs React and the Supabase client: they run where those are installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { effortOf } from '../work/effort.ts';
import { firstEdits, type HistoryEdit } from './processList.ts';

const gold: ProcessModel = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const at = (min: number, ms = 0) => new Date(Date.UTC(2026, 11, 1, 9, 0, 0, ms) + min * 60_000).toISOString();

/** A made-up History, newest first as model_history lists it (then the higher number first). */
function history(n: number): HistoryEdit[] {
  // The earliest is a system change, which no kind counts.
  const origins = ['system', 'user', 'extraction', 'diagram', 'import'];
  const out = Array.from({ length: n }, (_, i) => ({
    origin: origins[(i * 7) % origins.length]!,
    summary: i % 11 === 4 ? 'Started from a typical AP invoice process' : `Made-up edit ${i}`,
    // Several at the same minute, so ties are tried.
    createdAt: at(Math.floor(i / 3)), seq: i,
  }));
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.seq - a.seq).map(({ seq: _s, ...e }) => e);
}

test('the effort counts are the same from the first edit of each kind as from History\'s every edit', () => {
  const byHand = (e: HistoryEdit) => (e.origin === 'user' || e.origin === 'system') && !e.summary.startsWith('Started');
  for (const n of [0, 1, 2, 5, 12, 40, 200]) for (const only of [false, true]) {
    for (const model of [gold, { ...gold, steps: [] }, null]) {
      // Also a History with no reading and no typical start, where the first edit by a person decides.
      const edits = only ? history(n).filter(byHand) : history(n);
      const input = { sources: [{ key: 'doc-1', createdAt: at(-30) }, { key: 'own-1', createdAt: at(-5) }], firstRevisionAt: at(-10), model, documents: [] };
      assert.deepEqual(effortOf({ ...input, edits: firstEdits(edits) }), effortOf({ ...input, edits }), `${n} edits${only ? ' by hand' : ''}, ${model ? model.steps.length : 'no'} steps`);
    }
  }
  // At most one of each kind, in the function's order, each the earliest of its kind; among edits at the same time,
  // the one History lists first.
  const tie: HistoryEdit[] = [
    { origin: 'user', summary: 'Made-up later', createdAt: at(9) },
    { origin: 'user', summary: 'Started from a typical AP invoice process, again', createdAt: at(5) },
    { origin: 'user', summary: 'Started from a typical AP invoice process', createdAt: at(5) },
    { origin: 'extraction', summary: 'Made-up reading', createdAt: at(7) },
    { origin: 'user', summary: 'Made-up first', createdAt: at(1) },
  ];
  assert.deepEqual(firstEdits(tie).map(e => e.summary), ['Started from a typical AP invoice process, again', 'Made-up reading', 'Made-up first']);
  assert.deepEqual(firstEdits([]), []);
});

/** The screens' code, where React is installed; null here otherwise. */
async function screens() {
  try {
    const facts = await import('../../journey/processFacts.ts');
    const { createMemoryStore } = await import('../../journey/store/memoryStore.ts');
    return { ...facts, createMemoryStore };
  } catch { return null; }
}

test('the cards are the same, byte for byte, read in one and one process at a time (in-browser store)', async (t) => {
  const s = await screens();
  if (!s) { t.skip('React is not installed here'); return; }
  const store = s.createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  // More made-up processes: one with a working draft from the made-up record, one with nothing yet.
  const made = await store.createProcess(ws.id, 'Made-up invoices for the one read');
  await store.startDraft(made.id);
  // Proposals waiting, a review comment, and the look in the sources shared on the server, so each part is compared.
  const sample = (await store.listProcesses(ws.id)).find(p => p.id !== made.id)!;
  await store.saveProposals(made.id, (await store.listProposals(sample.id)).slice(0, 3).map((x, i) => ({ ...x, state: i === 2 ? 'rejected' : 'selected' })));
  await store.addSectionComment(made.id, { docType: 'pdd', sectionKey: 'made-up', sectionTitle: 'Made-up section', body: 'Made up for Avala OS.' });
  await store.saveSourceLook(made.id, ws.id, { look: { sources: 'made-up', looked: ['made-up-question'], found: [], questions: 1, passages: 2, tokens: 300, calls: 1 }, dismissed: ['made-up'] }, null);
  await store.createProcess(ws.id, 'Made-up process with nothing yet');
  const processes = await store.listProcesses(ws.id);
  const versions = await s.versionRows(store, ws.id);
  const one = await s.loadWorkspaceFacts(store, ws.id, processes, undefined, versions);
  assert.ok(one, 'the in-browser store has the one read');
  const old = await Promise.all(processes.map(p => s.loadProcessFacts(store, p, undefined, versions.get(p.id))));
  assert.equal(JSON.stringify(one), JSON.stringify(old));
  assert.ok(old.some(f => f.card), 'a card with an assessment was compared');
  assert.ok(old.some(f => f.proposalsWaiting > 0) && old.some(f => (f.comments?.length ?? 0) > 0), 'proposals waiting and a comment were compared');
  // Without the one read (the database before the migration), the list reads each process as before.
  const before: typeof store = Object.create(store);
  before.listProcessFacts = async () => null;
  assert.equal(await s.loadWorkspaceFacts(before, ws.id, processes, undefined, versions), null);
});

// ------------------------------------------------------------------ the Supabase store against a recording stand-in

type Row = Record<string, unknown>;

/** A made-up workspace of 30 processes, as the database holds it, and the one read's rows restated from the same rows. */
function tables() {
  const ws = '00000000-0000-4000-8000-000000000001';
  const pid = (i: number) => `00000000-0000-4000-8000-1000000000${String(i).padStart(2, '0')}`;
  const rid = (i: number, r: number) => `00000000-0000-4000-8000-2${String(i).padStart(9, '0')}${r}0`;
  const uid = (i: number) => `00000000-0000-4000-8000-4${String(i).padStart(11, '0')}`;
  const t = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString().replace('Z', '+00:00');
  const model = (i: number): ProcessModel => ({ ...gold, meta: { ...gold.meta, name: `Made-up process ${i}` }, steps: gold.steps.slice(0, 3 + (i % 9)) });
  const processes = Array.from({ length: 30 }, (_, i) => ({ id: pid(i), workspace_id: ws, name: `Made-up process ${i}`, description: '', updated_at: t(5000 - i), analyst_id: uid(i % 4), architect_id: null, approver_id: uid(1), archived_at: null }));
  const process_model_revisions = processes.flatMap((p, i) => [
    ...(i % 5 === 4 ? [] : [{ id: rid(i, 1), process_id: p.id, rev_no: 1, state: i % 3 === 0 ? 'approved' : 'superseded', edit_seq: 3, model_hash: `h${i}`, based_on: null, created_at: t(i), updated_at: t(i + 1), approved_at: t(i + 1), approved_by: uid(1), model: model(i) }]),
    // A working draft's hash as the server writes it with each edit; one in seven has none (written before hashes were).
    ...(i % 5 === 4 || i % 3 === 0 ? [] : [{ id: rid(i, 2), process_id: p.id, rev_no: 2, state: 'working', edit_seq: 7, model_hash: i % 7 === 1 ? null : `w${i}`, based_on: rid(i, 1), created_at: t(i + 2), updated_at: t(i + 3), approved_at: null, approved_by: null, model: { ...model(i), steps: gold.steps } }]),
  ]);
  const work_item_proposals = processes.flatMap((p, i) => Array.from({ length: i % 4 }, (_, k) => ({ process_id: p.id, derivation_key: `k-${k}`, item_type: 'story', parent_key: null, title: `Made-up ${k}`, description: '', acceptance_criteria: [], step_ids: [], requirement_codes: [], state: ['proposed', 'selected', 'edited', 'rejected'][k % 4], rejected_reason: null, user_edited: false, sort_order: k, confirmed_work_item_id: null, base_hash: null, updated_at: t(k) })));
  const assessments = processes.filter((_, i) => i % 2 === 0).map((p, i) => ({ process_id: p.id, overrides: [], model_revision_id: null, updated_at: t(i) }));
  // A look as the browser keeps it (SourceLook in domain/assistant/sourceLook.ts), with nothing found.
  const process_source_looks = processes.filter((_, i) => i % 3 === 1).map(p => ({ process_id: p.id, look: { sources: 'made-up', looked: ['made-up-question'], found: [], questions: 1, passages: 2, tokens: 300, calls: 1 }, dismissed: ['made-up'], version: 2 }));
  const document_comments = processes.flatMap((p, i) => Array.from({ length: i % 3 }, (_, c) => ({ id: `00000000-0000-4000-8000-6${String(i * 10 + c).padStart(11, '0')}`, process_id: p.id, doc_type: 'pdd', section_key: `s-${c}`, section_title: `Made-up ${c}`, author_id: uid(c), body: 'Made up.', created_at: t(100 + i * 10 + c), edited_at: null, resolved_at: c === 1 ? t(200) : null, resolved_by: c === 1 ? uid(1) : null })));
  const process_list_facts = processes.map(p => {
    const revs = process_model_revisions.filter(r => r.process_id === p.id).sort((a, b) => b.rev_no - a.rev_no);
    const cur = revs.find(r => r.state === 'working') ?? revs.find(r => r.state === 'approved');
    const last = revs[0];
    return { id: p.id, facts: {
      revisions: revs.map(({ model: _m, process_id: _p, ...r }) => r), model: cur?.model ?? null, latest_model: last && last.id !== cur?.id ? last.model : null,
      model_revision: cur?.id ?? null, latest_revision: last && last.id !== cur?.id ? last.id : null, model_kept: false, latest_kept: false,
      proposal_states: work_item_proposals.filter(w => w.process_id === p.id).sort((a, b) => a.sort_order - b.sort_order).map(w => w.state),
      assessment: assessments.find(a => a.process_id === p.id) ? { overrides: assessments.find(a => a.process_id === p.id)!.overrides } : null,
      look: process_source_looks.find(l => l.process_id === p.id) ?? null,
      comments: document_comments.filter(c => c.process_id === p.id).map(({ process_id: _p, ...c }) => c), sources: [], first_edits: [],
    } };
  });
  return { ws, data: { processes, process_model_revisions, work_item_proposals, assessments, process_source_looks, document_comments, process_list_facts } as Record<string, Row[]> };
}

/** A fetch that answers as PostgREST does for what these reads send, and records each request; an rpc it lacks is not there. */
function recordingFetch(data: Record<string, Row[]>) {
  const requests: string[] = [];
  const urls: URL[] = [];
  const bodies: Record<string, unknown>[] = [];
  /** The bytes of each answer, by what was read. */
  const bytes: { table: string; n: number }[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const table = url.pathname.split('/').pop()!;
    requests.push(table);
    urls.push(url);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {};
    bodies.push(body);
    if (url.pathname.includes('/rpc/') && !data[table]) return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    let rows = [...(data[table] ?? [])];
    // The one read leaves out a model the browser holds with the same hash, as process_list_facts does.
    if (table === 'process_list_facts') rows = rows.map(r => ({ ...r, facts: heldOut(r.facts as Row, (body.kept ?? {}) as Record<string, string>) }));
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'offset', 'limit'].includes(k)) continue;
      if (v.startsWith('eq.')) rows = rows.filter(r => String(r[k]) === v.slice(3));
      else if (v === 'is.null') rows = rows.filter(r => r[k] === null);
      else if (v === 'not.is.null') rows = rows.filter(r => r[k] !== null);
      else throw new Error(`the stand-in does not know ${k}=${v}`);
    }
    const order = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map(o => { const [col, dir] = o.split('.'); return { col: col!, desc: dir === 'desc' }; });
    rows.sort((a, b) => { for (const o of order) { const x = a[o.col] as never, y = b[o.col] as never; if (x !== y) return (x < y ? -1 : 1) * (o.desc ? -1 : 1); } return 0; });
    const offset = Number(url.searchParams.get('offset') ?? 0), limit = Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000);
    rows = rows.slice(offset, offset + limit);
    const select = url.searchParams.get('select');
    if (select && select !== '*') { const cols = select.split(','); rows = rows.map(r => Object.fromEntries(cols.filter(c => c in r).map(c => [c, r[c]]))); }
    const text = JSON.stringify(rows);
    bytes.push({ table, n: Buffer.byteLength(text) });
    return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return { fetch, requests, urls, bodies, bytes };
}

/** A row of the one read with the models the browser holds left out, as the database function leaves them out. */
function heldOut(facts: Row, kept: Record<string, string>): Row {
  const hash = (id: unknown) => ((facts.revisions as Row[]).find(r => r.id === id)?.model_hash ?? null) as string | null;
  const same = (id: unknown) => typeof id === 'string' && hash(id) !== null && kept[id] === hash(id);
  const out = { ...facts };
  if (same(facts.model_revision)) { out.model = null; out.model_kept = true; }
  if (facts.latest_revision && same(facts.latest_revision)) { out.latest_model = null; out.latest_kept = true; }
  return out;
}

test('the Supabase store against a recording stand-in: the same cards in one read, the requests before and after', async (t) => {
  const s = await screens();
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  if (!s) { t.skip('React is not installed here'); return; }
  const { ws, data } = tables();
  const net = recordingFetch(data);
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: net.fetch });
  const processes = await store.listProcesses(ws);
  assert.equal(processes.length, 30);
  const count = async <T,>(read: () => Promise<T>) => { const n = net.requests.length; const r = await read(); return { r, requests: net.requests.length - n }; };
  const before = await count(() => Promise.all(processes.map(p => s.loadProcessFacts(store, p))));
  const after = await count(() => s.loadWorkspaceFacts(store, ws, processes));
  assert.equal(JSON.stringify(after.r), JSON.stringify(before.r), 'the same cards, byte for byte');
  assert.ok(before.r.filter(f => f.card).length >= 20, 'cards with an assessment were compared');
  t.diagnostic(`requests before and after: ${JSON.stringify([before.requests, after.requests])}`);
  // Before: six reads a process (for one with no revision its model is not read, but its sources are: My work says
  // whether they are there, 22 December 2026). After: one page of up to 50 processes, then the empty page that ends
  // the read; none of the six has sources, so none is asked which are archived.
  const noRevision = processes.filter(p => !data.process_model_revisions!.some(r => r.process_id === p.id)).length;
  assert.equal(noRevision, 6);
  assert.deepEqual([before.requests, after.requests], [30 * 6 - noRevision + noRevision, 2]);
  // Paged in the order of the process's id, so a page never misses or repeats one.
  assert.ok(net.urls.filter(u => u.pathname.endsWith('/rpc/process_list_facts')).every(u => u.searchParams.get('order') === 'id.asc' && u.searchParams.get('limit') === '50'));

  // Before the migration is applied: the database has no such function, and the list reads each process as before.
  const without = { ...data };
  delete without.process_list_facts;
  const old = recordingFetch(without);
  const plain = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: old.fetch });
  assert.equal(await plain.listProcessFacts(ws), null);
  assert.equal(await s.loadWorkspaceFacts(plain, ws, processes), null);
});

test('the Supabase store against a recording stand-in: models kept by their hash are not downloaded again, and the cards are the same', async (t) => {
  const s = await screens();
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  if (!s) { t.skip('React is not installed here'); return; }
  const { ws, data } = tables();
  const net = recordingFetch(data);
  const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: net.fetch });
  const processes = await store.listProcesses(ws);
  const oneByOne = await Promise.all(processes.map(p => s.loadProcessFacts(store, p)));
  const facts = () => net.bytes.filter(b => b.table === 'process_list_facts');
  const read = async () => { const n = facts().length; const r = await s.loadWorkspaceFacts(store, ws, processes); return { r, bytes: facts().slice(n).reduce((a, b) => a + b.n, 0), body: net.bodies.filter((_, i) => net.requests[i] === 'process_list_facts').at(-1)! }; };

  const first = await read();
  // Nothing held yet: the call is the same as before this change.
  assert.equal(first.body.kept, undefined);
  const second = await read();
  assert.equal(JSON.stringify(first.r), JSON.stringify(oneByOne), 'the first read: the same cards as one at a time');
  assert.equal(JSON.stringify(second.r), JSON.stringify(oneByOne), 'the second read, with the models held: the same cards, byte for byte');
  // Every model with a hash is held and named; one with no hash is not.
  const hashed = (data.process_model_revisions as Row[]).filter(r => r.model_hash !== null).map(r => r.id as string);
  const named = Object.keys(second.body.kept as Record<string, string>);
  assert.ok(named.length >= 15 && named.every(id => hashed.includes(id)), `${named.length} models held`);
  t.diagnostic(`bytes of the one read, first and second: ${JSON.stringify([first.bytes, second.bytes])}`);
  assert.ok(second.bytes < first.bytes / 3, 'the models are not downloaded again');

  // A model changed meanwhile: its new text comes, and only its process's card changes, to what reading it alone gives.
  const revs = data.process_model_revisions as Row[];
  const changed = revs.find(r => r.state === 'working' && r.model_hash !== null)!;
  changed.model = { ...(changed.model as ProcessModel), steps: (changed.model as ProcessModel).steps.slice(0, 2) };
  changed.model_hash = 'changed';
  const f = (data.process_list_facts as Row[]).find(r => r.id === changed.process_id)!.facts as Row;
  f.model = changed.model;
  (f.revisions as Row[]).find(r => r.id === changed.id)!.model_hash = 'changed';
  const third = await read();
  const alone = await Promise.all(processes.map(p => s.loadProcessFacts(store, p)));
  assert.equal(JSON.stringify(third.r), JSON.stringify(alone), 'after a change: the same cards as one at a time');
  const at = processes.findIndex(p => p.id === changed.process_id);
  assert.notEqual(JSON.stringify(third.r[at]), JSON.stringify(first.r[at]), 'the changed process\'s card changed');
  assert.ok(third.bytes > second.bytes, 'the changed model was downloaded');

  // A model left out that this page does not hold (never expected): that process is read alone, and its card is right.
  const fresh = create('http://made-up.invalid', 'made-up-publishable-key', { fetch: net.fetch });
  const bogus = (data.process_list_facts as Row[]).find(r => (r.facts as Row).model_revision && (r.facts as Row).model)!;
  const saved = { ...(bogus.facts as Row) };
  bogus.facts = { ...saved, model: null, model_kept: true };
  const before = net.requests.length;
  const lone = await s.loadWorkspaceFacts(fresh, ws, processes);
  bogus.facts = saved;
  assert.equal(JSON.stringify(lone), JSON.stringify(alone), 'a model that cannot be put back: that process read alone');
  assert.ok(net.requests.slice(before).includes('process_model_revisions'), 'and it was read alone');
});
