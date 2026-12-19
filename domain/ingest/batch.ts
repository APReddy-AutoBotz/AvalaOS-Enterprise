// Many files dropped on Sources at once (overnight plan 2 of 13 December 2026, second chat, task 4; kept open for the
// owner, since all of it is new on screen). The rules: which source a new file repeats or replaces, and the words a
// person reads while the files are read and after each. The Sources stage (journey/process/SourcesStage.tsx) reads the
// files one at a time in the order dropped and asks these.
import type { IngestSegment } from './segment.ts';

/** A source already kept, as far as these rules need it. */
export interface KeptSource { id: string; title: string; fileName: string; format: string; segmentCount: number; archived: boolean }

/** What a newly read file is to the sources already kept. */
export type Match = { kind: 'same'; source: KeptSource } | { kind: 'newer'; source: KeptSource } | null;

const text = (segments: readonly Pick<IngestSegment, 'text'>[]) => segments.map(s => s.text.replace(/\s+/g, ' ').trim()).join('\n');
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The sources worth comparing a new file with: kept and not archived, and either of its name or of its passages' number. */
export function candidates(file: { fileName: string; segments: readonly unknown[] }, kept: readonly KeptSource[]): KeptSource[] {
  return kept.filter(s => !s.archived && (sameName(s.fileName, file.fileName) || s.segmentCount === file.segments.length));
}

/**
 * The same file again: a kept source whose passages read word for word as the new file's, whatever its name. A newer
 * copy: a kept source of the same file name whose passages differ. Otherwise nothing: a new source. Same text wins over
 * the same name, so a file dropped twice is never taken for a newer copy of itself.
 */
export function matchKept(file: { fileName: string; format: string; segments: readonly Pick<IngestSegment, 'text'>[] }, kept: readonly { source: KeptSource; segments: readonly Pick<IngestSegment, 'text'>[] }[]): Match {
  const mine = text(file.segments);
  const same = kept.find(k => !k.source.archived && k.source.format === file.format && text(k.segments) === mine);
  if (same) return { kind: 'same', source: same.source };
  const named = kept.find(k => !k.source.archived && sameName(k.source.fileName, file.fileName));
  return named ? { kind: 'newer', source: named.source } : null;
}

export const BATCH_WORDS = {
  /** While files are read: where the reading is and what waits. */
  progress: (at: number, total: number, name: string) => `Reading ${at} of ${total}: ${name}${total - at ? `. ${total - at} waiting` : ''}. You can go on working; files dropped now join the end.`,
  /** After every file is read. */
  done: (added: number, total: number) => `${added} of ${total} ${total === 1 ? 'file' : 'files'} added.`,
  same: (title: string) => `Not added again: it reads word for word as "${title}", already a source.`,
  newer: (title: string) => `Added. "${title}" has the same file name and is still read too: archive it if this copy replaces it.`,
  archiveEarlier: 'Archive the earlier copy',
  archived: (title: string) => `Added. "${title}", the earlier copy, is archived.`,
} as const;
