// The stand-in for AI tasks in browser tests (package 16 of docs/next-plan.md): replies a test gives,
// one list per task name, used in order (the last one repeats). Only in a test build: the in-browser
// store gets it from journey/store/standIns.ts, which the released build leaves out (a check after
// `npm run build` fails if it is there). Package B adds replies for its own tasks here, not a second one.
import type { Segment } from './gateway.ts';

/** Replies by task name, as the server's `data` would be. */
export type StandInReplies = Record<string, unknown[]>;

/** Segments from this source are what a person said or wrote; any other source is a source's passages. */
export const PERSON_SOURCE = 'answers';
/** Ask Avala's tasks (domain/assistant): they send the record's facts and the sources' passages. */
const ASK_TASKS = new Set(['askProcess', 'askWorkspace', 'askBoard']);
/** The source id a call's notes carry while the call runs (domain/meeting/panel.ts, CALL_SOURCE). */
const CALL_NOTES = 'call-notes';

/**
 * Why the stand-in does not answer this call, or null when it does. It answers only the tasks the test
 * gave replies for, and never a call carrying source passages: the automatic look in the sources asks the
 * same task with them, and must not be answered by what the test meant for a person's notes.
 */
export function standInRefusal(replies: StandInReplies, task: string, segments: Segment[]): string | null {
  if (!Object.hasOwn(replies, task) || !replies[task]!.length) return `The stand-in has no reply for ${task}.`;
  // Ask Avala answers from the record and its passages by design, and its passages carry their source since #383
  // (askSegments): a test's reply for an Ask task is meant for exactly that.
  if (ASK_TASKS.has(task)) return null;
  // Discovery's noticing (package B, 5b) reads a person's own words kept as sources (`own-N`, `ans-N`), and the
  // automatic look never asks that task; for it alone those keys count as what a person said.
  // A call's notes (package C) are what the analyst typed during the call: what a person said, for both tasks.
  const person = (k: string) => k === PERSON_SOURCE || k === CALL_NOTES || (task === 'discoveryQuestions' && /^(own|ans)-\d+$/.test(k));
  const sources = [...new Set(segments.map(s => s.sourceId).filter((s): s is string => typeof s === 'string' && s.length > 0 && !person(s)))];
  if (sources.length) return `The stand-in answers only what a person said, not passages of ${sources.join(', ')}.`;
  return null;
}

/** The reply list that stands in for turning speech into text: the words a recording is heard as, in order. */
export const TRANSCRIBE = 'transcribe';

/**
 * The words a recording is heard as, or why the stand-in does not answer (a string starting "The stand-in").
 * Only when the test gave words under `transcribe`; the recording itself is never read.
 */
export function standInTranscript(replies: StandInReplies, used: Record<string, number>): { text: string } | { refused: string } | { error: StandInFailure } {
  if (!Object.hasOwn(replies, TRANSCRIBE) || !replies[TRANSCRIBE]!.length) return { refused: 'The stand-in has no words for a recording.' };
  const reply = standInReply(replies, used, TRANSCRIBE);
  const error = standInFailure(reply);
  if (error) return { error };
  return typeof reply === 'string' ? { text: reply } : { refused: 'The stand-in has no words for a recording.' };
}

/** The server refusing with its own code, as a test gives it: `{ standInError: { status, code, message } }`. */
export interface StandInFailure { status: number; code: string; message: string }
export function standInFailure(reply: unknown): StandInFailure | null {
  const f = (reply as { standInError?: StandInFailure } | null)?.standInError;
  return f && typeof f.status === 'number' && typeof f.code === 'string' && typeof f.message === 'string' ? f : null;
}

/** The reply list that stands in for a reading of the sources (journey-extract): the model it gives, in order. */
export const EXTRACTION = 'extraction';

/** What the reading stand-in was given: each source's key and its passages, as a person or a file wrote them. */
export interface ReadSources { key: string; passages: { text: string; place: string | null }[] }

/**
 * A reading in a browser test (package B, pull request 4b): the model a test gave under `extraction`, or why not.
 * It reads every source it is given (a reading reads sources; the rule against source passages is for the AI tasks,
 * so the automatic look is never answered by replies meant for a person's words), and the log keeps what it was given.
 */
export function standInReading(replies: StandInReplies, used: Record<string, number>): { model: unknown } | { refused: string } {
  if (!Object.hasOwn(replies, EXTRACTION) || !replies[EXTRACTION]!.length) return { refused: 'The stand-in has no reading.' };
  return { model: standInReply(replies, used, EXTRACTION) };
}

/** The next reply for a task, a copy; `used` counts the replies given so far per task. */
export function standInReply(replies: StandInReplies, used: Record<string, number>, task: string): unknown {
  const list = replies[task]!;
  const n = used[task] ?? 0;
  used[task] = n + 1;
  return structuredClone(list[Math.min(n, list.length - 1)]);
}
