import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepUnderFreeKey, nextKeyLike, SOURCE_KEY_TAKEN, SOURCE_KEY_TAKEN_WORDS, underKey } from './keepFile.ts';
import type { IngestSegment } from '../ingest/segment.ts';
import { parseFile } from '../ingest/parsers/index.ts';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { createSupabaseStore } from '../../journey/store/supabaseStore.ts';
import type { NewSource } from '../../journey/store/types.ts';

const read = async (name: string, text: string, key: string): Promise<NewSource> => {
  const r = await parseFile({ name, bytes: new TextEncoder().encode(text), sourceId: key });
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') throw new Error('not read');
  return { key, title: name, fileName: name, format: r.format as NewSource['format'], kind: 'Text', segments: r.segments, inferred: false, warnings: r.warnings, byteSize: text.length };
};
const WORDS = 'Made-up procedure.\n\n1. The made-up clerk   checks the form.\n2. The made-up clerk posts it.';

test('the next key is the next free one of the same kind, an archived source\'s key counted as taken', () => {
  assert.equal(nextKeyLike('doc-1', ['doc-1']), 'doc-2');
  assert.equal(nextKeyLike('doc-1', ['call-1', 'doc-1', 'doc-2', 'doc-4']), 'doc-3');
  assert.equal(nextKeyLike('call-12', ['doc-1']), 'call-1');
  assert.equal(nextKeyLike('doc-1', []), 'doc-2', 'the key refused is taken even when the list does not show it yet');
});

test('a source under another key is the file read under that key from the start', async () => {
  const under1 = await read('made-up.md', WORDS, 'doc-1');
  assert.deepEqual(underKey(under1, 'doc-7'), await read('made-up.md', WORDS, 'doc-7'));
  assert.equal(under1.segments[0]!.sourceId, 'doc-1', 'the reading passed in is not changed');
});

test('two people adding a file at the same moment: both are kept, each under its own key', async () => {
  // A store that keeps one source per key, as both stores do; the two start from the same list.
  const kept = new Map<string, { key: string; segments: IngestSegment[] }>();
  const store = {
    add: async (s: { key: string; segments: IngestSegment[] }) => {
      await Promise.resolve();
      if (kept.has(s.key)) throw Object.assign(new Error(SOURCE_KEY_TAKEN_WORDS), { code: SOURCE_KEY_TAKEN });
      kept.set(s.key, s);
    },
    keys: async () => [...kept.keys()],
  };
  const sources = await Promise.all(Array.from({ length: 5 }, (_, i) => read(`made-up-${i}.txt`, `Made-up words ${i}.`, 'doc-1')));
  const done = await Promise.all(sources.map(s => keepUnderFreeKey(s, store)));
  assert.deepEqual([...kept.keys()].sort(), ['doc-1', 'doc-2', 'doc-3', 'doc-4', 'doc-5']);
  done.forEach((s, i) => {
    assert.equal(s.segments[0]!.text, `Made-up words ${i}.`);
    assert.ok(s.segments.every(x => x.sourceId === s.key && x.id.startsWith(`${s.key}:`)));
  });
});

test('any other refusal is passed on at once, and a key refused every time ends', async () => {
  const s = await read('made-up.txt', 'Made-up words.', 'doc-1');
  let asked = 0;
  await assert.rejects(keepUnderFreeKey(s, { add: async () => { asked++; throw new Error('No connection'); }, keys: async () => [] }), /No connection/);
  assert.equal(asked, 1);
  asked = 0;
  await assert.rejects(keepUnderFreeKey(s, { add: async () => { asked++; throw Object.assign(new Error(SOURCE_KEY_TAKEN_WORDS), { code: SOURCE_KEY_TAKEN }); }, keys: async () => [] }), { message: SOURCE_KEY_TAKEN_WORDS });
  assert.equal(asked, 8);
});

test('both stores refuse a taken key by its code, in plain words', async () => {
  const s = await read('made-up.txt', 'Made-up words.', 'doc-1');
  const refusal = { status: 409, code: SOURCE_KEY_TAKEN, message: SOURCE_KEY_TAKEN_WORDS };
  // The live store: what the database answers for its "one source per key" rule, as PostgREST sends it.
  const live = createSupabaseStore('https://made-up.supabase.co', 'made-up-key', {
    fetch: (async (input: unknown, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      if (url.includes('/process_sources') && init?.method === 'POST') return json({ code: '23505', details: 'Key (process_id, source_key)=(made-up, doc-1) already exists.', hint: null, message: 'duplicate key value violates unique constraint "process_sources_process_id_source_key_key"' }, 409);
      return json([{ id: 'p1', workspace_id: 'w1', name: 'Made-up process', created_at: '2026-12-16T00:00:00Z', updated_at: '2026-12-16T00:00:00Z', archived_at: null }]);
    }) as typeof fetch,
  });
  await assert.rejects(live.addSource('p1', s), refusal);
  const demo = JSON.parse((await import('node:fs')).readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
  const memory = createMemoryStore({ demo });
  const process = (await memory.listProcesses((await memory.listWorkspaces())[0]!.id))[0]!;
  const taken = (await memory.listSources(process.id))[0]!.key;
  await assert.rejects(memory.addSource(process.id, underKey(s, taken)), refusal);
});
