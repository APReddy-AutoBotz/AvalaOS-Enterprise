// The BA panel during a call (package C, plan `claude/package-c-plan-26-nov.md`, section 4.2): the analyst adds
// short notes; about once a minute Avala OS reads the new ones with the two existing tasks, `answerFromNotes` (which
// open questions the notes answer) and `discoveryQuestions` (what the notes raise), and rules choose the one question
// to ask next, with the words it came from. Nothing is saved here: every function returns the call's next state,
// which the screen keeps on the device until the analyst ends the call and confirms.
//
// The rules, in order: when to read (at most once a minute, the notes added since the last reading with the one
// before as context); what one reading asks (at most 12 questions from the list, those marked Asked first, and at
// most 3 being held; a choice is asked as a plain question only to learn whether it is answered); the hold (a question raised from the notes waits one reading, or two minutes, and is dropped
// if the notes answer it, so the panel does not suggest what is about to be said); the next question (a follow-up to
// the last two notes first, at most one in a row, then the list, then other raised questions, then what was
// skipped; only questions someone on the call can answer). The same notes, list and replies give the same result.
//
// Measure 1's fix (owner, 27 November 2026; plan `claude/measure-1-plan-27-nov.md`): a reading keeps at most the 4
// questions asked most recently (F1); a question, from the list or raised from the notes, is suggested only once it
// has been read against every note a reading has read (F2), and a reading sends the earlier notes again for the
// questions that have not seen them at most once every two minutes, the readings between sending the new notes
// only. When no question has been read so far, the panel says it is checking and a reading starts at once. Once the
// cap stops the minute readings, or a reading's answer call fails, the next question follows the list as before.
import type { Segment } from '../ai/gateway.ts';
import type { ProcessModel } from '../processModel/types.ts';
import { notesSegments, proposalsFrom, type NoteFinding } from '../questions/notes.ts';
import type { QOwner, Triage, TriageItem } from '../questions/triage.ts';
import type { Card } from '../discovery/card.ts';
import { coveringItem } from '../discovery/queue.ts';
import { noticeSegments, readNotice, type NoticeCall, type NoticeReply } from '../discovery/notice.ts';
import type { BriefItem } from './briefing.ts';
import { afterCallUse, CALLS_A_READING, capReachedDuringCall, READ_EVERY_MS, roomAtEnd, roomDuringCall } from './limits.ts';
import type { CallNote, CallState, Found, Raised } from './kept.ts';
import { clock } from './words.ts';

/** The source id a note's quote carries during the call; at Save it becomes the notes source's own key. */
export const CALL_SOURCE = 'call-notes';
/** A held question is ready after one reading, or after this long with no reading. */
export const HOLD_MS = 120_000;
/**
 * One reading: at most 12 questions from the list, of them at most the 4 asked most recently (F1, a working default);
 * at most 3 raised questions being held, and the 2 ready raised questions next in line to be suggested (F2).
 */
export const READING_LIMITS = { list: 12, asked: 4, held: 3, ready: 2, endBatch: 30, endBatches: 2 } as const;
/** A reading sends the earlier notes again at most this often; the readings between send the new notes only. */
export const CATCH_UP_EVERY_MS = 120_000;

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const unread = (s: CallState): CallNote[] => s.notes.filter(n => !s.read.includes(n.id));

/**
 * Whether a reading is due: room under the cap; and either the panel is checking its notes for the next question
 * (`waiting`) and a reading may send the earlier notes again, which starts it at once, or there are unread notes and
 * a minute has passed since the last reading (unless the analyst pressed "Read now").
 */
export function readingDue(s: CallState, now: string, manual = false, waiting?: { list: BriefItem[]; triage: Triage }): boolean {
  // "Ask only": there are no notes to read during the call.
  if (s.askOnly) return false;
  if (!roomDuringCall(s.use, CALLS_A_READING, s.minutes)) return false;
  if (waiting && catchUpAllowed(s, now) && panelLine(s, waiting.list, waiting.triage, now) === 'checking') return true;
  if (!unread(s).length) return false;
  return manual || !s.lastReadAt || Date.parse(now) - Date.parse(s.lastReadAt) >= READ_EVERY_MS;
}

/** How many notes, from the first, the readings have read: up to the first note no reading has read yet. */
export function notesRead(s: CallState): number {
  const i = s.notes.findIndex(n => !s.read.includes(n.id));
  return i < 0 ? s.notes.length : i;
}

