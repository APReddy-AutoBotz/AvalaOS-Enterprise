// The browser tests' stand-in for the AI server (package 16 of docs/next-plan.md). A test gives replies
// by task name before the page loads:
//
//   await page.addInitScript(r => { (window as any).__avalaStandIns = r; }, { answerFromNotes: [reply] });
//
// and reads what was asked from window.__avalaStandInLog. An answer may name its question, and its note, by words (`byWords`). A reply `{ standInError: { status, code, message } }` is
// thrown as the server's refusal with that code. Only a test build reaches this file
// (__AVALA_STAND_INS__, set by vite.config.ts when VITE_JOURNEY_STORE is "memory"); the released build
// leaves it out, which `node scripts/check-no-stand-ins.mjs dist` checks after `npm run build`.
// The rules (which calls are answered, which refused) are domain/ai/standIn.ts.
import type { Segment } from '../../domain/ai/gateway.ts';
import { EXTRACTION, standInFailure, standInReading, standInRefusal, standInReply, standInTranscript, TRANSCRIBE, type ReadSources, type StandInReplies } from '../../domain/ai/standIn.ts';
import { StoreError, type JourneyStore } from './types.ts';

export interface StandInCall { task: string; answered: boolean; why?: string; sources?: ReadSources[]; /** Noticing (5b): the person's words it was given, segment by segment. */ said?: string[] }
export interface StandIn {
  run(task: string, segments: Segment[]): { data: unknown }; transcribe(): string; read(sources: ReadSources[]): unknown;
  /** The platform key's last refusal for the platform owner's line in Settings → AI, when a test set window.__avalaKeyTrouble. */
  keyTrouble(): { at: string; kind: 'refused' | 'no_credit'; workedAgainAt?: string | null } | null;
  /** The error a named store call meets, when a test set window.__avalaStoreFault for it (overnight plan, round 2); else null. */
  fault(method: string): Error | null;
}

/**
 * What a test may make the server do to named store calls: not be reached (the browser's own error), end the session
 * (401), refuse because someone else saved first (409) or because the person has no access (403), each in the words
 * the live database or the network give, not plain ones, so the screens' own words are what is tested. `times`: how
 * many calls fail before the server answers again (absent: every call).
 */
export interface StoreFault { kind: 'offline' | 'signedOut' | 'conflict' | 'forbidden'; methods: string[]; times?: number }
export function storeFault(f: StoreFault | undefined, method: string): Error | null {
  if (!f || !Array.isArray(f.methods) || !f.methods.includes(method) || f.times === 0) return null;
  if (typeof f.times === 'number') f.times -= 1;
  switch (f.kind) {
    case 'offline': return new TypeError('Failed to fetch');
    case 'signedOut': return new StoreError(401, 'JWT expired');
    case 'conflict': return new StoreError(409, 'the draft is at edit 7, not 6', 'EDIT_CONFLICT');
    case 'forbidden': return new StoreError(403, 'new row violates row-level security policy for table "process_model_revisions"');
  }
}

/**
 * A recorded answer may name its question by words, `questionId: '@Who owns this process as a whole?'`, where its
 * number depends on the list's order: it is given the number of the question sent whose text holds those words.
 */
function byWords(data: unknown, segments: Segment[]): unknown {
  // A question named by its words, and (overnight plan, round 2) a note named by its words: the note's number in a
  // reading depends on which notes that reading sends, so a scripted call names the note instead.
  const q = (words: string) => segments.find(x => x.id.startsWith('q:') && x.text.includes(words))?.id;
  const n = (words: string) => segments.find(x => x.id.startsWith('n:') && x.text.includes(words))?.id;
  const fix = (a: { questionId?: string; segmentId?: string }) => ({
    ...a,
    ...(a.questionId?.startsWith('@') ? { questionId: q(a.questionId.slice(1)) ?? a.questionId } : {}),
    ...(a.segmentId?.startsWith('@') ? { segmentId: n(a.segmentId.slice(1)) ?? a.segmentId } : {}),
  });
  const d = data as Record<string, unknown> | null;
  if (!d || typeof d !== 'object') return data;
  const out: Record<string, unknown> = { ...d };
  for (const k of ['answers', 'questions', 'wanted']) if (Array.isArray(d[k])) out[k] = (d[k] as { questionId?: string; segmentId?: string }[]).map(fix);
  return out;
}

