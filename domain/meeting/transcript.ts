// "Ask only", and the meeting's transcript afterwards (plan `claude/plan-12-to-13-dec.md`, third chat, block 1; the
// owner's question of 11 December 2026: an analyst cannot type and run a meeting). During an "Ask only" call nothing
// is typed and nothing is read. After the call, in the review or once the call is saved, the analyst adds the
// meeting's transcript: a transcript file, or a Word file read as one. It is kept with the call on this device until
// Save, which keeps it as a source of the process. The questions asked in the call, then the other open ones, are read
// against it with the existing task (`answerFromNotes`), 30 a request, two requests a press at most; what it answers
// joins the call's review, ticked as an answer from the notes is ticked. No new AI task, no instructions changed.
// With the workspace keeping notes away from the AI it is not read for answers, and the review says so.
// Pure rules here: no I/O, no React.
import type { ParseResult } from '../ingest/segment.ts';
import { asTranscript } from '../ingest/readAs.ts';
import { FORMAT_LABEL, sourceKey, titleFromFileName } from '../workspace/sources.ts';
import type { ProcessModel, SourceLocator } from '../processModel/types.ts';
import type { Triage } from '../questions/triage.ts';
import { notesSegments } from '../questions/notes.ts';
import type { BriefItem } from './briefing.ts';
import { quotableIds, transcriptLineId, type CallNote, type CallState, type CallTranscript } from './kept.ts';
import { afterCallUse, NO_CALL_USE } from './limits.ts';
import { endQuestions, mergeFound, READING_LIMITS, type CallResult, type EndPrep } from './panel.ts';
import { CALL_WORDS as W } from './words.ts';

/** What the file chooser offers. */
export const TRANSCRIPT_ACCEPT = '.vtt,.srt,.txt,.docx';

/**
 * A file larger than `bytes` is refused before it is read; a transcript longer than `chars` is not read (it is sent
 * whole with each request, and with 30 questions it stays inside one request's limits, `LIMITS` in
 * domain/ai/gateway.ts); at most `questions` are read a press, in requests of `READING_LIMITS.endBatch`.
 */
export const TRANSCRIPT_LIMITS = { bytes: 5 * 1024 * 1024, chars: 300_000, questions: READING_LIMITS.endBatch * READING_LIMITS.endBatches } as const;

/** The passages of one request's transcript are joined up to about this many characters. */
const GROUP_CHARS = 3_500;

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const ext = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();

/** Whether the file chooser's pick may be read at all: its kind and size, before reading it. Null when it may. */
export function transcriptFileRefusal(file: { name: string; size: number }): string | null {
  if (!['vtt', 'srt', 'txt', 'docx'].includes(ext(file.name))) return W.transcriptWrongKind;
  if (file.size > TRANSCRIPT_LIMITS.bytes) return W.transcriptTooLarge;
  return null;
}

/**
 * The transcript from a file as the readers read it (domain/ingest; `parseFile`): a .vtt, .srt or .txt read as a
 * transcript, or a Word file whose lines read as one (`asTranscript`, as "Read it as one" on Sources does). A text file
 * with no times or speakers, a Word document that is not a transcript, or a file the reader could not read is refused
 * with its words; nothing is kept for it.
 */
export function transcriptFromFile(file: { name: string; size: number }, read: ParseResult, at: string): CallTranscript | { refused: string } {
  const before = transcriptFileRefusal(file);
  if (before) return { refused: before };
  if (read.status !== 'ok') return { refused: read.message };
  let format: CallTranscript['format'];
  let kind: string, segments = read.segments, warnings = read.warnings;
  if (read.format === 'vtt' || read.format === 'srt' || read.format === 'transcript_txt') { format = read.format; kind = FORMAT_LABEL[read.format]; }
  else if (read.format === 'docx') {
    const as = asTranscript(read.segments, 'transcript');
    if (!as) return { refused: W.transcriptNotOne };
    format = 'docx'; kind = as.kind; segments = as.segments; warnings = as.warnings;
  } else return { refused: read.format === 'txt' ? W.transcriptNotOne : W.transcriptWrongKind };
  const chars = segments.reduce((n, x) => n + x.text.length, 0);
  if (!segments.some(x => x.text.trim())) return { refused: W.transcriptNotOne };
  if (chars > TRANSCRIPT_LIMITS.chars) return { refused: W.transcriptTooLong(chars) };
  return { title: titleFromFileName(file.name), fileName: file.name, format, kind, warnings, byteSize: file.size, segments, addedAt: at, readKeys: [], readings: 0, use: { ...NO_CALL_USE } };
}

/** One line of the transcript, as an answer found may quote it: its own time as the file gives it, and its place. */
export interface TranscriptLine extends CallNote { label: string; locator: SourceLocator }

/** The transcript's lines with words, in order, named `t:1`, `t:2` … */
export function transcriptLines(t: CallTranscript | undefined): TranscriptLine[] {
  if (!t) return [];
  return t.segments.filter(x => x.text.trim()).map((x, i) => ({
    id: transcriptLineId(i), at: t.addedAt, text: flat(x.text), label: typeof x.locator.timestamp === 'string' ? x.locator.timestamp : '',
    locator: x.locator, ...(typeof x.locator.speaker === 'string' && x.locator.speaker.trim() ? { speaker: x.locator.speaker.trim() } : {}),
  }));
}

/**
 * The text one request sends: the lines joined into passages of about 3,500 characters, each line's words only (who
 * said it stays in its place, as the notes' does). Lines are joined with a space, so a line that starts with a number
 * never becomes a passage of its own, and a long meeting stays well inside one request's number of passages.
 */