/** Whether a question has been read against every note a reading has read. */
export const readSoFar = (s: CallState, key: string): boolean => (s.readThrough[key] ?? 0) >= notesRead(s);

/** Whether a reading may send the earlier notes again: none has for two minutes. */
export const catchUpAllowed = (s: CallState, now: string): boolean =>
  !s.lastCatchUpAt || Date.parse(now) - Date.parse(s.lastCatchUpAt) >= CATCH_UP_EVERY_MS;

/** The notes a reading sends: those not read yet, and the one before the first of them as context. */
export function readingNotes(s: CallState): CallNote[] {
  const first = s.notes.findIndex(n => !s.read.includes(n.id));
  if (first < 0) return [];
  return [...(first > 0 ? [s.notes[first - 1]!] : []), ...s.notes.slice(first).filter(n => !s.read.includes(n.id))];
}

/** The key an answer to a card is kept under: its triage item's, else its own. */
export const answerKey = (card: Card, t: Triage): string => coveringItem(card, t)?.key ?? card.key;

/** Who can answer a question raised from the notes: about an application, the IT or application owner; else the process owner or SME. */
export const raisedOwner = (card: Card): QOwner => (card.target.kind === 'system' ? 'it' : 'business');

/**
 * The question `answerFromNotes` is asked for a card: its triage item (an application's ways in included, which the
 * task reads as access); a figure input as a number; a question raised from the notes, or of the analyst's own, as
 * a free answer. A choice (a conflict, the first cards, a fact to pick) is not read from notes: it is chosen.
 */
export function itemFor(card: Card, owner: QOwner, t: Triage): TriageItem | null {
  const covering = coveringItem(card, t);
  if (covering) return covering.kind === 'choice' ? null : covering;
  if (card.answer === 'choose') return null;
  const base = { key: card.key, question: card.question, target: card.target, questionIds: [], group: 'detail' as const, owner, affects: card.updates, assignedTo: null, deferred: false };
  if (card.key.startsWith('input:')) return card.key === 'input:volume' || card.key === 'input:time' ? { ...base, kind: 'number' } : null;
  return { ...base, kind: 'free' };
}

/**
 * The question a reading sends for a card. A choice (the first cards, a conflict, a fact to pick) is sent as a plain
 * question only to learn whether the notes already answer it, so it is not suggested again (owner, 26 November 2026,
 * on the dry run); the analyst still picks the answer in the review. Everything else is `itemFor`'s question.
 */
export function readingItemFor(card: Card, owner: QOwner, t: Triage): TriageItem | null {
  const it = itemFor(card, owner, t);
  if (it) return it;
  if (!card.question.trim()) return null;
  return { key: answerKey(card, t), question: card.question, target: card.target, questionIds: [], group: 'detail', owner, affects: card.updates, kind: 'free', assignedTo: null, deferred: false };
}

/** A triage item that is a choice, as a plain question, for the same reason. */
const plainItem = (it: TriageItem): TriageItem => (it.kind === 'choice' ? { ...it, kind: 'free' } : it);

const dismissKey = (f: Pick<Found, 'itemKey' | 'noteId'>) => `${f.itemKey}@${f.noteId}`;
export const isAnswered = (s: CallState, key: string): boolean => s.found.some(f => f.itemKey === key);
/**
 * Whether the notes state the answer outright. Only such an answer settles a question during the call: one found only
 * by inference is still suggested, to confirm it (C3, owner, 28 November 2026; measure 1 counts stated answers only).
 */
export const isStated = (s: CallState, key: string): boolean => s.found.some(f => f.itemKey === key && f.certainty === 'stated');
const isDone = (s: CallState, card: Card, t: Triage) => s.asked.includes(card.key) || s.leftWith.some(l => l.key === card.key) || isStated(s, answerKey(card, t));

export interface ReadingPrep {
  /** The notes not read yet, with the one before as context: what noticing reads, and what the reading marks read. */
  notes: CallNote[];
  /**
   * `answerFromNotes`' call; null when there is no question to read the notes against. It reads the notes from
   * `from` to the last: the new notes with the one before, or, when a question in it has not been read against the
   * earlier notes and none has been sent again for two minutes, from the first note that question has not seen.
   */
  answers: { items: TriageItem[]; ids: Map<string, string>; segments: Segment[]; notes: CallNote[]; from: number; catchUp: boolean } | null;
  /** Noticing's call; null when there are no new notes (a reading started only to catch up). */
  notice: NoticeCall | null;
  /** Held raised questions sent this reading: the card key and the key their answer is kept under. */
  held: { cardKey: string; answerKey: string }[];
}

