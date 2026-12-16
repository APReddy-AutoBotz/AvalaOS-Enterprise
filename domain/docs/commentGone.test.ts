// A review comment deleted by someone else after the page read it. Fails on next at 335a929: an editor resolving it
// read "Only the author or an editor can resolve a comment.", its author changing it read "Only the person who wrote
// a comment can change it.", and deleting it again was refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { StoreError } from '../../journey/store/types.ts';
import { troubleKind } from '../site/trouble.ts';
import { COMMENT_GONE } from './commentGone.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));

async function refusal(p: Promise<unknown>) {
  try { await p; } catch (e) { if (e instanceof StoreError) return e; throw e; }
  return assert.fail('expected a refusal');
}

test('in the browser: changing or resolving a comment deleted meanwhile says so; deleting it again does nothing', async () => {
  const store = createMemoryStore({ demo: structuredClone(demo) });
  const p = (await store.listProcesses((await store.listWorkspaces())[0]!.id))[0]!;
  const c = await store.addSectionComment(p.id, { docType: 'pdd', sectionKey: 's-2-4', sectionTitle: 'Detailed As-Is steps', body: 'Made-up: a comment.' });
  await store.deleteSectionComment(c.id);
  for (const act of [() => store.editSectionComment(c.id, 'Made-up: changed.'), () => store.resolveSectionComment(c.id, true)]) {
    const e = await refusal(act());
    assert.equal(e.status, 404);
    assert.equal(e.message, COMMENT_GONE);
    assert.equal(troubleKind(e), 'changed');
  }
  await store.deleteSectionComment(c.id);
  assert.deepEqual(await store.listSectionComments(p.id), []);
});

test('online: a change that reaches no row says "deleted meanwhile" when the comment is gone, and keeps the rights words when it is there', async t => {
  let create: typeof import('../../journey/store/supabaseStore.ts').createSupabaseStore;
  try { ({ createSupabaseStore: create } = await import('../../journey/store/supabaseStore.ts')); } catch { t.skip('the Supabase client library is not installed here'); return; }
  for (const there of [false, true]) {
    // PostgREST as the row rules leave it: the update or delete reaches no row; the read finds the comment or not.
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const rows = method === 'GET' && there ? [{ id: 'made-up-comment' }] : [];
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof globalThis.fetch;
    const store = create('http://made-up.invalid', 'made-up-publishable-key', { fetch });
    const edit = await refusal(store.editSectionComment('made-up-comment', 'Made-up: changed.'));
    const resolve = await refusal(store.resolveSectionComment('made-up-comment', true));
    if (there) {
      assert.deepEqual([edit.status, resolve.status], [403, 403]);
      assert.match(edit.message, /^Only the person who wrote/);
      await refusal(store.deleteSectionComment('made-up-comment'));
    } else {
      assert.deepEqual([edit.status, edit.message, resolve.status, resolve.message], [404, COMMENT_GONE, 404, COMMENT_GONE]);
      await store.deleteSectionComment('made-up-comment');
    }
  }
});
