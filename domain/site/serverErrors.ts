// Every server function tells the error monitor about an unexpected error (overnight plan, round 2, item 1;
// advised in claude/platform-watch-plan-10-dec.md). Before this, a function's errors were only in the Supabase
// logs, so nobody knew. What leaves: the function, the error's kind (its class name, or the function's own
// code for an answer of 500 and above), its place in our code (file and line), and the HTTP status. Never the
// error's message, the request, a person, a workspace or a key: an error's message can quote a person's text.
//
// Pure: the sending and the clock are passed in (`ServerWatchIo`), so each function adds one import and one
// call. Nothing is sent until the server's secret SENTRY_DSN is set. At most once per kind and place per hour
// in each running copy of a function (an edge function's copies come and go, so it is "at most", not "exactly").

import { parseDsn, sentryEnvelope, sentryRequest } from '../ai/watch.ts';
import { TookTooLong, withinTime } from './withinTime.ts';

/**
 * Codes that are the AI provider's trouble, not ours: the provider refused, timed out, or the key is out of
 * credit. The platform key's trouble has its own watch (domain/ai/watch.ts), and a workspace's own key is the
 * customer's; reporting these too would only repeat them.
 */
export const NOT_OURS = new Set([
  'PROVIDER_ERROR', 'PROVIDER_LIMIT', 'PROVIDER_AUTH', 'PROVIDER_TIMEOUT', 'MODEL_UNAVAILABLE',
  'KEY_REFUSED', 'KEY_NO_CREDIT', 'PLATFORM_UNAVAILABLE',
]);

/** What a caller gets when the function threw: plain words, no detail. */
export const UNEXPECTED = { code: 'UNEXPECTED', message: 'Something went wrong. Try again in a minute.' };

const word = (s: unknown, max: number) => String(s ?? '').replace(/[^A-Za-z0-9_]/g, '').slice(0, max);

/**
 * Class names the runtime and our own code throw that do not end in "Error" or "Exception": Deno's own
 * (`Deno.errors.*`) and ours. Any other name is sent only when it reads as a class name.
 */
export const KNOWN_KINDS = new Set([
  'NotFound', 'PermissionDenied', 'ConnectionRefused', 'ConnectionReset', 'ConnectionAborted', 'NotConnected', 'AddrInUse',
  'AddrNotAvailable', 'BrokenPipe', 'AlreadyExists', 'InvalidData', 'TimedOut', 'Interrupted', 'WriteZero', 'UnexpectedEof',
  'BadResource', 'Http', 'Busy', 'NotSupported', 'TookTooLong',
]);
/** A class name: a capital, then letters and digits, ending in "Error" or "Exception", at most 40 characters. */
const CLASS_NAME = /^(?:[A-Z][A-Za-z0-9]{0,30})?(?:Error|Exception)$/;
const kindOf = (n: unknown): string | null => (typeof n === 'string' && (CLASS_NAME.test(n) || KNOWN_KINDS.has(n)) ? n : null);

/**
 * The error's kind: its class name only (TypeError, ModelOpError …). A `name` that does not read as a class name
 * (it could hold a person's text: review of 10 December 2026, finding 2) is not sent; then the constructor's
 * name, by the same rule; otherwise "Unknown".
 */
export function errorKind(e: unknown): string {
  if (e && typeof e === 'object') {
    const n = kindOf((e as { name?: unknown }).name);
    if (n) return n;
    const c = kindOf((e as { constructor?: { name?: unknown } }).constructor?.name);
    if (c) return c;
    return 'Unknown';
  }
  return typeof e === 'string' ? 'ThrownString' : 'Unknown';
}

/**
 * Every code our own code puts at the start of a failure's message, or on an error as its `code`: the server
 * functions' and the AI gateway's, a reading's failure codes (FailureCode in domain/extract/failure.ts), the ones
 * the domain's rules throw, and those the database's functions raise (supabase/migrations). A word in capitals that
 * is not here is not ours ("ASHA RAO PAID …", a provider's own code) and is never logged. serverErrors.test.ts holds
 * this list to the migrations and to FailureCode, so a new code there fails the test until it is added here.
 */