export interface PrepContext {
  model: ProcessModel;
  list: BriefItem[];
  triage: Triage;
  /**
   * Every question already asked, answered, left with someone or closed, in the record as well as on the call, so
   * noticing does not raise it again. The screens pass the Discovery rules' own list (package B, 5b) with the call's.
   */
  asked: readonly string[];
  timeZone?: string;
  /** Now, for the ready raised questions and for when earlier notes may be sent again; without it, they may. */
  now?: string;
}

/** The questions the call already knows of, for noticing: the list, what was raised, the analyst's own, and `extra`. */
export const knownQuestions = (s: CallState, list: BriefItem[], extra: readonly string[] = []): string[] =>
  [...new Set([...list.map(x => x.card.question), ...s.raised.map(r => r.card.question), ...s.own.map(q => q.question), ...extra])];

const saidOf = (n: CallNote, timeZone?: string) => ({ ref: n.id, text: flat(n.text), sourceId: CALL_SOURCE, locator: { timestamp: clock(n.at, timeZone), ...(n.speaker ? { speaker: n.speaker } : {}) } });

/** The ready raised questions in the order `nextQuestion` would take them: from the last two notes, the latest first, then the rest. */
function raisedInLine(s: CallState, t: Triage, now: string | undefined): Raised[] {
  const kinds = new Set(s.attendees.map(a => a.kind));
  const isReady = (r: Raised) => (now ? ready(r, now) : r.state === 'ready');
  const open = s.raised.filter(r => r.state !== 'answered' && !isDone(s, r.card, t) && kinds.has(r.owner) && isReady(r));
  const lastTwo = s.notes.slice(-2).map(n => n.id);
  const recent = [...open].reverse().filter(r => lastTwo.includes(r.noteId));
  const rest = open.filter(r => !recent.includes(r));
  const notSkipped = (r: Raised) => !s.skipped.includes(r.card.key);
  return [...recent, ...rest.filter(notSkipped), ...rest.filter(r => !notSkipped(r))];
}

/** The two calls of one reading, built from the call as it stands. */
export function prepareReading(s: CallState, ctx: PrepContext): ReadingPrep {
  const notes = readingNotes(s);
  const t = ctx.triage;
  const open = ctx.list.filter(x => !isDone(s, x.card, t) || (s.asked.includes(x.card.key) && !isStated(s, answerKey(x.card, t))));
  // F1: the 4 asked most recently and not answered yet, the latest first; then the list in its order.
  const asked = open.filter(x => s.asked.includes(x.card.key)).sort((a, b) => s.asked.indexOf(b.card.key) - s.asked.indexOf(a.card.key)).slice(0, READING_LIMITS.asked);
  const rest = open.filter(x => !s.asked.includes(x.card.key) && !s.leftWith.some(l => l.key === x.card.key));
  const items: TriageItem[] = [];
  const keys = new Set<string>();
  const push = (it: TriageItem | null) => { if (it && !keys.has(it.key)) { keys.add(it.key); items.push(it); return true; } return false; };
  for (const x of [...asked, ...rest]) { if (items.length >= READING_LIMITS.list) break; push(readingItemFor(x.card, x.owner, t)); }
  const held: ReadingPrep['held'] = [];
  for (const r of s.raised.filter(x => x.state === 'held').sort((a, b) => a.heldAt - b.heldAt)) {
    if (held.length >= READING_LIMITS.held) break;
    const it = readingItemFor(r.card, r.owner, t);
    if (it && push(it)) held.push({ cardKey: r.card.key, answerKey: it.key });
  }
  // F2: the ready raised questions next in line are read too, so they can be suggested.
  let inLine = 0;
  for (const r of raisedInLine(s, t, ctx.now)) { if (inLine >= READING_LIMITS.ready) break; if (push(readingItemFor(r.card, r.owner, t))) inLine++; }
  // The answer call's notes: from the earliest note a question in it has not seen, when earlier notes may be sent
  // again; else the new notes with the one before. Never past the call's own notes.
  const newFrom = notes.length ? s.notes.indexOf(notes[0]!) : s.notes.length;
  const behind = items.length ? Math.min(...items.map(it => s.readThrough[it.key] ?? 0)) : s.notes.length;
  const catchUp = behind < newFrom && (!ctx.now || catchUpAllowed(s, ctx.now));
  const from = catchUp ? Math.max(0, behind - 1) : newFrom;
  const answerNotes = s.notes.slice(from);
  const text = answerNotes.map(n => flat(n.text)).join('\n\n');
  const answers = items.length && answerNotes.length ? { items, ...notesSegments(ctx.model, items, text), notes: answerNotes, from, catchUp } : null;
  const notice = notes.length ? noticeSegments(ctx.model, notes.map(n => saidOf(n, ctx.timeZone)), knownQuestions(s, ctx.list, ctx.asked)) : null;
  return { notes, answers, notice, held };
}

