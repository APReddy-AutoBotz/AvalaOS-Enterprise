// Paging past the server's own cap (round 3 of 11 to 12 December 2026, the review's ask of the 12th): a stand-in server
// that answers at most 500 rows a page, whatever was asked, and a read of 2,345 rows. Every row comes back once, in
// order; the read ends at an empty page. The old rule (stop at the first page shorter than asked) would have stopped
// after 500. Also: every paged read of the Supabase store ends its order with the id.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { allPages, type PageRead } from './allPages.ts';

/** A server holding `n` numbered rows that answers at most `cap` a request, recording each range asked. */
function server(n: number, cap: number) {
  const asked: [number, number][] = [];
  const read: PageRead<number> = async (from, to) => {
    asked.push([from, to]);
    const rows = Array.from({ length: Math.max(0, Math.min(n, to + 1, from + cap) - from) }, (_, i) => from + i);
    return { data: rows, error: null };
  };
  return { read, asked };
}
const never = (e: unknown): never => { throw e; };

test('a server that answers 500 rows a page: every row once, in order, ending at an empty page', async () => {
  const s = server(2_345, 500);
  const rows = await allPages(s.read, never);
  assert.equal(rows.length, 2_345);
  assert.deepEqual(rows, Array.from({ length: 2_345 }, (_, i) => i), 'each row once, in order');
  assert.deepEqual(s.asked, [[0, 999], [500, 1_499], [1_000, 1_999], [1_500, 2_499], [2_000, 2_999], [2_345, 3_344]]);
});

test('a server that answers what is asked: whole pages, then an empty one; an empty read asks once', async () => {
  const s = server(2_000, 1_000);
  assert.equal((await allPages(s.read, never)).length, 2_000);
  assert.deepEqual(s.asked, [[0, 999], [1_000, 1_999], [2_000, 2_999]]);
  const e = server(0, 1_000);
  assert.deepEqual(await allPages(e.read, never), []);
  assert.equal(e.asked.length, 1);
  // A smaller page size, as the sources' text uses.
  const t = server(45, 1_000);
  assert.equal((await allPages(t.read, never, 20)).length, 45);
  assert.deepEqual(t.asked, [[0, 19], [20, 39], [40, 59], [45, 64]]);
});

test('an error stops the read and is handed on', async () => {
  let pages = 0;
  const read: PageRead<number> = async from => (++pages === 2 ? { data: null, error: { message: 'made-up failure' } } : { data: [from], error: null });
  await assert.rejects(allPages(read, e => { throw new Error(`failed: ${(e as { message: string }).message}`); }), /failed: made-up failure/);
  assert.equal(pages, 2);
});

test('every paged read of the Supabase store ends its order with the id', () => {
  const store = fs.readFileSync(new URL('../../journey/store/supabaseStore.ts', import.meta.url), 'utf8');
  const reads = [...store.matchAll(/allPages<any>\(\(from, to\) => (db\.from\('(\w+)'\)[^\n]*?)\.range\(from, to\)/g)];
  assert.ok(reads.length >= 5, `${reads.length} paged reads`);
  for (const r of reads) {
    const orders = [...r[1]!.matchAll(/\.order\('(\w+)'/g)].map(x => x[1]);
    assert.equal(orders.at(-1), 'id', `${r[2]}: ordered by ${orders.join(', ')}`);
  }
});