export function transcriptText(lines: readonly CallNote[]): string {
  const groups: string[] = [];
  let cur = '';
  for (const l of lines) {
    const t = flat(l.text);
    if (cur && cur.length + 1 + t.length > GROUP_CHARS) { groups.push(cur); cur = ''; }
    cur = cur ? `${cur} ${t}` : t;
  }
  if (cur) groups.push(cur);
  return groups.join('\n\n');
}

/**
 * The questions to read against the transcript, and their requests: the questions asked in the call, then the other
 * open ones (`endQuestions`, the end reading's order), none the notes already state and none read against it before;
 * at most 60 a press, in requests of 30, each with the whole transcript. Null when there is no transcript or nothing
 * left to read.
 */
export function prepareTranscript(s: CallState, ctx: { model: ProcessModel; list: BriefItem[]; triage: Triage }): EndPrep | null {
  if (!s.transcript) return null;
  const all = endQuestions(s, ctx, new Set(s.transcript.readKeys));
  if (!all.length) return null;
  const picked = all.slice(0, TRANSCRIPT_LIMITS.questions);
  const text = transcriptText(transcriptLines(s.transcript));
  const batches = [];
  for (let i = 0; i < picked.length; i += READING_LIMITS.endBatch) {
    const items = picked.slice(i, i + READING_LIMITS.endBatch);
    batches.push({ items, ...notesSegments(ctx.model, items, text) });
  }
  return { batches, total: all.length, read: picked.length };
}

/**
 * The call after the transcript's requests came back: the answers found join the call's, each quoting its line of the
 * transcript; the questions of a request that came back are marked read against it, those of a failed one are not, so
 * the next press reads them. What it cost is the transcript's own, apart from the call's readings.
 */
export function applyTranscript(s: CallState, prep: EndPrep, results: readonly CallResult[], ctx: { model: ProcessModel; at: string }): CallState {
  if (!s.transcript) return s;
  const lines = transcriptLines(s.transcript);
  let next = s;
  let t = s.transcript;
  prep.batches.forEach((b, i) => {
    const r = results[i];
    if (!r) return;
    t = { ...t, use: afterCallUse(t.use, r === 'failed' ? null : r.usage) };
    if (r === 'failed') return;
    next = { ...next, found: mergeFound(next, b.items, b.ids, r.data, lines, ctx.model, ctx.at) };
    t = { ...t, readKeys: [...new Set([...t.readKeys, ...b.items.map(x => x.key)])] };
  });
  return { ...next, transcript: { ...t, readings: t.readings + 1 }, changedAt: ctx.at };
}

/** How many of the questions read against the transcript it answered. */
export const transcriptAnswered = (s: CallState): number => {
  const lines = new Set(transcriptLines(s.transcript).map(l => l.id));
  return s.found.filter(f => lines.has(f.noteId)).length;
};

/**
 * About how many tokens reading `questions` more would take: one request for each 30, each sending the whole
 * transcript (about four characters a token) and the questions; rounded to the thousand.
 */
export function transcriptEstimate(t: CallTranscript, questions: number): number | null {
  if (questions <= 0) return null;
  const requests = Math.ceil(Math.min(questions, TRANSCRIPT_LIMITS.questions) / READING_LIMITS.endBatch);
  const chars = t.segments.reduce((n, x) => n + x.text.length, 0);
  return Math.max(1000, Math.round((requests * (chars / 4 + 3_000)) / 1000) * 1000);
}

/** "Remove the transcript": it goes, with every answer found in it; the call is otherwise as it was. */
export function dropTranscript(s: CallState, at: string): CallState {
  if (!s.transcript) return s;
  const { transcript: _gone, ...rest } = s;
  const keep = quotableIds({ notes: s.notes });
  return { ...rest, found: s.found.filter(f => keep.has(f.noteId)), changedAt: at };
}

/**
 * A transcript added once the call is saved: the call as saved, with its notes and everything Save recorded taken out,
 * so the review lists only what the transcript answers and Save writes only the transcript and those answers. The
 * questions asked and skipped stay, for the order they are read in.
 */
export function afterSaveCall(saved: CallState, at: string): CallState {
  const { shown: _s, meetingOver: _m, transcript: _t, pinned: _p, ...rest } = saved;
  return {
    ...rest, notes: [], removed: [], read: [], readThrough: {}, found: [], raised: [], wanted: [], leftWith: [], dismissed: [], own: [],
    afterSave: { savedAt: at }, endedAt: saved.endedAt ?? at, changedAt: at,
  };
}

/** The key the transcript is kept under at Save: the next free one for its format (`call-N`, or `doc-N` for Word). */
export const transcriptKey = (t: CallTranscript, taken: readonly string[]): string => sourceKey(t.format, taken);

/**
 * The review's opening line for an "Ask only" call, or a transcript added after Save. Until a transcript is added, it
 * asks for one, whatever else the review lists (no answer can come without it); then the usual line, or that the
 * transcript answered nothing among the questions read, or was not read. Null: a call with notes keeps its own line.
 */
export function askOnlyOpening(s: Pick<CallState, 'askOnly' | 'afterSave' | 'transcript'>, nothing: boolean): string | null {
  if (!s.askOnly && !s.afterSave) return null;
  if (!s.transcript) return s.afterSave ? W.afterSaveHelp : W.reviewAskOnly;
  if (!nothing) return W.reviewLine;
  return s.transcript.readings ? W.transcriptNothing : W.transcriptNotReadNothing;
}