export const OUR_CODES: ReadonlySet<string> = new Set([
  // The server functions and the AI gateway.
  'AI_NOT_AVAILABLE', 'AI_SETTINGS_UNAVAILABLE', 'ALREADY_STARTED', 'BAD_REQUEST', 'BUDGET_EXCEEDED', 'BUDGET_UNAVAILABLE',
  'EMAIL_FAILED', 'EMAIL_NOT_CONFIGURED', 'ENDPOINT_NOT_ALLOWED', 'INVALID_FILES', 'INVALID_REQUEST', 'INVALID_RESULT',
  'LIMIT_UNAVAILABLE', 'METHOD_NOT_ALLOWED', 'MODEL_UNAVAILABLE', 'NOT_A_NEW_CHECK', 'NOT_CONFIGURED', 'NOT_STORED',
  'NOT_SUPPORTED', 'NOT_SUPPORTED_BY_PROVIDER', 'NO_INVITATION', 'OFFERED_MEANWHILE', 'PROVIDER_AUTH', 'PROVIDER_LIMIT',
  'RATE_LIMITED', 'RATE_LIMIT_UNAVAILABLE', 'READINGS_PER_HOUR', 'READING_IN_PROGRESS', 'SOURCE_NOT_FOUND',
  'START_UNAVAILABLE', 'TEST_LIMIT', 'TOO_LARGE', 'TOO_MANY_INVITES', 'UNKNOWN_TASK', 'WORKSPACE_KEY_MISSING',
  'WORKSPACE_NOT_FOUND',
  // A reading's failure codes (FailureCode).
  'TRUNCATED', 'TIMEOUT', 'UNREACHABLE', 'PROVIDER_ERROR', 'REFUSED', 'INVALID_OUTPUT', 'SETUP', 'STOPPED', 'NO_STEPS',
  'OTHER', 'KEY_REFUSED', 'KEY_NO_CREDIT',
  // The domain's rules.
  'AMBIGUOUS_POSITION', 'BAD_APPROACH', 'BAD_INPUT', 'BAD_POSITION', 'BAD_PURPOSE', 'DUPLICATE', 'EMPTY', 'ID_TAKEN',
  'INVALID_INPUT', 'NAME_APPLICATION', 'NOT_EMPTY', 'NOT_TYPICAL', 'NO_REASON', 'STEPS_FIRST', 'UNSOURCED',
  // The database's functions.
  'ALREADY_KEPT', 'CHANGED_MEANWHILE', 'CODE_NEEDED', 'COMPANY_DOMAIN', 'CONFLICT', 'DOMAIN_TAKEN', 'DRAFT_EXISTS', 'EDIT_CONFLICT', 'FINISHED', 'FORBIDDEN', 'LAST_ADMIN',
  'LAST_DOMAIN', 'LEFT_BEHIND', 'MODEL_INVALID', 'NAME_INVALID', 'NAME_MISMATCH', 'NOTHING_SELECTED', 'NOTHING_TO_APPROVE', 'NOT_EDITABLE', 'NOT_FOUND', 'NOT_SELECTED',
  'NO_CHECKED_DOMAIN', 'NO_COMPANY_ACCOUNT', 'NO_COMPANY_SIGN_IN', 'OWN_ACCOUNT',
  'PATCH_INVALID', 'PATCH_PATH_NOT_FOUND', 'PATCH_TEST_FAILED', 'PATCH_TOO_LARGE', 'REASON_NOT_TAKEN', 'REASON_REQUIRED',
  'REASON_TOO_LONG', 'RELOAD_TO_APPROVE', 'TOO_MANY', 'VERSION_CONFLICT', 'VERSION_INVALID',
]);

