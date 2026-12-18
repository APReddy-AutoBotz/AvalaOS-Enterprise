// The person's choice to read a Word file as a meeting transcript, and back (12 December 2026, after the review chat
// found six ordinary Word documents that a rule on their shape took for transcripts). Nothing is read as a transcript
// without the press; each press adds the other reading of the same file as a new source and archives the one shown,
// so sources stay archived, never deleted, and every quote keeps the passage it came from.
import type { IngestSegment } from './segment.ts';
import { SegmentBuilder } from './segment.ts';
import { READER_WORDS } from './parsers/words.ts';
import { transcriptReading } from './parsers/wordTranscript.ts';
import { transcriptWarnings } from './parsers/text.ts';
import { FORMAT_LABEL } from '../workspace/sources.ts';

/** What a source row needs to say for these choices. */
export interface ReadAsRow { id: string; fileName: string; format: string; kind: string; warnings: readonly string[]; archived: boolean; createdAt: string }

/** A Word file read as a Word document whose shape looks like a meeting transcript: offer "Read it as one". */
export const offersTranscript = (row: ReadAsRow) =>
  !row.archived && row.format === 'docx' && row.kind === FORMAT_LABEL.docx && row.warnings.includes(READER_WORDS.looksLikeTranscript);

/** A Word file the person chose to read as a meeting transcript: offer the way back. */
export const chosenTranscript = (row: ReadAsRow) => !row.archived && row.format === 'docx' && row.kind === FORMAT_LABEL.vtt;

/** The same file's passages under a new source key (a passage's id names its source). */
export function rekey(segments: readonly IngestSegment[], key: string): IngestSegment[] {
  const b = new SegmentBuilder(key);
  for (const s of segments) b.add(s.kind, s.text, s.locator, s.level);
  return b.segments;
}

/** The transcript reading of a Word file's passages, with its lines; null when they lack the shape of one. */
export function asTranscript(segments: readonly IngestSegment[], key: string): { segments: IngestSegment[]; kind: string; warnings: string[] } | null {
  const read = transcriptReading(segments, key);
  if (!read) return null;
  const turns = read.filter(s => s.kind === 'cue').length;
  return { segments: read, kind: FORMAT_LABEL.vtt, warnings: [READER_WORDS.readAsTranscript(turns), ...transcriptWarnings(read)] };
}

/**
 * The Word reading a transcript reading came from: the archived Word reading of the same file, added before it, the
 * latest such. Undefined when there is none (the way back then says so).
 */
export function wordReadingOf<R extends ReadAsRow>(row: R, rows: readonly R[]): R | undefined {
  return rows
    .filter(r => r.id !== row.id && r.archived && r.format === 'docx' && r.kind === FORMAT_LABEL.docx && r.fileName === row.fileName && r.createdAt <= row.createdAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}
