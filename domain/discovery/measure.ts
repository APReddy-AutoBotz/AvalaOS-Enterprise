// "Download this session's measure" (night of 11 to 12 December 2026, second chat, block 2): a real Discovery
// session leaves numbers behind, as a call does ("Download the call's measure", domain/meeting/measure.ts, whose shape
// and file name this follows). It holds numbers only: no word a person typed or said, no name, no question's text, no
// source's title, no email address. A card is named by its kind and a number in the order it was first shown
// ("list #3"), never by its words or its key, since a key raised from what was said holds the question's words.
//
// What the screens see is counted in the browser where it happens (`MeasureRecord`, kept on this device only, by
// session): the cards shown and how each ended, noticing, wishes kept, answers corrected. Nothing new is stored on the
// server. The AI use comes from the session itself (`state.use`), so it covers the whole session, whoever worked on it.
import type { SessionState, StoredSession } from './session.ts';

/** How a card ended, as the screen saw it. */
export type CardEnd = 'chosen' | 'typed' | 'readByAi' | 'skipped' | 'leftWithSomeone' | 'notApplicable';
export const CARD_ENDS: readonly CardEnd[] = ['chosen', 'typed', 'readByAi', 'skipped', 'leftWithSomeone', 'notApplicable'];

/** What this browser saw of one session. `k` is a fingerprint of the card's key, never the key: it holds no words. */
export interface MeasureRecord {
  sessionId: string;
  shown: { k: string; kind: string; at: string }[];
  ended: { k: string; how: CardEnd; at: string }[];
  /** Each noticing call: questions the AI offered, those the rules kept, wishes noticed. */
  noticing: { offered: number; kept: number; wanted: number; at: string }[];
  wantedKept: number;
  /** Answers read by the AI that the person then changed before Save ("Change my answer", or new words). */
  corrected: number;
}

/** At most this many entries of each list are kept for one session. */
export const RECORD_CAP = 1000;

export const emptyRecord = (sessionId: string): MeasureRecord => ({ sessionId, shown: [], ended: [], noticing: [], wantedKept: 0, corrected: 0 });

/** A short fingerprint of a card's key (FNV-1a, 32 bits): tells cards apart, and cannot give the words back. */
export function fingerprint(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** A card's kind, from the start of its key only (the call's measure names its kinds the same way). */
const KIND: Record<string, string> = { item: 'list', input: 'input', shape: 'shape', said: 'raised', own: 'own', conflict: 'conflict', start: 'start', gap: 'gap' };
export const kindOf = (key: string): string => KIND[key.split(':')[0]!] ?? 'other';

export type RecordStep = (r: MeasureRecord) => MeasureRecord;

/** A card shown: recorded when it differs from the last card recorded (a page drawing it again writes nothing). */
export const cardShown = (key: string, at: string): RecordStep => r => {
  const k = fingerprint(key);
  if (r.shown.at(-1)?.k === k || r.shown.length >= RECORD_CAP) return r;
  return { ...r, shown: [...r.shown, { k, kind: kindOf(key), at }] };
};
export const cardEnded = (key: string, how: CardEnd, at: string): RecordStep => r =>
  r.ended.length >= RECORD_CAP ? r : { ...r, ended: [...r.ended, { k: fingerprint(key), how, at }] };
export const noticed = (offered: number, kept: number, wanted: number, at: string): RecordStep => r =>
  r.noticing.length >= RECORD_CAP ? r : { ...r, noticing: [...r.noticing, { offered: Math.max(0, offered), kept: Math.max(0, kept), wanted: Math.max(0, wanted), at }] };
export const wantedKept: RecordStep = r => ({ ...r, wantedKept: r.wantedKept + 1 });
export const corrected: RecordStep = r => ({ ...r, corrected: r.corrected + 1 });

