// A recorded sample call for the demo (third chat, 20 December 2026; `claude/demo-recorded-call-plan-20-dec.md`,
// from the homepage review's "requirements assistant"). The demo calls no AI, so its call page could show the briefing
// and keep notes, but never what makes the call an assistant: the next question with the words behind it, answers
// found in the notes with their quotes, a question raised from what was said, and the review's answers to tick.
//
// A recording is made-up notes, each with what a reading would return for it: the answers by their question (its key,
// or its words for a question raised during the call), the questions raised and the wishes, each quoting its note.
// It is played by the product's own rules (prepareReading, applyReading, nextQuestion, buildReview), so the screens
// show exactly what they show in a real call; nothing calls the AI and nothing is kept. A recording that does not fit
// the process it is played on (a key the list lacks, a quote not in its note, a question asked that is not the one
// suggested) is refused whole, so it never shows a call the product would not make.
import type { ProcessModel } from '../processModel/types.ts';
import type { Triage } from '../questions/triage.ts';
import type { BriefItem } from './briefing.ts';
import { addNote, newCall, type Attendee, type CallLength, type CallState } from './kept.ts';
import { applyEnd, applyReading, markAsked, nextQuestion, prepareEnd, prepareReading, type CallResult } from './panel.ts';

/** The words a person reads about a recording (proposals for the owner, 20 December 2026). */
export const RECORDING_WORDS = {
  /** On every screen of the recording. */
  banner: 'A recorded sample call. Made-up: the notes, and what Avala OS found in them, were written in advance for this sample. Nothing here is read by the AI, and nothing is saved.',
  /** The card above the demo's briefing, and its button. */
  cardHeading: 'See the assistant at work on this sample',
  cardLine: 'A recorded call with the AP Manager: the next question with the words behind it, the answers found in her notes, and the review where you tick what to keep. Played from a recording, so nothing is read by the AI and nothing is saved.',
  play: 'Play the recorded sample call',
  /** Beside "Prepare a call" in Closing the gaps, in the demo. */
  playShort: 'Play a recorded call',
  /** The panel's own controls while it plays. */
  next: 'Next note',
  toReview: 'End the call and review',
  step: (n: number, of: number) => `Note ${n} of ${of}`,
  /** Under the notes, in place of the notes box. */
  notesLine: 'In a real call you type or speak short notes here. In this recording they appear one at a time: press "Next note".',
  /** The review's footer, in place of Save. */
  reviewLine: 'Tick what you would keep. In this recording nothing is saved.',
  nothingSaved: 'This is a recording: nothing is saved. In a workspace, Save keeps the notes as a source and records what you ticked.',
  again: 'Play it again',
  back: 'Back to the sample',
  /** A recording that does not fit the process (the sample changed): not offered. */
  notOffered: 'The recorded call does not fit this process as it stands, so it is not offered.',
} as const;

/** One answer a reading found: its question (key or words), the value in the task's own form, and the quote. */
export interface RecordedAnswer { question: string; value: string; certainty: 'stated' | 'inferred'; excerpt: string; interface?: string }
/** One question raised from the note, in the noticing task's own form. */
export interface RecordedRaise { excerpt: string; pattern: string; about: string; question: string; whyItMatters: string }

export interface RecordedStep {
  /** The question marked Asked before the note: its card key, or its words for a question raised during the call. */
  asked?: string;
  note: { speaker?: string; text: string; afterSeconds: number };
  answers: RecordedAnswer[];
  raised?: RecordedRaise[];
  wanted?: { excerpt: string }[];
}

export interface Recording {
  kind: 'avala-recorded-call';
  version: 1;
  /** The process it was written for, by its id and name: it is offered only there. */
  process: string;
  processId: string;
  /** When the recorded call started. Fixed, so the times on screen are the recording's. */
  startedAt: string;
  attendees: Attendee[];
  minutes: CallLength;
  steps: RecordedStep[];
  /**
   * What the reading at End found: all the notes against every open question, as a real call's End reads them. A
   * question asked during the call is not read again until then, so its answer is found here.
   */
  end?: { answers: RecordedAnswer[] };
}

/** One screen of the panel: the call after a step, the time the panel shows, and when its reading ended. */
export interface Frame { s: CallState; now: string; readAt: string }

/** The context a recording is played in: the process's record and its call list, as the call page builds them. */
export interface PlayContext { model: ProcessModel; list: BriefItem[]; triage: Triage; timeZone?: string }