/** What one call of a reading returned: its data and usage, or that it failed (the screen says so in one line). */
export type CallResult = { data: unknown; usage?: { input: number; output: number } | null } | 'failed';

/** The note a quote comes from: the first of the notes sent that holds it, word for word. */
export function noteOf(notes: CallNote[], excerpt: string): CallNote | undefined {
  const e = norm(excerpt);
  return e ? notes.find(n => norm(n.text).includes(e)) : undefined;
}

/**
 * The answers a reading found, joined to those the call holds, each quoting the line of `notes` it came from (the
 * call's notes, or the transcript's lines, `transcriptNotes`).
 */
export function mergeFound(s: CallState, items: TriageItem[], ids: Map<string, string>, data: unknown, notes: CallNote[], model: ProcessModel, at: string): Found[] {
  const findings = ((data as { answers?: NoteFinding[] } | null)?.answers) ?? [];
  const found = [...s.found];
  for (const p of proposalsFrom(model, items, ids, findings)) {
    const note = noteOf(notes, p.quote);
    if (!note || s.dismissed.includes(dismissKey({ itemKey: p.itemKey, noteId: note.id }))) continue;
    // A later answer to the same question replaces an earlier one ("actually it is closer to 600").
    // One found only by inference never replaces one the notes state.
    const i = found.findIndex(f => f.itemKey === p.itemKey);
    const f: Found = { ...p, noteId: note.id, readAt: at };
    if (i >= 0 && found[i]!.certainty === 'stated' && p.certainty === 'inferred') continue;
    if (i >= 0) found[i] = f; else found.push(f);
  }
  return found;
}

/**
 * What noticing found in the notes it read: each question raised from a note, held for one reading, and each wanted
 * statement, with the note it is in. Shared by the readings during the call and the end's noticing call.
 */
function noticed(s: CallState, raised: Raised[], notes: CallNote[], notice: NoticeCall, data: unknown, ctx: { model: ProcessModel; at: string; asked: readonly string[]; list: BriefItem[]; reading: number }): { raised: Raised[]; wanted: CallState['wanted'] } {
  const read = readNotice(ctx.model, notice, (data ?? { questions: [], wanted: [] }) as NoticeReply, { asked: knownQuestions(s, ctx.list, ctx.asked), wantedSoFar: s.wanted.map(w => w.excerpt) });
  const added: Raised[] = [];
  for (const card of read.cards) {
    const note = card.origin.kind === 'quote' ? noteOf(notes, card.origin.quote.excerpt) : undefined;
    if (!note || raised.some(x => x.card.key === card.key) || added.some(x => x.card.key === card.key)) continue;
    added.push({ card, noteId: note.id, owner: raisedOwner(card), state: 'held', heldAt: ctx.reading, heldSince: ctx.at });
  }
  return {
    raised: [...raised, ...added],
    wanted: [...s.wanted, ...read.wanted.map(w => ({ excerpt: w.excerpt, noteId: noteOf(notes, w.excerpt)?.id ?? '' })).filter(w => w.noteId)],
  };
}

/**
 * The call after one reading came back. Answers found are kept under their question's key; a held question its
 * reading answered is "answered", one it did not is "ready"; what noticing raised is held for one reading; wanted
 * statements are kept. The notes are marked read only when both calls came back; a failed call is counted against
 * the cap all the same, and its notes are sent again with the next reading.
 */