/** The word in capitals at the start of a message ("TIMEOUT: …", "NO_STEPS …"); kept only when it is one of ours. */
const LEADING_WORD = /^([A-Z][A-Z0-9_]*)(?=[:\s(]|$)/;

/** Our code for an error: its own `code` when that is ours, else the word that starts its message when that is. */
export function ourCode(e: unknown): string | null {
  const own = e && typeof e === 'object' ? (e as { code?: unknown }).code : undefined;
  if (typeof own === 'string' && OUR_CODES.has(own)) return own;
  const message = e && typeof e === 'object' ? (e as { message?: unknown }).message : e;
  const word = typeof message === 'string' ? LEADING_WORD.exec(message.trim())?.[1] : undefined;
  return word && OUR_CODES.has(word) ? word : null;
}

/**
 * What a function's log line says about a failure (security read S3, overnight plan of 10 December 2026, block 3):
 * our own code for it when there is one (OUR_CODES: its `code`, or the word that starts its message), else its kind
 * and, when the stack has one of our frames, its place. Never the message's text, which can quote a provider's answer, the
 * database's words or what a person sent. Logs never show data (AGENTS.md).
 */
export function logReason(e: unknown): string {
  const code = ourCode(e);
  const kind = errorKind(e);
  const place = errorPlace(e);
  return [code ?? kind, place].filter(Boolean).join(' at ');
}

/**
 * The error's place: the first frame of its stack that is in our own code, as a path from the repository's
 * root and a line ("domain/ai/gateway.ts:120"). Frames of the runtime or a library are skipped; nothing else of
 * the stack leaves. Null when no frame is ours.
 */
export function errorPlace(e: unknown): string | null {
  const stack = e && typeof e === 'object' ? (e as { stack?: unknown }).stack : null;
  if (typeof stack !== 'string') return null;
  for (const line of stack.split('\n').slice(1)) {
    const m = /((?:supabase\/functions|domain|eval)\/[A-Za-z0-9_./-]+\.ts):(\d+)/.exec(line);
    if (m) return `${m[1].replace(/\.\.\//g, '')}:${m[2]}`;
  }
  return null;
}

/** One thing to report: thrown, or answered with a status of 500 and above and one of our own codes. */
export interface ServerError {
  fn: string;
  /** 'threw' when the handler threw; 'answered' when it answered 500 or above itself. */
  how: 'threw' | 'answered';
  /** The class name when thrown; the function's own code when answered. */
  kind: string;
  place: string | null;
  status: number;
}

/** The key the hourly limit counts by: the function, how, kind and place. */
export const errorKey = (e: ServerError) => [e.fn, e.how, e.kind, e.place ?? '-'].join('|');

export function serverErrorEvent(e: ServerError, at: Date, eventId: string, environment = 'production'): Record<string, unknown> {
  const fn = word(e.fn.replace(/-/g, '_'), 30).replace(/_/g, '-') || 'unknown';
  const kind = word(e.kind, 40) || 'Unknown';
  const place = e.place && /^[A-Za-z0-9_./-]+:\d+$/.test(e.place) ? e.place.slice(0, 120) : null;
  const status = Number(e.status) || 0;
  const title = e.how === 'threw'
    ? `${fn}: unexpected ${kind}${place ? ` at ${place}` : ''}`
    : `${fn}: answered ${status} ${kind}`;
  return {
    event_id: eventId,
    timestamp: at.getTime() / 1000,
    platform: 'javascript',
    level: 'error',
    logger: 'server-watch',
    environment: word(environment, 30) || 'production',
    message: { formatted: title },
    fingerprint: ['server-error', fn, e.how, kind, place ?? '-'],
    tags: { watch: 'server-error', fn, how: e.how, kind, status: String(status), ...(place ? { place } : {}) },
  };
}

export interface ServerWatchIo {
  /** The server's secret SENTRY_DSN ('' when not set). */
  dsn: string;
  environment?: string;
  now?: () => Date;
  newId?: () => string;
  send: (req: { url: string; headers: Record<string, string>; body: string }) => Promise<number>;
  /** How long a send may take (default `MONITOR_TIMEOUT_MS`, about 3 seconds); past it the person is answered anyway. */
  timeoutMs?: number;
  log: (line: string) => void;
}

const HOUR = 60 * 60 * 1000;
const randomId = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
};