/** How long after a note the panel is shown: the reading came back, and a question raised has waited its turn. */
const SHOWN_AFTER_MS = 140_000;
const READ_AFTER_MS = 20_000;
const CATCH_UP_AFTER_MS = 80_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** A recording read from its file: null when it is not one (wrong kind or version, a step without a note). */
export function readRecording(raw: unknown): Recording | null {
  const r = raw as Partial<Recording> | null;
  if (!r || r.kind !== 'avala-recorded-call' || r.version !== 1 || typeof r.process !== 'string' || typeof r.processId !== 'string' || typeof r.startedAt !== 'string' || !Number.isFinite(Date.parse(r.startedAt))) return null;
  if (!Array.isArray(r.attendees) || !Array.isArray(r.steps) || !r.steps.length || ![30, 45, 60].includes(r.minutes as number)) return null;
  const ok = r.steps.every(s => s && typeof s.note?.text === 'string' && s.note.text.trim() && Number.isFinite(s.note.afterSeconds) && Array.isArray(s.answers));
  return ok ? (r as Recording) : null;
}

/** Where the demo keeps its recorded sample call, beside its sample (journey/demo/DemoApp.tsx). */
export const SAMPLE_CALL_URL = '/demo-data/sample-call.json';
/** The address's mark that opens the call page on the recording. */
export const RECORDING_MARK = { name: 'recording', value: 'sample' } as const;

/** Whether the recording was written for this process: its id and its name, both. */
export const recordingFits = (rec: Recording, process: { id: string; name: string }): boolean => rec.processId === process.id && rec.process.trim() === process.name.trim();

/** The call the recording starts from: its attendees and length, at its own start time, nothing asked yet. */
export function recordedStart(rec: Recording, processId: string): CallState {
  return newCall({ processId, at: rec.startedAt, attendees: rec.attendees, minutes: rec.minutes });
}

/**
 * Plays the whole recording with the product's rules: one frame for each note. Refused, with the step and why, when the
 * recording does not fit: the question asked is not the one the panel suggests, a note is refused, an answer names a
 * question the reading did not send or quotes words its note does not hold, or a raised question or wish is dropped.
 */