export function applyReading(s: CallState, prep: ReadingPrep, r: { answers: CallResult | null; notice: CallResult | null }, ctx: { model: ProcessModel; at: string; asked: readonly string[]; list: BriefItem[] }): CallState {
  let use = s.use;
  for (const x of [r.answers, r.notice]) if (x) use = afterCallUse(use, x === 'failed' ? null : x.usage);
  const answered = Boolean(prep.answers && r.answers && r.answers !== 'failed');
  let found = s.found;
  if (prep.answers && answered) found = mergeFound(s, prep.answers.items, prep.answers.ids, (r.answers as Exclude<CallResult, 'failed'>).data, prep.answers.notes, ctx.model, ctx.at);
  // Each question the answer call read is read through the last note, when the notes sent began at or before the
  // first it had not seen; a question the call skipped over keeps what it had.
  let readThrough = s.readThrough;
  if (prep.answers && answered) {
    readThrough = { ...s.readThrough };
    const to = prep.answers.from + prep.answers.notes.length;
    for (const it of prep.answers.items) if (prep.answers.from <= (readThrough[it.key] ?? 0)) readThrough[it.key] = to;
  }
  const reading = s.readings + 1;
  let raised = s.raised.map(x => {
    const h = prep.held.find(y => y.cardKey === x.card.key);
    if (!h || !answered) return x;
    return { ...x, state: found.some(f => f.itemKey === h.answerKey && f.certainty === 'stated') ? 'answered' as const : 'ready' as const };
  });
  let wanted = s.wanted;
  if (prep.notice && r.notice && r.notice !== 'failed') ({ raised, wanted } = noticed(s, raised, prep.notes, prep.notice, r.notice.data, { ...ctx, reading }));
  const ok = r.notice !== 'failed' && r.answers !== 'failed';
  const failed = Boolean(prep.answers) && r.answers === 'failed';
  const { lastFailed: _was, ...rest } = s;
  return {
    ...rest, use, found, raised, wanted, readThrough, lastReadAt: ctx.at, changedAt: ctx.at,
    readings: reading,
    read: ok ? [...new Set([...s.read, ...prep.notes.map(n => n.id)])] : s.read,
    ...(prep.answers?.catchUp && answered ? { lastCatchUpAt: ctx.at } : {}),
    ...(failed ? { lastFailed: true } : {}),
  };
}

// ---------------------------------------------------------------- the next question

export interface Suggestion {
  card: Card;
  owner: QOwner;
  name?: string;
  /** list: from the briefing; note: a follow-up to the last two notes; raised: another question the notes raised; pinned: "Ask it now". */
  from: 'list' | 'note' | 'raised' | 'pinned';
  noteId?: string;
  own?: boolean;
  /** The notes give an answer only by inference: the question is suggested to confirm it (CALL_WORDS.toConfirm). */
  toConfirm?: { display: string; quote: string; noteId: string };
}

/**
 * Whether readings can run on this call: yes; not this month, the workspace's allowance being used up; or not at all,
 * the workspace having no AI (and the demo); or not at all, the workspace keeping notes away from the AI (`kept`,
 * domain/ai/keepFromAi.ts). When they cannot, the next question follows the list with its line.
 */
export type Readings = 'ok' | 'allowance' | 'noAi' | 'kept';

const ready = (r: Raised, now: string) => r.state === 'ready' || (r.state === 'held' && Date.parse(now) - Date.parse(r.heldSince) >= HOLD_MS);

/**
 * Whether a question may be suggested yet: read against every note a reading has read (F2). Not asked of a question
 * a reading cannot send (no words), nor while the gate is off.
 */
function readyToSuggest(s: CallState, card: Card, owner: QOwner, t: Triage): boolean {
  const it = readingItemFor(card, owner, t);
  return !it || readSoFar(s, it.key);
}

/**
 * Whether the next question waits for its notes to be read: not when readings cannot run, not once the cap stops the
 * minute readings, nor after a reading's answer call failed.
 */
const gateOn = (s: CallState, readings: Readings): boolean => readings === 'ok' && !s.askOnly && !capReachedDuringCall(s.use, s.minutes) && !s.lastFailed;

/** The suggestion with its inferred answer, when the notes give one only by inference. */
function withConfirm(s: CallState, sug: Suggestion, t: Triage): Suggestion {
  const f = s.found.find(x => x.itemKey === answerKey(sug.card, t) && x.certainty === 'inferred');
  return f ? { ...sug, toConfirm: { display: f.display, quote: f.quote, noteId: f.noteId } } : sug;
}

function pick(s: CallState, list: BriefItem[], t: Triage, now: string, gated: boolean): Suggestion | null {
  const sug = pickPlain(s, list, t, now, gated);
  return sug ? withConfirm(s, sug, t) : null;
}

