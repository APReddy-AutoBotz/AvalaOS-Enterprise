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

/** A code of ours at the start of a message: "TIMEOUT: …", "NO_STEPS …", "WORKSPACE_KEY_MISSING: …". */
const LEADING_CODE = /^([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[A-Z]{3,})(?=[:\s(]|$)/;

/**
 * What a function's log line says about a failure (security read S3, overnight plan of 10 December 2026, block 3):
 * the code our own code put at the start of the message when there is one, else the error's kind and, when the
 * stack has one of our frames, its place. Never the message's text, which can quote a provider's answer, the
 * database's words or what a person sent. Logs never show data (AGENTS.md).
 */
export function logReason(e: unknown): string {
  const message = e && typeof e === 'object' ? (e as { message?: unknown }).message : e;
  const code = typeof message === 'string' ? LEADING_CODE.exec(message.trim())?.[1] : undefined;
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
