// The call's storage and its AI calls (package C, C3b; plan `claude/package-c-c3-plan-28-nov.md`). A running call
// is kept on this device only, under `avala:call:{process}` (domain/meeting/kept.ts): nothing goes to the server
// before Save. A reading is the two existing tasks, `answerFromNotes` and `discoveryQuestions`, through journey-ai
// (store.runAiTask); the end reading is `discoveryQuestions` on the notes no reading has read, then `answerFromNotes`
// on every open question. What each call costs is counted
// against the call's cap from the usage the server reports.
import { answerFromNotes } from '../../domain/questions/notes.ts';
import { discoveryQuestions } from '../../domain/discovery/notice.ts';
import { CALL_KEY_PREFIX, callKey, mergeCalls, notesFile, notesFileName, readCall, type CallState } from '../../domain/meeting/kept.ts';
import { applyEnd, applyEndNotice, applyReading, endKeys, prepareEnd, prepareEndNotice, prepareReading, type CallResult, type PrepContext } from '../../domain/meeting/panel.ts';
import type { Readings } from '../../domain/meeting/panel.ts';
import { hasNotes, signOutQuestion, withTyped } from '../../domain/meeting/signOut.ts';
import { KEPT_FROM_AI } from '../../domain/ai/keepFromAi.ts';
import { aiDownLine, aiDownWords } from '../../domain/meeting/readFailures.ts';
import { applyTranscript, prepareTranscript } from '../../domain/meeting/transcript.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { StoreError, type JourneyStore } from '../store/types.ts';

/** The call kept on this device for a process, or null (none, or one that cannot be read). */
export function loadCall(processId: string): CallState | null {
  try { const raw = localStorage.getItem(callKey(processId)); return raw ? readCall(JSON.parse(raw), processId) : null; }
  catch { return null; }
}

/** Keeps the call on this device; another tab's newer copy is merged in, never overwritten. False when the browser cannot keep it. */
export function keepCall(s: CallState): boolean {
  try {
    const raw = localStorage.getItem(callKey(s.processId));
    const theirs = raw ? readCall(JSON.parse(raw), s.processId) : null;
    const next = theirs && theirs.changedAt > s.changedAt ? mergeCalls(s, theirs) : s;
    localStorage.setItem(callKey(s.processId), JSON.stringify(next));
    return true;
  } catch { return false; }
}

/**
 * This tab's call joined with another tab's newer copy kept on this device (a call open in two tabs): the same call
 * when there is none. Read before End and before Save, so the notes typed in the other tab are read and saved too
 * (overnight plan, round 2: until then they were kept on the device but this tab's End and Save used its own copy).
 */
export function withOtherTab(s: CallState): CallState {
  try {
    const raw = localStorage.getItem(callKey(s.processId));
    const theirs = raw ? readCall(JSON.parse(raw), s.processId) : null;
    return theirs && theirs.startedAt === s.startedAt && Date.parse(theirs.changedAt) > Date.parse(s.changedAt) ? mergeCalls(s, theirs) : s;
  } catch { return s; }
}

/** Calls `on` with another tab's copy of the call whenever that tab keeps it; returns the stop. */
export function followOtherTab(processId: string, on: (theirs: CallState) => void): () => void {
  const key = callKey(processId);
  const f = (e: StorageEvent) => {
    if (e.key !== key || !e.newValue) return;
    try { const t = readCall(JSON.parse(e.newValue), processId); if (t) on(t); } catch { /* not a call this page can read */ }
  };
  window.addEventListener('storage', f);
  return () => window.removeEventListener('storage', f);
}

/** Removes the call from this device: after Save, on Discard, and at sign-out. */
export function forgetCall(processId: string): void {
  try { localStorage.removeItem(callKey(processId)); } catch { /* nothing to remove */ }
}

/** Every call kept on this device: how many, and those that can be read. */
function keptCalls(): { calls: CallState[]; kept: number } {
  const calls: CallState[] = [];
  let kept = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(CALL_KEY_PREFIX)) continue;
      kept++;
      try { const s = readCall(JSON.parse(localStorage.getItem(k) ?? 'null'), k.slice(CALL_KEY_PREFIX.length)); if (s) calls.push(s); } catch { /* kept, and not one this page can read */ }
    }
  } catch { /* none can be read */ }
  return { calls, kept };
}

/** The question before signing out while a call is kept on this device: what goes, and whether it has notes to download; null when none is kept. */
export function askBeforeSignOut(): { line: string; download: boolean } | null {
  const { calls, kept } = keptCalls();
  return signOutQuestion(calls, kept);
}

/** Downloads the notes of every call kept on this device that has some, the words still in its notes box with them: before signing out. */
export function downloadKeptCalls(): void {
  for (const s of keptCalls().calls.filter(hasNotes).map(withTyped)) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([notesFile(s)], { type: 'text/plain;charset=utf-8' }));
    a.download = notesFileName('Call', s);
    a.click();
    URL.revokeObjectURL(a.href);
  }
}

/** What a failed call says about readings for the rest of the call: the month's allowance used up stops them. */
export function readingsAfter(e: unknown): Readings | null {
  if (e instanceof StoreError && e.code === KEPT_FROM_AI) return 'kept'; // switched on during the call: no more readings
  return e instanceof StoreError && e.code === 'BUDGET_EXCEEDED' ? 'allowance' : null;
}