function pickPlain(s: CallState, list: BriefItem[], t: Triage, now: string, gated: boolean): Suggestion | null {
  const kinds = new Set(s.attendees.map(a => a.kind));
  const nameFor = (k: QOwner) => s.attendees.find(a => a.kind === k && a.name)?.name;
  const fromRaised = (r: Raised, from: Suggestion['from']): Suggestion => ({ card: r.card, owner: r.owner, ...(nameFor(r.owner) ? { name: nameFor(r.owner) } : {}), from, noteId: r.noteId });
  const ok = (card: Card, owner: QOwner) => !gated || readyToSuggest(s, card, owner, t);
  const open = s.raised.filter(r => r.state !== 'answered' && !isDone(s, r.card, t) && kinds.has(r.owner));
  // "Ask it now" is the analyst's own choice: it is never held back.
  if (s.pinned) { const p = open.find(r => r.card.key === s.pinned); if (p) return fromRaised(p, 'pinned'); }
  const readyRaised = open.filter(r => ready(r, now) && ok(r.card, r.owner));
  const lastTwo = s.notes.slice(-2).map(n => n.id);
  if (s.followUpsInRow < 1) {
    const f = [...readyRaised].reverse().find(r => lastTwo.includes(r.noteId));
    if (f) return fromRaised(f, 'note');
  }
  const pending = list.filter(x => !isDone(s, x.card, t) && ok(x.card, x.owner));
  const first = pending.find(x => !s.skipped.includes(x.card.key));
  if (first) return { card: first.card, owner: first.owner, ...(first.name ? { name: first.name } : {}), from: 'list', ...(first.own ? { own: true } : {}) };
  const other = readyRaised.find(r => !s.skipped.includes(r.card.key));
  if (other) return fromRaised(other, 'raised');
  const skipped = s.skipped.map(k => pending.find(x => x.card.key === k)).find(Boolean);
  if (skipped) return { card: skipped.card, owner: skipped.owner, ...(skipped.name ? { name: skipped.name } : {}), from: 'list', ...(skipped.own ? { own: true } : {}) };
  const skippedRaised = s.skipped.map(k => readyRaised.find(r => r.card.key === k)).find(Boolean);
  return skippedRaised ? fromRaised(skippedRaised, 'raised') : null;
}

/**
 * The one question to ask next, or null when nothing is left for the people on the call, or while the panel checks
 * its notes for the next one (`panelLine` says which). A question is suggested only once it has been read against
 * every note a reading has read, except once the cap stops the minute readings or a reading's answer call failed:
 * then the list's order, as before.
 */
export function nextQuestion(s: CallState, list: BriefItem[], t: Triage, now: string, readings: Readings = 'ok'): Suggestion | null {
  return pick(s, list, t, now, gateOn(s, readings));
}

/**
 * The panel's one line about the next question, when there is one to say: "capped" once the cap stops the minute
 * readings (CALL_WORDS.capReached; questions follow the list); "failed" after a reading's answer call failed
 * (CALL_WORDS.readFailed; the list until a reading comes back); "checking" while no question left has been read
 * against every note so far (CALL_WORDS.checking; a reading starts at once, `readingDue` with `waiting`).
 */
export function panelLine(s: CallState, list: BriefItem[], t: Triage, now: string, readings: Readings = 'ok'): 'allowance' | 'noAi' | 'kept' | 'capped' | 'failed' | 'checking' | null {
  // "allowance": CALL_WORDS.allowanceUsed; "noAi": CALL_WORDS.noAiDemo (only the demo has no AI); "kept": the workspace
  // keeps notes away from the AI, CALL_WORDS.keptPanel (night of 11 to 12 December 2026, block 1). All: the list's order.
  // "Ask only": the list's order, by the analyst's own choice; the panel needs no line for it.
  if (s.askOnly) return null;
  if (readings !== 'ok') return readings;
  if (capReachedDuringCall(s.use, s.minutes)) return 'capped';
  if (s.lastFailed) return 'failed';
  return !pick(s, list, t, now, true) && pick(s, list, t, now, false) ? 'checking' : null;
}

/** "Asked": the question moves to Asked; a follow-up counts towards the one allowed in a row, anything else resets it. */
export function markAsked(s: CallState, sug: Pick<Suggestion, 'card' | 'from'>, at: string): CallState {
  const followUp = sug.from === 'note';
  return { ...s, asked: [...s.asked.filter(k => k !== sug.card.key), sug.card.key], skipped: s.skipped.filter(k => k !== sug.card.key), followUpsInRow: followUp ? s.followUpsInRow + 1 : 0, ...(s.pinned === sug.card.key ? { pinned: undefined } : {}), changedAt: at };
}

