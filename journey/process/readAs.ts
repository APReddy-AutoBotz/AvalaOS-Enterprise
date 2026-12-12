// "Read it as one" and "Read it as a Word document again" on the Sources stage (domain/ingest/readAs.ts): the other
// reading of the same Word file is added as a new source and the one shown is archived, through the store's own two
// calls. Nothing is deleted; a source already read by the AI keeps every passage a quote points at.
import { asTranscript, rekey, wordReadingOf, type ReadAsRow } from '../../domain/ingest/readAs.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';
import { sourceKey } from '../../domain/workspace/sources.ts';
import type { JourneyStore, SourceRow } from '../store/types.ts';

/** Reads a Word source as a meeting transcript, at the person's press. Returns a line to show when it cannot. */
export async function readAsTranscript(store: JourneyStore, processId: string, row: SourceRow, rows: readonly SourceRow[]): Promise<string | null> {
  const key = sourceKey('docx', rows.map(r => r.key));
  const read = asTranscript(await store.getSourceSegments(row.id), key);
  if (!read) return READER_WORDS.notATranscriptNow;
  // No file is uploaded for this reading, so it counts no bytes of its own.
  await store.addSource(processId, { key, title: row.title, fileName: row.fileName, format: 'docx', kind: read.kind, segments: read.segments, inferred: false, warnings: read.warnings, byteSize: 0 });
  await store.archiveSource(row.id);
  return null;
}

/** Reads a transcript reading's file as a Word document again: its earlier Word reading, added anew. */
export async function readAsDocument(store: JourneyStore, processId: string, row: SourceRow, rows: readonly SourceRow[]): Promise<string | null> {
  const word = wordReadingOf<SourceRow & ReadAsRow>(row, rows);
  if (!word) return READER_WORDS.noWordReading;
  const key = sourceKey('docx', rows.map(r => r.key));
  const segments = rekey(await store.getSourceSegments(word.id), key);
  await store.addSource(processId, { key, title: row.title, fileName: row.fileName, format: 'docx', kind: word.kind, segments, inferred: false, warnings: [...word.warnings], byteSize: 0 });
  await store.archiveSource(row.id);
  return null;
}

/**
 * One press at a time: while a press is working, a second one (a double click, or the other button) does nothing,
 * and `onBusy` lets the screen disable both buttons. `held` is the screen's own ref, so two clicks in the same moment,
 * before the screen has redrawn, are told apart too. Returns whether this press ran.
 */
export async function pressOnce(held: { current: boolean }, onBusy: (busy: boolean) => void, work: () => Promise<void>): Promise<boolean> {
  if (held.current) return false;
  held.current = true;
  onBusy(true);
  try { await work(); } finally { held.current = false; onBusy(false); }
  return true;
}