interface PageGlobals { __avalaStandIns?: StandInReplies; __avalaStandInLog?: StandInCall[]; __avalaKeyTrouble?: { at: string; kind: 'refused' | 'no_credit'; workedAgainAt?: string }; __avalaStoreFault?: StoreFault }

/** The stand-in when the test gave replies before the page loaded; otherwise undefined, and the store has no AI as before. */
export function standInFromPage(): StandIn | undefined {
  const page = globalThis as unknown as PageGlobals;
  const replies = page.__avalaStandIns;
  if (!replies || typeof replies !== 'object') return undefined;
  const log: StandInCall[] = (page.__avalaStandInLog = []);
  const used: Record<string, number> = {};
  return {
    fault: method => storeFault(page.__avalaStoreFault, method),
    keyTrouble() {
      const t = page.__avalaKeyTrouble;
      return t && typeof t.at === 'string'
        ? { at: t.at, kind: t.kind === 'no_credit' ? 'no_credit' : 'refused', workedAgainAt: typeof t.workedAgainAt === 'string' ? t.workedAgainAt : null }
        : null;
    },
    run(task, segments) {
      const why = standInRefusal(replies, task, segments);
      const said = task === 'discoveryQuestions' ? { said: segments.filter(x => x.id.startsWith('n:')).map(x => x.text) } : {};
      log.push(why ? { task, answered: false, why, ...said } : { task, answered: true, ...said });
      if (why) throw new StoreError(501, why);
      const data = byWords(standInReply(replies, used, task), segments);
      // A reply `{ standInError: { status, code, message } }` stands for the server refusing with its own code: the
      // month's allowance (BUDGET_EXCEEDED) or the minute limit (RATE_LIMITED), for the call panel's lines (package C).
      const refused = (data as { standInError?: { status: number; code: string; message: string } } | null)?.standInError;
      if (refused) throw new StoreError(refused.status, refused.message, refused.code);
      return { data };
    },
    read(sources) {
      const r = standInReading(replies, used);
      // A reading whose start the server refuses with its own code (the allowance, say): nothing is started.
      const refusedStart = 'model' in r ? standInFailure(r.model) : null;
      if (refusedStart) { log.push({ task: EXTRACTION, answered: false, why: refusedStart.code, sources }); throw new StoreError(refusedStart.status, refusedStart.message, refusedStart.code); }
      log.push('model' in r ? { task: EXTRACTION, answered: true, sources } : { task: EXTRACTION, answered: false, why: r.refused, sources });
      if (!('model' in r)) throw new StoreError(501, r.refused);
      return r.model;
    },
    transcribe() {
      const heard = standInTranscript(replies, used);
      if ('error' in heard) { log.push({ task: TRANSCRIBE, answered: false, why: heard.error.code }); throw new StoreError(heard.error.status, heard.error.message, heard.error.code); }
      log.push('text' in heard ? { task: TRANSCRIBE, answered: true } : { task: TRANSCRIBE, answered: false, why: heard.refused });
      if (!('text' in heard)) throw new StoreError(501, heard.refused);
      return heard.text;
    },
  };
}

/**
 * The browser tests' stand-in for a server that fails apart from the AI (night 2, item 1): a test sets
 * `window.__avalaFaults = { savePatch: [{ status: 0, message: 'Failed to fetch' }], … }` before the page loads, and
 * each named store call throws the next failure in its list once, as the live store would, then works as before.
 * Only a test build reaches this file (scripts/check-no-stand-ins.mjs).
 */
export function withFaultsFromPage(store: JourneyStore): JourneyStore {
  const page = globalThis as unknown as { __avalaFaults?: Record<string, { status: number; message: string; code?: string }[]> };
  const faults = page.__avalaFaults;
  if (!faults || typeof faults !== 'object') return store;
  return new Proxy(store, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver);
      if (typeof name !== 'string' || typeof value !== 'function' || !Array.isArray(faults[name])) return value;
      return (...args: unknown[]) => {
        const next = faults[name]!.shift();
        if (next) return Promise.reject(new StoreError(next.status, next.message, next.code));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}
