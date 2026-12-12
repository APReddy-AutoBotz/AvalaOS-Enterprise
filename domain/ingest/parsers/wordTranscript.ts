// A Word file that is a meeting transcript, as Microsoft Teams saves one with "Download as .docx" (round 3 of 11 to 12
// December 2026, second chat, block 1). Read as a transcript: one passage per turn, with its speaker and time.
//
// The shape assumed, from Teams' transcript as I know it (not checked against a file saved by Teams): first a few lines
// about the meeting (its title, its date and time, its length), then for each turn a line with the speaker's name and
// the time from the start of the meeting ("Asha Rao   0:03", "Ben Kumar   1:02:15"; a guest's name may end in
// "(Guest)" or "(External)"), then what they said in one or more paragraphs. The name line may be a paragraph of its own
// or the first line of the paragraph that holds the words, after a line break. Both are taken.
//
// The rule that decides it (`wordTurns`): the file is a transcript only when it says so clearly. Its shape:
//   - At least three turns.
//   - Every turn has words after its name line.
//   - From the first turn on, there is nothing but turns: no heading, no list, no table.
//   - Before the first turn, at most five paragraphs and no table.
// And the signs of a conversation timed from its start (the review chat found an agenda, a schedule of payment runs and
// cut-off times by region, each "Name 9:00" and a sentence three times, taken for transcripts on the shape alone):
//   - At least two people, and at least one of them speaks twice: a conversation comes back to a person, while an
//     agenda, a schedule or a list by region names each item once.
//   - The first turn is within the first ten minutes (`FIRST_TURN_BY`): Teams counts the time from the start of the
//     recording, where the first words come at once, while a document's lines carry times of day (06:00, 9:00, 17:00).
//   - No turn's time is below the first turn's: one recording counts on from its start. (A time below an earlier one
//     but not below the first is named, as in other transcripts.)
// Anything else stays a Word document, as before. This rule rests on Teams' export as I know it and waits for one real
// export tried on a preview.
import { SegmentBuilder, type IngestSegment } from '../segment.ts';
import { clock, SPEAKER_NAME } from './text.ts';

/** A turn's name line: a speaker's name (with a bracketed note such as "(Guest)"), spaces, then a time. */
export const TURN_LINE = new RegExp(`^(${SPEAKER_NAME})(?: \\((?:Guest|External|Organizer|Organiser|Presenter|Unverified)\\))?[ \\t]+((?:\\d{1,2}:)?\\d{1,2}:\\d{2})$`, 'u');

/** Fewer turns than this, and a file is not taken for a transcript. */
export const MIN_TURNS = 3;
/** At most this many paragraphs (the meeting's title, date, length) before the first turn. */
export const MAX_LEADING = 5;
/** The first turn starts within this many seconds of the start of the recording. */
export const FIRST_TURN_BY = 10 * 60;

const seconds = (hhmmss: string) => hhmmss.split(':').reduce((n, x) => n * 60 + Number(x), 0);

/** The signs of a conversation timed from its start, each true when it holds; a transcript needs all four. */
export function conversationSigns(turns: readonly Pick<Turn, 'speaker' | 'time'>[]): { people: boolean; speaksTwice: boolean; startsAtOnce: boolean; neverBeforeFirst: boolean } {
  const counts = new Map<string, number>();
  for (const t of turns) counts.set(t.speaker, (counts.get(t.speaker) ?? 0) + 1);
  const first = turns.length ? seconds(turns[0].time) : Infinity;
  return {
    people: counts.size >= 2,
    speaksTwice: [...counts.values()].some(n => n >= 2),
    startsAtOnce: first <= FIRST_TURN_BY,
    neverBeforeFirst: turns.every(t => seconds(t.time) >= first),
  };
}

export interface Turn { speaker: string; time: string; words: string; lineStart: number }

/** The turns of a Word file's passages, or null when they are not, by the rule above, clearly a transcript. */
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
  if (!Object.values(conversationSigns(turns)).every(Boolean)) return null;
  return { leading, turns };
}

/** The passages of a Word transcript: the lines before the first turn as they were, then one passage per turn. */
export function transcriptSegments(sourceId: string, leading: readonly IngestSegment[], turns: readonly Turn[]): IngestSegment[] {
  const b = new SegmentBuilder(sourceId);
  for (const s of leading) b.add(s.kind, s.text, s.locator, s.level);
  for (const t of turns) b.add('cue', t.words, { timestamp: t.time, speaker: t.speaker, lineStart: t.lineStart });
  return b.segments;
}
