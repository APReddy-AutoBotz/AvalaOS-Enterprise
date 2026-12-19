// A Word file that is a meeting transcript, as Microsoft Teams saves one with "Download as .docx" (round 3 of 11 to 12
// December 2026, second chat, block 1; the person's choice since 12 December 2026). Read as a transcript, when the
// person asks: one passage per turn, with its speaker and time.
//
// The shape assumed, from Teams' transcript as I know it (not checked against a file saved by Teams): first a few lines
// about the meeting (its title, its date and time, its length), then for each turn a line with the speaker's name and
// the time from the start of the meeting ("Asha Rao   0:03", "Ben Kumar   1:02:15"; a guest's name may end in
// "(Guest)" or "(External)"), then what they said in one or more paragraphs. The name line may be a paragraph of its own
// or the first line of the paragraph that holds the words, after a line break. Both are taken.
//
// The rule (`wordTurns`) says only that a file looks like one, by its shape:
//   - At least three turns.
//   - Every turn has words after its name line.
//   - From the first turn on, there is nothing but turns: no heading, no list, no table.
//   - Before the first turn, at most five paragraphs and no table.
// No rule on the shape alone can tell a transcript from a rota, an agenda or a schedule with a name and a time above
// each part (the review chat found six such files, 12 December 2026), so the person decides. A file of this shape is
// read as a Word document, as before, with a line and a button under the source (`READER_WORDS.looksLikeTranscript`);
// only that press reads it as a transcript (`transcriptReading`), and a second button reads it as a Word document again
// (domain/ingest/readAs.ts, journey/process/readAs.ts). This waits for one real Teams export tried on a preview.
import { SegmentBuilder, type IngestSegment } from '../segment.ts';
import { clock, SPEAKER_NAME } from './text.ts';

/** A turn's name line: a speaker's name (with a bracketed note such as "(Guest)"), spaces, then a time. */
export const TURN_LINE = new RegExp(`^(${SPEAKER_NAME})(?: \\((?:Guest|External|Organizer|Organiser|Presenter|Unverified)\\))?[ \\t]+((?:\\d{1,2}:)?\\d{1,2}:\\d{2})$`, 'u');

/** Fewer turns than this, and a file is not taken for a transcript. */
export const MIN_TURNS = 3;
/** At most this many paragraphs (the meeting's title, date, length) before the first turn. */
export const MAX_LEADING = 5;

export interface Turn { speaker: string; time: string; words: string; lineStart: number }

/** The turns of a Word file's passages, or null when the file does not have the shape of a transcript (above). */
export function wordTurns(segments: readonly IngestSegment[]): { leading: IngestSegment[]; turns: Turn[] } | null {
  const turns: Turn[] = [];
  const leading: IngestSegment[] = [];
  let current: { speaker: string; time: string; words: string[]; lineStart: number } | null = null;
  const close = () => {
    if (!current) return true;
    if (!current.words.length) return false;
    turns.push({ speaker: current.speaker, time: clock(current.time), words: current.words.join('\n'), lineStart: current.lineStart });
    return true;
  };
  for (const s of segments) {
    const [first, ...rest] = s.text.split('\n');
    const name = s.kind === 'paragraph' ? TURN_LINE.exec(first.trim()) : null;
    if (name) {
      if (!close()) return null;
      current = { speaker: name[1], time: name[2], words: rest.join('\n').trim() ? [rest.join('\n').trim()] : [], lineStart: s.locator.lineStart ?? 0 };
      continue;
    }
    if (!current) {
      if (s.kind === 'table_row' || leading.length >= MAX_LEADING) return null;
      leading.push(s);
      continue;
    }
    if (s.kind !== 'paragraph') return null;
    current.words.push(s.text);
  }
  if (!close() || turns.length < MIN_TURNS) return null;
  return { leading, turns };
}

/** The passages of a Word transcript: the lines before the first turn as they were, then one passage per turn. */
export function transcriptSegments(sourceId: string, leading: readonly IngestSegment[], turns: readonly Turn[]): IngestSegment[] {
  const b = new SegmentBuilder(sourceId);
  for (const s of leading) b.add(s.kind, s.text, s.locator, s.level);
  for (const t of turns) b.add('cue', t.words, { timestamp: t.time, speaker: t.speaker, lineStart: t.lineStart });
  return b.segments;
}

/** A Word file's passages read as a transcript, for the person who asked (`readAs.ts`); null when they lack the shape. */
export function transcriptReading(segments: readonly IngestSegment[], sourceId: string): IngestSegment[] | null {
  const t = wordTurns(segments);
  return t ? transcriptSegments(sourceId, t.leading, t.turns) : null;
}