/** "Skip": to the end of the list. */
export const skipQuestion = (s: CallState, key: string, at: string): CallState =>
  ({ ...s, skipped: [...s.skipped.filter(k => k !== key), key], ...(s.pinned === key ? { pinned: undefined } : {}), changedAt: at });

/** "Someone else knows": left with that name when the call is confirmed. */
export function leaveWithName(s: CallState, key: string, name: string, at: string): CallState {
  const who = name.trim().slice(0, 120);
  if (!who) return s;
  return { ...s, leftWith: [...s.leftWith.filter(l => l.key !== key), { key, name: who }], ...(s.pinned === key ? { pinned: undefined } : {}), changedAt: at };
}

/** "Not right": the answer found is removed; the same note does not propose it again. */
export const dismissFound = (s: CallState, f: Pick<Found, 'itemKey' | 'noteId'>, at: string): CallState =>
  ({ ...s, found: s.found.filter(x => !(x.itemKey === f.itemKey && x.noteId === f.noteId)), dismissed: [...new Set([...s.dismissed, dismissKey(f)])], changedAt: at });

/** "Ask it now": a question raised from the notes becomes the next suggestion. */
export function askNow(s: CallState, cardKey: string, at: string): CallState {
  if (!s.raised.some(r => r.card.key === cardKey && r.state !== 'answered')) return s;
  return { ...s, pinned: cardKey, raised: s.raised.map(r => (r.card.key === cardKey ? { ...r, state: 'ready' as const } : r)), skipped: s.skipped.filter(k => k !== cardKey), changedAt: at };
}

/** "Asked (N)": each question marked Asked, with whether the notes answered it. */
export function askedList(s: CallState, list: BriefItem[], t: Triage): { key: string; question: string; answered: boolean }[] {
  const card = (k: string) => list.find(x => x.card.key === k)?.card ?? s.raised.find(r => r.card.key === k)?.card;
  return s.asked.map(k => card(k)).filter((c): c is Card => Boolean(c)).map(c => ({ key: c.key, question: c.question, answered: isAnswered(s, answerKey(c, t)) }));
}

/** "Raised from your notes": what is still to ask, held or ready, for anyone. */
export const raisedToShow = (s: CallState, now: string) => s.raised.filter(r => r.state !== 'answered' && !s.asked.includes(r.card.key)).map(r => ({ ...r, holding: !ready(r, now) }));

// ---------------------------------------------------------------- the end reading

export interface EndPrep {
  batches: { items: TriageItem[]; ids: Map<string, string>; segments: Segment[] }[];
  /** Every open question there was to read against, and how many were (at most 60). */
  total: number;
  read: number;
}

/**
 * The end's noticing call (guide note 12, plan `claude/call-guide-notes-plan-1-dec.md`; owner, 1 December 2026): when
 * some notes have not been read by any reading, `discoveryQuestions` reads those (with the one before), as a reading
 * does, so a wish or a question in a note typed after the last reading is not missed. It runs first, within the share
 * kept for the end; the answer calls then also read any question it raised. Null when every note has been read, or
 * there is no room for it.
 */
export function prepareEndNotice(s: CallState, ctx: { model: ProcessModel; list: BriefItem[]; asked?: readonly string[]; timeZone?: string }): { notes: CallNote[]; notice: NoticeCall } | null {
  const notes = readingNotes(s);
  if (!notes.length || !roomAtEnd(s.use, 1, s.minutes)) return null;
  return { notes, notice: noticeSegments(ctx.model, notes.map(n => saidOf(n, ctx.timeZone)), knownQuestions(s, ctx.list, ctx.asked)) };
}

/** The call after the end's noticing call: its questions raised and its wishes kept, its notes marked read; a failed call is counted all the same. */
export function applyEndNotice(s: CallState, prep: { notes: CallNote[]; notice: NoticeCall }, r: CallResult, ctx: { model: ProcessModel; list: BriefItem[]; asked?: readonly string[]; at: string }): CallState {
  const use = afterCallUse(s.use, r === 'failed' ? null : r.usage);
  if (r === 'failed') return { ...s, use, changedAt: ctx.at };
  const { raised, wanted } = noticed(s, s.raised, prep.notes, prep.notice, r.data, { model: ctx.model, at: ctx.at, asked: ctx.asked ?? [], list: ctx.list, reading: s.readings + 1 });
  return { ...s, use, raised, wanted, read: [...new Set([...s.read, ...prep.notes.map(n => n.id)])], changedAt: ctx.at };
}

