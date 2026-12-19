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
import { StoreError } from './types.ts';

export interface StandInCall { task: string; answered: boolean; why?: string; sources?: ReadSources[]; /** Noticing (5b): the person's words it was given, segment by segment. */ said?: string[] }
export interface StandIn {
  run(task: string, segments: Segment[]): { data: unknown }; transcribe(): string; read(sources: ReadSources[]): unknown;
  /** The platform key's last refusal for the platform owner's line in Settings → AI, when a test set window.__avalaKeyTrouble. */
  keyTrouble(): { at: string; kind: 'refused' | 'no_credit'; workedAgainAt?: string | null } | null;
  /** This month's allowance as the server would give it, when a test set window.__avalaAllowance (round 2, 11 December 2026). */
  allowance?(): { source: 'workspace' | 'platform'; budget: number | null; used: number | null } | null;
  /** "Test this key" as the server would answer it, when a test set window.__avalaKeyTest: whether the key works. */
  keyTest?(): { ok: boolean } | null;
  /**
   * Supabase's authenticator-app factors, when a test set window.__avalaTwoStep (overnight plan of 11 December 2026,
   * block 1): the one code the made-up app shows now, and a code that has run out. The in-browser store keeps the
   * factors; nothing here is a real key.
   */
  twoStep?(): { code: string; expiredCode: string | null; qrCode: string; secret: string } | null;
}
/** The page's global for the two-step stand-in, apart from the others' line so pull requests that change it merge. */
interface PageGlobals { __avalaTwoStep?: { code?: string; expiredCode?: string } }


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

interface PageGlobals { __avalaStandIns?: StandInReplies; __avalaStandInLog?: StandInCall[]; /** Each call's task and the sources its segments are labelled with (#383). */ __avalaStandInSent?: { task: string; sentFrom: string[]; text?: string }[]; __avalaKeyTrouble?: { at: string; kind: 'refused' | 'no_credit'; workedAgainAt?: string }; __avalaAllowance?: { source?: string; budget?: number | null; used?: number | null }; __avalaKeyTest?: { ok?: boolean } }

/** The stand-in when the test gave replies before the page loaded; otherwise undefined, and the store has no AI as before. */
export function standInFromPage(): StandIn | undefined {
  const page = globalThis as unknown as PageGlobals;
  const replies = page.__avalaStandIns;
  if (!replies || typeof replies !== 'object') return undefined;
  const log: StandInCall[] = (page.__avalaStandInLog = []);
  const sent: { task: string; sentFrom: string[]; text?: string }[] = (page.__avalaStandInSent = []);
  const used: Record<string, number> = {};
  return {
    allowance() {
      const a = page.__avalaAllowance;
      if (!a || typeof a !== 'object') return null;
      const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
      return { source: a.source === 'workspace' ? 'workspace' : 'platform', budget: n(a.budget), used: n(a.used) };
    },
    twoStep() {
      const t = page.__avalaTwoStep;
      // A made-up picture and key: there is no real app to scan with here.
      return t && typeof t.code === 'string'
        ? { code: t.code, expiredCode: typeof t.expiredCode === 'string' ? t.expiredCode : null, qrCode: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>', secret: 'MADE-UP KEY FOR BROWSER TESTS' }
        : null;
    },
    keyTest() {
      const t = page.__avalaKeyTest;
      return t && typeof t === 'object' ? { ok: t.ok === true } : null;
    },
    keyTrouble() {
      const t = page.__avalaKeyTrouble;
      return t && typeof t.at === 'string'
        ? { at: t.at, kind: t.kind === 'no_credit' ? 'no_credit' : 'refused', workedAgainAt: typeof t.workedAgainAt === 'string' ? t.workedAgainAt : null }
        : null;
    },
    run(task, segments) {
      const why = standInRefusal(replies, task, segments);
      const said = task === 'discoveryQuestions' ? { said: segments.filter(x => x.id.startsWith('n:')).map(x => x.text) } : {};
      // What the server's rule on a person's own words reads of this call (#383): the sources its segments are labelled with.
      // For Ask Avala's tasks, also every word the call carried, so a test can read that nothing of another workspace
      // went with it (the organization's journey, 12 December 2026).
      const text = /^ask(Process|Workspace|Board)$/.test(task) ? { text: segments.map(x => x.text).join('\n') } : {};
      sent.push({ task, sentFrom: [...new Set(segments.map(x => x.sourceId).filter((x): x is string => typeof x === 'string' && x.length > 0))], ...text });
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
 * The browser tests' stand-in for Supabase's company sign-in (single sign-on with SAML; migration company_sign_in),
 * as #421 stood in its two-step calls. A test gives it before the page loads:
 *
 *   await page.addInitScript(c => { (window as any).__avalaCompanySignIn = c; }, { domains: ['acme-made-up.test'], required: true });
 *
 * The in-browser store then treats every organization as having company sign-in for those domains: "Sign in with
 * your company account" signs in with a work email on one of them (and refuses another domain, or every address with
 * `refuse`), the workspaces of a required one are out of reach from a password sign-in, and `people` adds members
 * with how each signs in and whether their company account exists. Test build only, as the AI stand-in.
 */
export interface CompanySignInStandIn {
  domains: string[];
  required: boolean;
  secondStep: boolean;
  refuse: boolean;
  people: { name: string; email: string; signIn: 'company' | 'password' | 'google' | 'microsoft'; companyAccount: boolean }[];
}
interface CompanyGlobals { __avalaCompanySignIn?: Partial<CompanySignInStandIn> }
export function companySignInFromPage(): CompanySignInStandIn | undefined {
  const c = (globalThis as unknown as CompanyGlobals).__avalaCompanySignIn;
  if (!c || typeof c !== 'object' || !Array.isArray(c.domains)) return undefined;
  return {
    domains: c.domains.filter((d): d is string => typeof d === 'string').map(d => d.toLowerCase()),
    required: c.required === true, secondStep: c.secondStep === true, refuse: c.refuse === true,
    people: Array.isArray(c.people) ? c.people.filter(p => p && typeof p.email === 'string').map(p => ({
      name: String(p.name ?? p.email), email: p.email.toLowerCase(),
      signIn: (['company', 'password', 'google', 'microsoft'] as const).includes(p.signIn) ? p.signIn : 'password',
      companyAccount: p.companyAccount === true,
    })) : [],
  };
}