const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
const when = (x: unknown) => typeof x === 'string' && !Number.isNaN(Date.parse(x));
const rows = (x: unknown) => (Array.isArray(x) ? x.filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object') : []);

/** The record as read back from the browser, for this session: anything malformed, or another session's, is left out. */
export function readRecord(raw: unknown, sessionId: string): MeasureRecord {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (o.sessionId !== sessionId) return emptyRecord(sessionId);
  return {
    sessionId,
    shown: rows(o.shown).filter(e => typeof e.k === 'string' && /^[0-9a-f]{8}$/.test(e.k) && typeof e.kind === 'string' && Object.values(KIND).concat('other').includes(e.kind) && when(e.at))
      .slice(0, RECORD_CAP).map(e => ({ k: e.k as string, kind: e.kind as string, at: e.at as string })),
    ended: rows(o.ended).filter(e => typeof e.k === 'string' && /^[0-9a-f]{8}$/.test(e.k) && CARD_ENDS.includes(e.how as CardEnd) && when(e.at))
      .slice(0, RECORD_CAP).map(e => ({ k: e.k as string, how: e.how as CardEnd, at: e.at as string })),
    noticing: rows(o.noticing).filter(e => when(e.at)).slice(0, RECORD_CAP).map(e => ({ offered: count(e.offered), kept: count(e.kept), wanted: count(e.wanted), at: e.at as string })),
    wantedKept: count(o.wantedKept),
    corrected: count(o.corrected),
  };
}

export interface DiscoveryMeasure {
  about: string;
  version: 1;
  session: { minutes: number; finished: boolean; provider: string };
  cards: {
    shown: number;
    /** Each card once, in the order first shown: its kind and number, when first shown, how it last ended. */
    list: { card: string; shownAtSeconds: number; timesShown: number; ended: CardEnd | 'open' }[];
    ended: Record<CardEnd | 'open', number>;
    skips: number;
  };
  raised: { noticingCalls: number; offered: number; kept: number };
  wanted: { noticed: number; kept: number };
  ai: { readings: number; panelCalls: number; tokens: number };
  corrected: number;
  countedHere: string;
  notInThisFile: string;
}

/** The words of the file and of the screens (for the owner). */
export const MEASURE_WORDS = {
  about: 'Avala OS discovery measure: numbers only. It holds no word anyone typed or said, no name, no question and no source.',
  countedHere: 'Cards shown, how each ended, noticing and answers corrected are counted in the browser where they happened. The AI use is the whole session\'s.',
  notInThisFile: 'Whether an answer the AI read was right needs the saved answers and a judging run, so it is not in this file.',
  button: 'Download this session\'s measure',
  help: 'Numbers only, to measure how the session went: no words, no names and no questions.',
};

const secondsBetween = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));

/**
 * The file. `session`: as stored (`state.use` is the whole session's AI use); `record`: what this browser saw;
 * `provider`: the workspace's own provider, null on the platform key, undefined while not read ("not known");
 * `at`: now, or when the session was finished.
 */
export function discoveryMeasure(session: Pick<StoredSession, 'startedAt' | 'status'>, state: SessionState, record: MeasureRecord, a: { provider: string | null | undefined; at: string; finished?: boolean }): DiscoveryMeasure {
  const perKind = new Map<string, number>();
  const label = new Map<string, string>();
  const first = new Map<string, string>();
  const times = new Map<string, number>();
  for (const s of record.shown) {
    times.set(s.k, (times.get(s.k) ?? 0) + 1);
    if (label.has(s.k)) continue;
    const n = (perKind.get(s.kind) ?? 0) + 1;
    perKind.set(s.kind, n);
    label.set(s.k, `${s.kind} #${n}`);
    first.set(s.k, s.at);
  }
  const last = new Map<string, CardEnd>();
  for (const e of record.ended) last.set(e.k, e.how);
  const ended = Object.fromEntries([...CARD_ENDS, 'open'].map(h => [h, 0])) as Record<CardEnd | 'open', number>;
  const list = [...label.keys()].map(k => {
    const how: CardEnd | 'open' = last.get(k) ?? 'open';
    ended[how] += 1;
    return { card: label.get(k)!, shownAtSeconds: secondsBetween(session.startedAt, first.get(k)!), timesShown: times.get(k) ?? 1, ended: how };
  });
  const use = state.use;
  return {
    about: MEASURE_WORDS.about,
    version: 1,
    session: { minutes: Math.round(secondsBetween(session.startedAt, a.at) / 60), finished: Boolean(a.finished) || session.status === 'finished', provider: a.provider === undefined ? 'not known' : a.provider ?? 'platform' },
    cards: { shown: record.shown.length, list, ended, skips: record.ended.filter(e => e.how === 'skipped').length },
    raised: { noticingCalls: record.noticing.length, offered: record.noticing.reduce((t, n) => t + n.offered, 0), kept: record.noticing.reduce((t, n) => t + n.kept, 0) },
    wanted: { noticed: record.noticing.reduce((t, n) => t + n.wanted, 0), kept: record.wantedKept },
    ai: { readings: use.readings, panelCalls: use.calls, tokens: use.tokens },
    corrected: record.corrected,
    countedHere: MEASURE_WORDS.countedHere,
    notInThisFile: MEASURE_WORDS.notInThisFile,
  };
}

/** The file's name: the day the session started only, never the process's name. */
export const measureFileName = (s: { startedAt: string }): string => `discovery-measure-${s.startedAt.slice(0, 10)}.json`;

export const measureJson = (m: DiscoveryMeasure): string => `${JSON.stringify(m, null, 2)}\n`;