/**
 * The reading at the end: all the notes, against every open question, the most decisive first: those asked and not
 * answered, the list, the questions raised from the notes, the analyst's own, then every other open question in the
 * record. At most 30 questions a call and two calls, within the cap's last share (23,000 tokens and 4 calls for each
 * 30 minutes, with the end's noticing call).
 */
/**
 * The end reading's questions and batches. `skip`: questions an earlier end reading of this call already read, for
 * "Read the other N" (readiness plan 5.4): the next at most 60 of the rest, in the same order, within the cap.
 */
export function prepareEnd(s: CallState, ctx: { model: ProcessModel; list: BriefItem[]; triage: Triage }, skip: ReadonlySet<string> = new Set()): EndPrep {
  const all = endQuestions(s, ctx, skip);
  const cap = READING_LIMITS.endBatch * READING_LIMITS.endBatches;
  const picked = all.slice(0, cap);
  const text = s.notes.map(n => flat(n.text)).join('\n\n');
  const batches = [];
  for (let i = 0; i < picked.length && s.notes.length; i += READING_LIMITS.endBatch) {
    if (!roomAtEnd(s.use, batches.length + 1, s.minutes)) break;
    const items = picked.slice(i, i + READING_LIMITS.endBatch);
    batches.push({ items, ...notesSegments(ctx.model, items, text) });
  }
  return { batches, total: all.length, read: batches.reduce((n, b) => n + b.items.length, 0) };
}

/**
 * Every open question to read at the end, the most decisive first: those asked and not answered (the latest asked
 * first), the list, the questions raised from the notes, the analyst's own, then every other open question in the
 * record. None the notes already state, none in `skip`. Shared by the end reading and the transcript's.
 */
export function endQuestions(s: CallState, ctx: { list: BriefItem[]; triage: Triage }, skip: ReadonlySet<string> = new Set()): TriageItem[] {
  const t = ctx.triage;
  const all: TriageItem[] = [];
  const keys = new Set<string>();
  const push = (it: TriageItem | null) => { if (it && !keys.has(it.key) && !isStated(s, it.key) && !skip.has(it.key)) { keys.add(it.key); all.push(it); } };
  const byKey = (k: string) => ctx.list.find(x => x.card.key === k);
  for (const k of [...s.asked].reverse()) { const x = byKey(k); if (x) push(readingItemFor(x.card, x.owner, t)); const r = s.raised.find(y => y.card.key === k); if (r) push(readingItemFor(r.card, r.owner, t)); }
  for (const x of ctx.list) push(readingItemFor(x.card, x.owner, t));
  for (const r of s.raised.filter(y => y.state !== 'answered')) push(readingItemFor(r.card, r.owner, t));
  for (const it of [...t.items].filter(y => !y.deferred).sort((a, b) => (a.group === 'decides' ? 0 : 1) - (b.group === 'decides' ? 0 : 1))) push(plainItem(it));
  return all;
}

/** The questions an end reading read, by key: skipped by the next "Read the other N". */
export const endKeys = (prep: EndPrep): string[] => prep.batches.flatMap(b => b.items.map(i => i.key));

/**
 * About how many tokens reading the other questions would take, from what the end reading took for the questions it
 * read (rounded to the thousand); null when it reported no tokens. At most the next 60 are read at a time.
 */
export function restEstimate(endTokens: number, read: number, rest: number): number | null {
  if (endTokens <= 0 || read <= 0 || rest <= 0) return null;
  const next = Math.min(rest, READING_LIMITS.endBatch * READING_LIMITS.endBatches);
  return Math.max(1000, Math.round(((endTokens / read) * next) / 1000) * 1000);
}

/** Whether the call's cap leaves room for one more end call: "Read the other N" is offered only then. */
export const roomForRest = (s: CallState): boolean => roomAtEnd(s.use, 1, s.minutes);

/** The call after the end reading: answers found kept as during the call; the call is ended. */
export function applyEnd(s: CallState, prep: EndPrep, results: CallResult[], ctx: { model: ProcessModel; at: string }): CallState {
  let next = s;
  prep.batches.forEach((b, i) => {
    const r = results[i];
    if (!r) return;
    next = { ...next, use: afterCallUse(next.use, r === 'failed' ? null : r.usage) };
    if (r !== 'failed') next = { ...next, found: mergeFound(next, b.items, b.ids, r.data, next.notes, ctx.model, ctx.at) };
  });
  return { ...next, endedAt: ctx.at, changedAt: ctx.at };
}