/** A reporter for one running copy of a function: at most once per key per hour. Never throws. */
export function serverReporter(io: ServerWatchIo) {
  const last = new Map<string, number>();
  return async (e: ServerError): Promise<'sent' | 'not_due' | 'no_dsn' | 'send_failed'> => {
    try {
      const now = (io.now ?? (() => new Date()))();
      const key = errorKey(e), seen = last.get(key);
      if (seen !== undefined && now.getTime() - seen < HOUR) return 'not_due';
      last.set(key, now.getTime());
      const dsn = parseDsn(io.dsn);
      if (!dsn) { io.log(`server watch: ${e.fn} ${e.how} ${word(e.kind, 40)}; the error monitor is not set up (SENTRY_DSN)`); return 'no_dsn'; }
      const event = serverErrorEvent(e, now, (io.newId ?? randomId)(), io.environment || 'production');
      const status = await withinTime(io.send(sentryRequest(dsn, sentryEnvelope(dsn, event, now))), io.timeoutMs);
      if (status < 200 || status >= 300) { io.log(`server watch: the error monitor answered ${status}`); return 'send_failed'; }
      return 'sent';
    } catch (err) {
      io.log(`server watch: could not report (${err instanceof TookTooLong ? err.message : errorKind(err)})`);
      return 'send_failed';
    }
  };
}

/** Our own code in an answer `{ ok: false, error: { code } }`, cut to a word; null otherwise. */
export function answerCode(body: unknown): string | null {
  const code = body && typeof body === 'object' ? (body as { error?: { code?: unknown } }).error?.code : null;
  const w = word(code, 40);
  return w || null;
}

/** Whether an answer is ours to report: 500 and above, with a code that is not the provider's trouble. */
export function answerToReport(status: number, code: string | null): boolean {
  return status >= 500 && !(code && NOT_OURS.has(code));
}

/**
 * Wraps a function's handler. A throw is reported (kind and place) and answered 500 with plain words, where
 * before it reached Deno's own bare 500 with no CORS headers; an answer of 500 and above with one of our own
 * codes is reported (status and code) and passed on as it was. It goes inside withCors, so the 500 it makes still
 * gets the CORS headers: `Deno.serve(withCors(watchServer(fn, io)(handler), …))`.
 */
export function watchServer(fn: string, io: ServerWatchIo) {
  const report = serverReporter(io);
  return (handler: (req: Request) => Response | Promise<Response>) => async (req: Request): Promise<Response> => {
    let res: Response;
    try {
      res = await handler(req);
    } catch (e) {
      io.log(`${fn}: unexpected ${errorKind(e)}${errorPlace(e) ? ` at ${errorPlace(e)}` : ''}`);
      await report({ fn, how: 'threw', kind: errorKind(e), place: errorPlace(e), status: 500 });
      return new Response(JSON.stringify({ ok: false, error: UNEXPECTED }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
    if (res.status >= 500) {
      let code: string | null = null;
      try { code = answerCode(await res.clone().json()); } catch { code = null; }
      if (answerToReport(res.status, code)) await report({ fn, how: 'answered', kind: code ?? 'NO_CODE', place: null, status: res.status });
    }
    return res;
  };
}

/** The sending, from a fetch the function passes in. The answer's body is not read. */
export function monitorSend(f: typeof fetch): ServerWatchIo['send'] {
  return async req => {
    const r = await f(req.url, { method: 'POST', headers: req.headers, body: req.body, redirect: 'error' });
    try { await r.body?.cancel(); } catch { /* nothing to read */ }
    return r.status;
  };
}
