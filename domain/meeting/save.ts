// Save at the end of a call (package C, C3b), as one rule the page calls with the store's two writes passed in: the
// notes kept as a source first, then the one edit of the record. A retry after a failed edit reuses the source already
// kept and adds no second one; what failed is said plainly, with the notes' source when it was kept (review chat,
// 28 November 2026: when the edit threw after the source was kept in the same press, the page said nothing was saved).
// Who saved is a name, never an email address.
import type { ProcessModel } from '../processModel/types.ts';
import type { Op } from '../questions/answer.ts';
import type { CallState, CallTranscript } from './kept.ts';
import { transcriptKey } from './transcript.ts';
import { rekey } from '../ingest/readAs.ts';
import { callEdit, callNotesSource, callOwnTitle, type CallCounts, type NotesSource, type Review, type ReviewContext, type SaveChoice } from './review.ts';
import { CALL_WORDS, callFacts, callSourceFacts } from './words.ts';
import { troubleWords } from '../site/trouble.ts';

/** A name for the notes' title: the person's name, else none (the title then names no one); never an email address. */
export const savedBy = (name: string | null | undefined): string | undefined => {
  const n = (name ?? '').trim();
  return n && !n.includes('@') ? n : undefined;
};

/** The meeting's transcript as Save keeps it: its passages under the key free at Save. */
export interface TranscriptSource { key: string; title: string; fileName: string; format: CallTranscript['format']; kind: string; segments: CallTranscript['segments']; warnings: string[]; byteSize: number }

export interface SaveWrites {
  /** Keeps the notes as a source; throws when it cannot. */
  addSource(source: NotesSource): Promise<void>;
  /** Keeps the meeting's transcript as a source; throws when it cannot. Needed only when the call has one. */
  addTranscript?(source: TranscriptSource): Promise<void>;
  /** Applies the edit to the record; the record as saved, or null when it was not saved (`error` says why when known). */
  apply(op: Op, summary: string): Promise<{ model: ProcessModel } | { error: string | null }>;
}

export type SaveResult =
  | { ok: true; key: string | null; transcriptKey: string | null; before: ProcessModel; after: ProcessModel; counts: CallCounts }
  | { ok: false; key: string | null; transcriptKey: string | null; error: string };

// The server not reached, the session ended, someone else changed it first, no access: the one rule's plain words
// (domain/site/trouble.ts), the same on every screen.
const messageOf = (e: unknown) => (e instanceof Error ? troubleWords(e) : String(e));

export async function saveCall(a: {
  s: CallState; review: Review; choice: SaveChoice; ctx: ReviewContext;
  takenKeys: readonly string[];
  /** The notes' source kept by an earlier press, when its edit failed: reused, never added again. */
  keptKey: string | null;
  /** The transcript's source kept by an earlier press, the same way. */
  keptTranscript?: string | null;
  by: { id: string | null; name: string | null | undefined };
  endedAt: string; at: string; date: string;
}, w: SaveWrites): Promise<SaveResult> {
  const name = savedBy(a.by.name);
  // A transcript added after the call was saved: its notes are kept already, so no second copy.
  const source = a.s.afterSave ? null : callNotesSource(a.s, { takenKeys: a.takenKeys, ...(name ? { by: name } : {}), endedAt: a.endedAt, timeZone: a.ctx.timeZone });
  const t = a.s.transcript;
  // "Ask only" and a transcript added after Save need no notes; any other call does.
  if (!source && !t && !a.s.askOnly && !a.s.afterSave) return { ok: false, key: a.keptKey, transcriptKey: a.keptTranscript ?? null, error: 'There are no notes to keep.' };
  let key = source ? a.keptKey : null;
  let tKey = t ? a.keptTranscript ?? null : null;
  // The transcript's key is chosen among the keys taken, the notes' own included (they are of different kinds: ans-N, call-N, doc-N).
  const tChosen = t ? tKey ?? transcriptKey(t, [...a.takenKeys, ...(source ? [source.key] : [])]) : null;
  try {
    const edit = callEdit(a.s, a.review, a.choice, {
      ...a.ctx, source: source ? { ...source, key: key ?? source.key } : null, ...(tChosen ? { transcriptKey: tChosen } : {}),
      // A call that kept no notes is named by its own title in History's line; a transcript added after Save is not a call of its own.
      ...(!source && !a.s.afterSave ? { asked: callOwnTitle(a.s, { ...(name ? { by: name } : {}), endedAt: a.endedAt, timeZone: a.ctx.timeZone }) } : {}),
      date: a.date, by: { id: a.by.id, name: name ?? '' }, at: a.at,
    });
    // Nothing to record in the process: the notes are kept with what was planned and who took part, and no edit is
    // written, so the draft's edit number does not move (review chat and owner's plan, 9 December 2026).
    const nothing = edit.op(a.ctx.model).patch.length === 0;
    if (t && tChosen && !tKey) {
      if (!w.addTranscript) throw new Error('The transcript could not be kept');
      await w.addTranscript({ key: tChosen, title: t.title, fileName: t.fileName, format: t.format, kind: t.kind, segments: rekeyed(t, tChosen), warnings: [...t.warnings], byteSize: t.byteSize });
      tKey = tChosen;
    }
    if (source && !key) { await w.addSource({ ...source, fileName: callSourceFacts(callFacts(a.s.minutes, a.s.attendees.map(x => x.kind)), nothing) }); key = source.key; }
    if (nothing) return { ok: true, key, transcriptKey: tKey, before: a.ctx.model, after: a.ctx.model, counts: edit.counts };
    const r = await w.apply(edit.op, edit.summary);
    if (!('model' in r)) return { ok: false, key, transcriptKey: tKey, error: notSaved(r.error ?? 'The record could not be saved', key, tKey) };
    return { ok: true, key, transcriptKey: tKey, before: a.ctx.model, after: r.model, counts: edit.counts };
  } catch (e) {
    // The local keys: set in this same press once a source is kept, whatever the page's own state says yet.
    return { ok: false, key, transcriptKey: tKey, error: key || tKey ? notSaved(messageOf(e), key, tKey) : CALL_WORDS.notSavedNothing(messageOf(e)) };
  }
}

/** What failed, with the source already kept: the notes', else the transcript's. */
const notSaved = (message: string, key: string | null, tKey: string | null) => (key ? CALL_WORDS.notSaved(message, key) : CALL_WORDS.notSavedTranscript(message, tKey ?? ''));

/** The transcript's passages under the key it is kept under, in order (a passage's id names its source), as "Read it as one" keys them. */
const rekeyed = (t: CallTranscript, key: string): CallTranscript['segments'] => rekey(t.segments, key);