/** The server's own sentence for the minute limit, when that is why a call was refused. */
/** The panel's line when a reading failed because the AI is unavailable (a key refused or out of credit, none set up); else null. */
export const aiDownAfter = (e: unknown): string | null => (e instanceof StoreError ? aiDownLine(e.code, e.message) : null);
/** The usual words alone, for the review after the end reading failed because the AI is unavailable. */
export const aiDownWordsAfter = (e: unknown): string | null => (e instanceof StoreError ? aiDownWords(e.code, e.message) : null);

export const minuteLimitLine = (e: unknown): string | null => (e instanceof StoreError && e.code === 'RATE_LIMITED' ? e.message : null);

async function run(store: JourneyStore, workspaceId: string, task: string, segments: unknown[], onError: (e: unknown) => void): Promise<CallResult> {
  try {
    const r = await store.runAiTask(workspaceId, task, segments as never);
    return { data: r.data, usage: r.usage ?? null };
  } catch (e) { onError(e); return 'failed'; }
}

/** One reading: the two calls sent together, applied to the call as it stands when they come back. */
export async function runReading(store: JourneyStore, workspaceId: string, s: CallState, ctx: PrepContext & { at: () => string }, onError: (e: unknown) => void): Promise<(latest: CallState) => CallState> {
  const prep = prepareReading(s, ctx);
  const [answers, notice] = await Promise.all([
    prep.answers ? run(store, workspaceId, answerFromNotes.id, prep.answers.segments, onError) : Promise.resolve(null),
    prep.notice ? run(store, workspaceId, discoveryQuestions.id, prep.notice.segments, onError) : Promise.resolve(null),
  ]);
  return latest => applyReading(latest, prep, { answers, notice }, { model: ctx.model, at: ctx.at(), asked: ctx.asked, list: ctx.list });
}

/**
 * The end reading: first, when some notes no reading has read, one noticing call on those (`prepareEndNotice`); then
 * every open question against all the notes, at most two calls, within the cap's last share. `noticeFailed` says the
 * noticing call failed, so the review can say so.
 */
export async function runEnd(store: JourneyStore, workspaceId: string, s: CallState, ctx: { model: ProcessModel; list: PrepContext['list']; triage: PrepContext['triage']; asked?: readonly string[]; timeZone?: string; at: string }, onError: (e: unknown) => void): Promise<{ call: CallState; total: number; read: number; noticeFailed: boolean; /** How many of the end's answer calls failed, of how many. */ endFailed: { failed: number; of: number }; /** The questions it read, by key. */ keys: string[] }> {
  let call = s;
  let noticeFailed = false;
  const notice = prepareEndNotice(call, ctx);
  if (notice) {
    const r = await run(store, workspaceId, discoveryQuestions.id, notice.notice.segments, onError);
    noticeFailed = r === 'failed';
    call = applyEndNotice(call, notice, r, ctx);
  }
  const prep = prepareEnd(call, ctx);
  const results: CallResult[] = [];
  for (const b of prep.batches) results.push(await run(store, workspaceId, answerFromNotes.id, b.segments, onError));
  const endFailed = { failed: results.filter(r => r === 'failed').length, of: results.length };
  return { call: applyEnd(call, prep, results, { model: ctx.model, at: ctx.at }), total: prep.total, read: prep.read, noticeFailed, endFailed, keys: endKeys(prep) };
}

/**
 * "Read the other N" (readiness plan 5.4): the next at most 60 questions the end reading did not read, against all the
 * notes, within the call's cap; the call keeps the time it ended. No noticing call: the end already noticed.
 */
export async function runRest(store: JourneyStore, workspaceId: string, s: CallState, ctx: { model: ProcessModel; list: PrepContext['list']; triage: PrepContext['triage']; at: string }, skip: ReadonlySet<string>, onError: (e: unknown) => void): Promise<{ call: CallState; read: number; left: number; endFailed: { failed: number; of: number }; keys: string[] }> {
  const prep = prepareEnd(s, ctx, skip);
  const results: CallResult[] = [];
  for (const b of prep.batches) results.push(await run(store, workspaceId, answerFromNotes.id, b.segments, onError));
  const call = { ...applyEnd(s, prep, results, { model: ctx.model, at: ctx.at }), endedAt: s.endedAt ?? ctx.at };
  return { call, read: prep.read, left: prep.total - prep.read, endFailed: { failed: results.filter(r => r === 'failed').length, of: results.length }, keys: endKeys(prep) };
}

/**
 * The meeting's transcript read against the questions (block 1 of 12 to 13 December 2026): the questions asked in the
 * call, then the other open ones, at most 60 a press, one request of 30 at a time with the whole transcript, through
 * the existing `answerFromNotes`. Null when there is nothing left to read. `failed` counts the requests that failed.
 */
export async function runTranscript(store: JourneyStore, workspaceId: string, s: CallState, ctx: { model: ProcessModel; list: PrepContext['list']; triage: PrepContext['triage']; at: string }, onError: (e: unknown) => void): Promise<{ call: CallState; read: number; /** The questions this press set out to read. */ asked: number; total: number; failed: { failed: number; of: number } } | null> {
  const prep = prepareTranscript(s, ctx);
  if (!prep) return null;
  const results: CallResult[] = [];
  for (const b of prep.batches) {
    const r = await run(store, workspaceId, answerFromNotes.id, b.segments, onError);
    results.push(r);
    // A failed request stops the press: the next would most likely fail the same way (as "Answer several" does).
    if (r === 'failed') break;
  }
  const read = prep.batches.slice(0, results.length).filter((_, i) => results[i] !== 'failed').reduce((n, b) => n + b.items.length, 0);
  return { call: applyTranscript(s, prep, results, ctx), read, asked: prep.read, total: prep.total, failed: { failed: results.filter(r => r === 'failed').length, of: results.length } };
}