export function playRecording(rec: Recording, processId: string, ctx: PlayContext): { frames: Frame[] } | { refused: string } {
  if (processId !== rec.processId) return { refused: 'the recording was written for another process' };
  let s = recordedStart(rec, processId);
  const start = Date.parse(rec.startedAt);
  const frames: Frame[] = [];
  let shownAt = rec.startedAt;
  for (const [i, step] of rec.steps.entries()) {
    const n = i + 1;
    const noteAt = start + step.note.afterSeconds * 1000;
    if (i > 0 && noteAt <= start + rec.steps[i - 1]!.note.afterSeconds * 1000) return { refused: `Note ${n} comes before note ${i}.` };
    if (step.asked) {
      const sug = nextQuestion(s, ctx.list, ctx.triage, shownAt);
      if (!sug || (sug.card.key !== step.asked && sug.card.question !== step.asked)) return { refused: `Before note ${n}, the panel suggests "${sug?.card.question ?? 'nothing'}", not "${step.asked}".` };
      s = markAsked(s, sug, iso(noteAt - 5_000));
    }
    const added = addNote(s, { id: `rec-${n}`, at: iso(noteAt), text: step.note.text, ...(step.note.speaker ? { speaker: step.note.speaker } : {}) });
    if (typeof added === 'string') return { refused: `Note ${n} is refused (${added}).` };
    s = added;
    const readAt = iso(noteAt + READ_AFTER_MS);
    const prep = prepareReading(s, { model: ctx.model, list: ctx.list, triage: ctx.triage, asked: [], timeZone: ctx.timeZone, now: readAt });
    // The answers, by the short ids this reading gave its questions.
    const idOf = new Map<string, string>();
    for (const [id, key] of prep.answers?.ids ?? []) {
      idOf.set(key, id);
      const q = prep.answers!.items.find(x => x.key === key)?.question;
      if (q) idOf.set(q, id);
    }
    const findings = [];
    for (const a of step.answers) {
      const id = idOf.get(a.question);
      if (!id) return { refused: `Note ${n}: the reading does not send the question "${a.question}".` };
      if (!step.note.text.includes(a.excerpt)) return { refused: `Note ${n}: the answer's quote is not in the note: "${a.excerpt}".` };
      findings.push({ questionId: id, value: a.value, interface: a.interface ?? '', certainty: a.certainty, segmentId: 'n:1', excerpt: a.excerpt });
    }
    const segment = [...(prep.notice?.ids ?? [])].find(([, said]) => said.ref === `rec-${n}`)?.[0];
    for (const q of step.raised ?? []) if (!step.note.text.includes(q.excerpt)) return { refused: `Note ${n}: a raised question's quote is not in the note.` };
    for (const w of step.wanted ?? []) if (!step.note.text.includes(w.excerpt)) return { refused: `Note ${n}: a wish's quote is not in the note.` };
    const answers: CallResult | null = prep.answers ? { data: { answers: findings }, usage: null } : null;
    const notice: CallResult | null = prep.notice ? {
      data: { questions: (step.raised ?? []).map(q => ({ ...q, segmentId: segment ?? '' })), wanted: (step.wanted ?? []).map(w => ({ ...w, segmentId: segment ?? '' })) },
      usage: null,
    } : null;
    const before = s;
    s = applyReading(s, prep, { answers, notice }, { model: ctx.model, at: readAt, asked: [], list: ctx.list });
    // Usage is the recording's, not a real call's: none is counted.
    s = { ...s, use: before.use };
    const found = step.answers.filter(a => s.found.some(f => f.noteId === `rec-${n}` && f.quote === a.excerpt));
    if (found.length !== step.answers.length) return { refused: `Note ${n}: ${step.answers.length - found.length} of its answers do not fit their questions.` };
    const raisedNow = s.raised.filter(r => r.noteId === `rec-${n}`).length;
    if (raisedNow !== (step.raised ?? []).length) return { refused: `Note ${n}: ${(step.raised ?? []).length - raisedNow} of its raised questions are dropped by the product's rules.` };
    const wantedNow = s.wanted.filter(w => w.noteId === `rec-${n}`).length;
    if (wantedNow !== (step.wanted ?? []).length) return { refused: `Note ${n}: a wish is dropped by the product's rules.` };
    // A question raised from this note is read against the earlier notes by the next minute's reading, as in a real
    // call, before it can be suggested: that reading found nothing more.
    const catchAt = iso(noteAt + CATCH_UP_AFTER_MS);
    const again = prepareReading(s, { model: ctx.model, list: ctx.list, triage: ctx.triage, asked: [], timeZone: ctx.timeZone, now: catchAt });
    if (again.answers?.catchUp) {
      const was = s;
      s = applyReading(s, again, { answers: { data: { answers: [] }, usage: null }, notice: null }, { model: ctx.model, at: catchAt, asked: [], list: ctx.list });
      s = { ...s, use: was.use };
    }
    shownAt = iso(noteAt + SHOWN_AFTER_MS);
    frames.push({ s, now: shownAt, readAt: again.answers?.catchUp ? catchAt : readAt });
  }
  return { frames };
}

/**
 * The call as ended, for the review: the reading at End applied to the last frame's call, as `runEnd` applies a real
 * one (every note has been read by then, so there is no noticing call). Refused when an answer names a question the
 * end reading does not send, or quotes words no note holds.
 */
export function endRecording(rec: Recording, f: Frame, ctx: PlayContext): { s: CallState } | { refused: string } {
  const at = iso(Date.parse(f.now) + 30_000);
  const prep = prepareEnd(f.s, { model: ctx.model, list: ctx.list, triage: ctx.triage });
  const wanted = rec.end?.answers ?? [];
  const placed = new Set<RecordedAnswer>();
  const results: CallResult[] = prep.batches.map(batch => {
    const findings = [];
    for (const [id, key] of batch.ids) {
      const q = batch.items.find(x => x.key === key)?.question;
      for (const a of wanted) if (a.question === key || a.question === q) {
        placed.add(a);
        findings.push({ questionId: id, value: a.value, interface: a.interface ?? '', certainty: a.certainty, segmentId: 'n:1', excerpt: a.excerpt });
      }
    }
    return { data: { answers: findings }, usage: null };
  });
  const missing = wanted.find(a => !placed.has(a));
  if (missing) return { refused: `At End: the reading does not send the question "${missing.question}".` };
  const notQuoted = wanted.find(a => !f.s.notes.some(n => n.text.includes(a.excerpt)));
  if (notQuoted) return { refused: `At End: an answer's quote is in no note: "${notQuoted.excerpt}".` };
  const s = { ...applyEnd(f.s, prep, results, { model: ctx.model, at }), use: f.s.use };
  const found = wanted.filter(a => s.found.some(x => x.quote === a.excerpt));
  if (found.length !== wanted.length) return { refused: `At End: ${wanted.length - found.length} of the answers do not fit their questions.` };
  return { s };
}
