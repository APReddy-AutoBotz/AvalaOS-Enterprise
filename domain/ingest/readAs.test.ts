// "Read it as one" and "Read it as a Word document again" (journey/process/readAs.ts) against a recording stand-in of
// the store: each press adds the other reading of the same file and archives the one shown; nothing is deleted. Made-up
// files only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { READER_WORDS } from './parsers/words.ts';
import { docx, p } from './fixtures/awkward/build.ts';
import { pressOnce, readAsDocument, readAsTranscript } from '../../journey/process/readAs.ts';
import type { IngestSegment } from './segment.ts';
import type { JourneyStore, NewSource, SourceRow } from '../../journey/store/types.ts';

const TEAMS = docx({ body: p('Made-up review') + p('Asha Rao   0:03') + p('We check the PO.') + p('Ben Kumar   0:10') + p('And the receipt.') + p('Asha Rao   0:20') + p('Then we post it.') });

/** The store's three calls these use, kept in memory and recorded. */
function standIn(rows: SourceRow[], segments: Record<string, IngestSegment[]>) {
  const calls: string[] = [];
  const store = {
    getSourceSegments: async (id: string) => { calls.push(`read ${id}`); return segments[id]; },
    addSource: async (_process: string, s: NewSource) => {
      calls.push(`add ${s.key} ${s.kind}`);
      const row: SourceRow = { id: `id-${s.key}`, key: s.key, title: s.title, fileName: s.fileName, format: s.format, kind: s.kind, inferred: s.inferred, segmentCount: s.segments.length, warnings: s.warnings, createdAt: new Date(Date.parse(rows.at(-1)!.createdAt) + 60_000).toISOString(), archived: false };
      rows.push(row);
      segments[row.id] = s.segments;
      return row;
    },
    archiveSource: async (id: string) => { calls.push(`archive ${id}`); rows.find(r => r.id === id)!.archived = true; },
  } as unknown as JourneyStore;
  return { store, calls };
}

test('read as one, then as a Word document again: each press adds the other reading and archives the one shown', async () => {
  const parsed = await parseFile({ name: 'made-up-review.docx', bytes: TEAMS, sourceId: 'doc-1' });
  assert.equal(parsed.status, 'ok');
  if (parsed.status !== 'ok') return;
  const first: SourceRow = { id: 'id-doc-1', key: 'doc-1', title: 'made-up-review', fileName: 'made-up-review.docx', format: 'docx', kind: 'Word document', inferred: false, segmentCount: parsed.segments.length, warnings: parsed.warnings, createdAt: '2026-12-12T03:00:00.000Z', archived: false };
  const rows = [first];
  const { store, calls } = standIn(rows, { 'id-doc-1': parsed.segments });

  assert.equal(await readAsTranscript(store, 'p1', first, rows), null);
  const transcript = rows.find(r => r.key === 'doc-2')!;
  assert.deepEqual(calls, ['read id-doc-1', 'add doc-2 Meeting transcript', 'archive id-doc-1']);
  assert.deepEqual([transcript.segmentCount, transcript.warnings, first.archived], [4, [READER_WORDS.readAsTranscript(3)], true]);

  assert.equal(await readAsDocument(store, 'p1', transcript, rows), null);
  const again = rows.find(r => r.key === 'doc-3')!;
  assert.deepEqual(calls.slice(3), ['read id-doc-1', 'add doc-3 Word document', 'archive id-doc-2']);
  assert.deepEqual([again.segmentCount, again.warnings, transcript.archived], [parsed.segments.length, [READER_WORDS.looksLikeTranscript], true]);
  assert.equal(rows.filter(r => !r.archived).length, 1, 'one reading of the file in use at a time; the others archived, never deleted');
});

test('a press that cannot be done says why and changes nothing', async () => {
  const plain: IngestSegment[] = [{ id: 'doc-1:1', sourceId: 'doc-1', kind: 'paragraph', text: 'Made-up words.', locator: { lineStart: 1 } }];
  const row: SourceRow = { id: 'id-doc-1', key: 'doc-1', title: 'x', fileName: 'x.docx', format: 'docx', kind: 'Word document', inferred: false, segmentCount: 1, warnings: [], createdAt: '2026-12-12T03:00:00.000Z', archived: false };
  const one = standIn([row], { 'id-doc-1': plain });
  assert.equal(await readAsTranscript(one.store, 'p1', row, [row]), READER_WORDS.notATranscriptNow);
  assert.deepEqual(one.calls, ['read id-doc-1']);
  const t: SourceRow = { ...row, id: 'id-doc-2', key: 'doc-2', kind: 'Meeting transcript' };
  const two = standIn([t], {});
  assert.equal(await readAsDocument(two.store, 'p1', t, [t]), READER_WORDS.noWordReading);
  assert.deepEqual(two.calls, []);
});

test('one press at a time: a second press while the first works does nothing, and the buttons are told to wait', async () => {
  const held = { current: false };
  const busy: boolean[] = [];
  let release!: () => void;
  let runs = 0;
  const work = () => new Promise<void>(res => { runs++; release = res; });
  const first = pressOnce(held, b => busy.push(b), work);
  // A double click, and the other button, while the first press is still working.
  assert.equal(await pressOnce(held, b => busy.push(b), work), false);
  assert.equal(await pressOnce(held, b => busy.push(b), work), false);
  assert.deepEqual([runs, busy], [1, [true]], 'only the first press runs; the buttons are disabled');
  release();
  assert.equal(await first, true);
  assert.deepEqual(busy, [true, false], 'enabled again when it ends');
  // After it ends, a press works again; a press that fails still lets the buttons go.
  assert.equal(await pressOnce(held, () => {}, async () => {}), true);
  await assert.rejects(pressOnce(held, () => {}, async () => { throw new Error('made up'); }));
  assert.equal(held.current, false);
});
