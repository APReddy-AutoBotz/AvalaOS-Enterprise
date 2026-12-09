// The browser tests' stand-in for the AI server (package 16 of docs/next-plan.md). A test gives replies
// by task name before the page loads:
//
//   await page.addInitScript(r => { (window as any).__avalaStandIns = r; }, { answerFromNotes: [reply] });
//
// and reads what was asked from window.__avalaStandInLog. An answer may name its question by words (`byWords`). A reply `{ standInError: { status, code, message } }` is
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
  keyTrouble(): { at: string; kind: 'refused' | 'no_credit' } | null;
}

/**
 * A recorded answer may name its question by words, `questionId: '@Who owns this process as a whole?'`, where its
 * number depends on the list's order: it is given the number of the question sent whose text holds those words.
 */
function byWords(data: unknown, segments: Segment[]): unknown {
  const answers = (data as { answers?: { questionId?: string }[] } | null)?.answers;
  if (!Array.isArray(answers) || !answers.some(a => a.questionId?.startsWith('@'))) return data;
  return { ...(data as object), answers: answers.map(a => {
    if (!a.questionId?.startsWith('@')) return a;
    const hit = segments.find(x => x.id.startsWith('q:') && x.text.includes(a.questionId!.slice(1)));
    return { ...a, questionId: hit?.id ?? a.questionId };
  }) };
}

interface PageGlobals { __avalaStandIns?: StandInReplies; __avalaStandInLog?: StandInCall[]; __avalaKeyTrouble?: { at: string; kind: 'refused' | 'no_credit' } }

/** The stand-in when the test gave replies before the page loaded; otherwise undefined, and the store has no AI as before. */
export function standInFromPage(): StandIn | undefined {
  const page = globalThis as unknown as PageGlobals;
  const replies = page.__avalaStandIns;
  if (!replies || typeof replies !== 'object') return undefined;
  const log: StandInCall[] = (page.__avalaStandInLog = []);
  const used: Record<string, number> = {};
  return {
    keyTrouble() {
      const t = page.__avalaKeyTrouble;
      return t && typeof t.at === 'string' ? { at: t.at, kind: t.kind === 'no_credit' ? 'no_credit' : 'refused' } : null;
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
