import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  OUR_CODES, logReason, ourCode,
  NOT_OURS, UNEXPECTED, answerCode, answerToReport, errorKind, errorPlace, monitorSend, serverErrorEvent, serverReporter,
  watchServer, type ServerWatchIo,
} from './serverErrors.ts';

const DSN = 'https://abc123def456@o1.ingest.de.sentry.io/4500000000000001';

/** An error that carries a person's text in its message, as a real one can. */
function personalError(): Error {
  const e = new TypeError('Cannot read "Priya Sharma, +91 98765 43210, invoice INV-77" of undefined');
  e.stack = [
    'TypeError: Cannot read "Priya Sharma, +91 98765 43210, invoice INV-77" of undefined',
    '    at ext:core/01_core.js:12:9',
    '    at file:///tmp/user_fn_x_1/source/domain/ai/gateway.ts:120:15',
    '    at file:///tmp/user_fn_x_1/source/supabase/functions/journey-ai/index.ts:300:7',
  ].join('\n');
  return e;
}

test('the kind is the class name only; a name that does not read as one is "Unknown"', () => {
  assert.equal(errorKind(personalError()), 'TypeError');
  class ModelOpError extends Error { constructor(m: string) { super(m); this.name = 'ModelOpError'; } }
  assert.equal(errorKind(new ModelOpError('step "Pay Acme Ltd" missing')), 'ModelOpError');
  assert.equal(errorKind({ name: 'Bad<script>Name' }), 'Unknown');
  // Review of 10 December 2026, finding 2: a name holding a person's name, a card number and a key.
  const carried = new Error('x');
  carried.name = 'Bad Asha Rao 4111111111111111 sk_live_abc123';
  assert.equal(errorKind(carried), 'Error', 'the name is refused; the constructor\'s class name is sent');
  assert.equal(errorKind({ name: 'BadAshaRao4111111111111111skliveabc123' }), 'Unknown');
  assert.equal(errorKind({ name: 'AshaRaoError' }), 'AshaRaoError', 'a class-shaped name is still a name: kept short, it carries no more than a class name could');
  assert.equal(errorKind({ name: 'NotFound' }), 'NotFound');
  assert.equal(errorKind({ name: 'RangeException' }), 'RangeException');
  assert.equal(errorKind({}), 'Unknown');
  assert.equal(errorKind('a thrown string with a name in it'), 'ThrownString');
  assert.equal(errorKind(null), 'Unknown');
});

test('the place is the first frame in our code, from the repository root, with its line; nothing else of the stack', () => {
  assert.equal(errorPlace(personalError()), 'domain/ai/gateway.ts:120');
  const lib = new Error('x');
  lib.stack = 'Error: x\n    at https://esm.sh/some-lib@1/index.js:3:4\n    at ext:core/01_core.js:1:1';
  assert.equal(errorPlace(lib), null, 'no frame of ours');
  assert.equal(errorPlace({}), null);
});

test("an event holds the function, how, kind, place and status, and never the error's message, a person or a workspace", () => {
  const e = personalError();
  const ev = serverErrorEvent({ fn: 'journey-ai', how: 'threw', kind: errorKind(e), place: errorPlace(e), status: 500 }, new Date('2026-12-10T00:00:00Z'), 'a'.repeat(32));
  const text = JSON.stringify(ev);
  for (const leak of ['Priya', '98765', 'INV-77', 'Cannot read', 'undefined', 'user_fn', 'tmp', 'workspace', 'user', 'request']) {
    assert.ok(!text.includes(leak), `the event must not hold "${leak}"`);
  }
  assert.equal((ev.message as { formatted: string }).formatted, 'journey-ai: unexpected TypeError at domain/ai/gateway.ts:120');
  assert.deepEqual(ev.tags, { watch: 'server-error', fn: 'journey-ai', how: 'threw', kind: 'TypeError', status: '500', place: 'domain/ai/gateway.ts:120' });
  assert.deepEqual(ev.fingerprint, ['server-error', 'journey-ai', 'threw', 'TypeError', 'domain/ai/gateway.ts:120']);
});

test('an event built from words that are not a kind or a place keeps only what is safe', () => {
  const ev = serverErrorEvent({ fn: 'journey-ai', how: 'answered', kind: 'NOT CONFIGURED; Priya', place: 'C:\\Users\\Priya\\x.ts', status: 500 }, new Date(0), 'b'.repeat(32));
  const text = JSON.stringify(ev);
  assert.ok(!text.includes('Users'));
  assert.equal((ev.tags as Record<string, string>).kind, 'NOTCONFIGUREDPriya'.slice(0, 40));
  assert.equal((ev.tags as Record<string, string>).place, undefined, 'a place that is not "path:line" is dropped');
});

test('our own code in an answer is read; the provider\'s trouble is not ours to report', () => {
  assert.equal(answerCode({ ok: false, error: { code: 'BUDGET_UNAVAILABLE', message: 'x' } }), 'BUDGET_UNAVAILABLE');
  assert.equal(answerCode({ ok: true }), null);
  assert.equal(answerCode('text'), null);
  assert.equal(answerToReport(500, 'BUDGET_UNAVAILABLE'), true);
  assert.equal(answerToReport(503, 'EMAIL_NOT_CONFIGURED'), true);
  assert.equal(answerToReport(500, null), true);
  for (const c of NOT_OURS) assert.equal(answerToReport(502, c), false, c);
  assert.equal(answerToReport(429, 'RATE_LIMITED'), false, 'below 500 is never reported');
  assert.equal(answerToReport(404, 'NOT_FOUND'), false);
});

function io(over: Partial<ServerWatchIo> = {}) {
  const sent: string[] = [], logs: string[] = [];
  let t = Date.parse('2026-12-10T00:00:00Z');
  const base: ServerWatchIo = {
    dsn: DSN,
    now: () => new Date(t),
    newId: () => 'c'.repeat(32),
    send: async req => { sent.push(req.body); return 200; },
    log: l => { logs.push(l); },
  };
  return { io: { ...base, ...over }, sent, logs, later: (ms: number) => { t += ms; } };
}

test('a reporter sends once per kind and place per hour in a running copy, and again after the hour', async () => {
  const w = io();
  const report = serverReporter(w.io);
  const e = { fn: 'journey-ai', how: 'threw' as const, kind: 'TypeError', place: 'domain/a.ts:1', status: 500 };
  assert.equal(await report(e), 'sent');
  assert.equal(await report(e), 'not_due');
  assert.equal(await report({ ...e, place: 'domain/b.ts:2' }), 'sent', 'another place is another key');
  w.later(60 * 60 * 1000);
  assert.equal(await report(e), 'sent');
  assert.equal(w.sent.length, 3);
});

test('without SENTRY_DSN nothing is sent: one log line, at the same pace', async () => {
  const w = io({ dsn: '' });
  const report = serverReporter(w.io);
  const e = { fn: 'journey-invite', how: 'threw' as const, kind: 'TypeError', place: null, status: 500 };
  assert.equal(await report(e), 'no_dsn');
  assert.equal(await report(e), 'not_due');
  assert.deepEqual(w.logs, ['server watch: journey-invite threw TypeError; the error monitor is not set up (SENTRY_DSN)']);
  assert.equal(w.sent.length, 0);
});

test('a failed send never throws, and its log line holds no error text', async () => {
  const w = io({ send: async () => { throw personalError(); } });
  assert.equal(await serverReporter(w.io)({ fn: 'journey-ai', how: 'threw', kind: 'TypeError', place: null, status: 500 }), 'send_failed');
  assert.deepEqual(w.logs, ['server watch: could not report (TypeError)']);
});

test('the wrapper: a throw is reported and answered 500 with plain words, never the error\'s text', async () => {
  const w = io();
  const handler = watchServer('journey-ai', w.io)(async () => { throw personalError(); });
  const res = await handler(new Request('https://x/'));
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { ok: false, error: UNEXPECTED });
  assert.equal(w.sent.length, 1);
  const payload = w.sent[0].split('\n')[2];
  assert.ok(!payload.includes('Priya'));
  assert.match(payload, /journey-ai: unexpected TypeError at domain\/ai\/gateway\.ts:120/);
  assert.ok(w.logs.every(l => !l.includes('Priya')), 'the log line keeps no text of the error either');
});

test('the wrapper: our own 500 is reported and passed on untouched; the provider\'s 502 and a 4xx are not reported', async () => {
  const body = JSON.stringify({ ok: false, error: { code: 'BUDGET_UNAVAILABLE', message: 'Try again.' } });
  const w = io();
  const ours = await watchServer('journey-ai', w.io)(async () => new Response(body, { status: 500 }))(new Request('https://x/'));
  assert.equal(ours.status, 500);
  assert.equal(await ours.text(), body, 'the caller gets the answer as it was');
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0], /journey-ai: answered 500 BUDGET_UNAVAILABLE/);

  const p = io();
  await watchServer('journey-ai', p.io)(async () => new Response(JSON.stringify({ ok: false, error: { code: 'PROVIDER_ERROR' } }), { status: 502 }))(new Request('https://x/'));
  await watchServer('journey-ai', p.io)(async () => new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHENTICATED' } }), { status: 401 }))(new Request('https://x/'));
  await watchServer('journey-ai', p.io)(async () => new Response('ok', { status: 200 }))(new Request('https://x/'));
  assert.equal(p.sent.length, 0);
});

test('the wrapper: a 500 whose body is not ours is reported as NO_CODE', async () => {
  const w = io();
  await watchServer('journey-notify', w.io)(async () => new Response('plain', { status: 500 }))(new Request('https://x/'));
  assert.match(w.sent[0], /journey-notify: answered 500 NO_CODE/);
});

test('a monitor that never answers holds the person\'s answer up for about 3 seconds at most', { timeout: 6_000 }, async () => {
  const w = io({ send: () => new Promise<number>(() => {}) });
  const handler = watchServer('journey-ai', w.io)(async () => { throw personalError(); });
  const started = Date.now();
  const res = await handler(new Request('https://x/'));
  const took = Date.now() - started;
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { ok: false, error: UNEXPECTED });
  assert.ok(took >= 2_900 && took < 4_000, `took ${took} ms`);
  assert.ok(w.logs.includes('server watch: could not report (no answer within 3 s)'), w.logs.join(' / '));
});

test('monitorSend posts the envelope and reads nothing back', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response('ignored', { status: 200 }); }) as unknown as typeof fetch;
  const status = await monitorSend(f)({ url: 'https://o1.ingest.de.sentry.io/api/1/envelope/', headers: { a: 'b' }, body: 'x' });
  assert.equal(status, 200);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'error');
});

// Security read S3 (overnight plan of 10 December 2026, block 3): a function's log line names the failure by our
// code, or its kind and place, and never carries the message's text.
test('a log line keeps the code and the place, never the text', () => {
  const provider = new Error('Invalid request: the input "Asha Rao, card 4111 1111 1111 1111" is too long');
  assert.equal(logReason(provider).split(' at ')[0], 'Error');
  assert.ok(!logReason(provider).includes('Asha'));
  // A code of ours at the start is kept; what follows it is not.
  assert.equal(logReason(new Error('TIMEOUT: the provider took 120 s on "the supplier Kaveri"')).split(' at ')[0], 'TIMEOUT');
  assert.equal(logReason(new Error('WORKSPACE_KEY_MISSING: Add the key in Settings')).split(' at ')[0], 'WORKSPACE_KEY_MISSING');
  assert.equal(logReason(new Error('NO_STEPS')).split(' at ')[0], 'NO_STEPS');
  // A capitalised word that is not one of our codes is not taken for one.
  assert.equal(logReason(new Error('Asha Rao sent this')).split(' at ')[0], 'Error');
  assert.equal(logReason(new Error('OK then')).split(' at ')[0], 'Error');
  // The database's words, thrown as a string or an object without a class, are not kept.
  assert.equal(logReason('duplicate key value violates unique constraint "x"'), 'ThrownString');
  assert.equal(logReason({ message: 'permission denied for table processes' }), 'Unknown');
  // A typed error keeps its class name, and the place is ours only.
  const typed = new TypeError('Cannot read properties of undefined (reading "name")');
  typed.stack = 'TypeError: Cannot read properties\n    at f (file:///repo/node_modules/x/index.js:1:1)\n    at g (file:///repo/supabase/functions/journey-ai/index.ts:312:9)';
  assert.equal(logReason(typed), 'TypeError at supabase/functions/journey-ai/index.ts:312');
  assert.ok(!logReason(typed).includes('Cannot read'));
});

// The review of 11 December 2026: a word in capitals is a code only when it is one of ours (OUR_CODES).
test('a word in capitals at the start is logged only when it is one of our codes', () => {
  const first = (e: unknown) => logReason(e).split(' at ')[0];
  // A person's words, or a provider's own code, written in capitals: never logged.
  assert.equal(first(new Error('ASHA RAO PAID 4,200 TO KAVERI SUPPLIES')), 'Error');
  assert.equal(first(new Error('ASHA: the invoice is late')), 'Error');
  assert.equal(first(new Error('INVALID_ARGUMENT: "Asha Rao" is not allowed')), 'Error');
  assert.equal(first(new Error('PAYMENT_DUE_FOR_ASHA_RAO')), 'Error');
  // Ours, at the start of the message or as the error's own code.
  assert.equal(first(new Error('EDIT_CONFLICT: the draft is at edit 4, not 3')), 'EDIT_CONFLICT');
  assert.equal(first(Object.assign(new Error('merge_flow: the answer was cut off at "Asha"'), { code: 'TRUNCATED' })), 'TRUNCATED');
  assert.equal(first(Object.assign(new Error('Asha Rao'), { code: 'ASHA' })), 'Error', 'a code that is not ours is not kept either');
  assert.equal(ourCode('TIMEOUT'), 'TIMEOUT');
  assert.equal(ourCode('TIMEOUTS happened'), null);
});

test('the list of our codes holds every code the database raises and every failure code of a reading', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const raised = new Set<string>();
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql'))) {
    for (const m of readFileSync(new URL(file, dir), 'utf8').matchAll(/raise exception '([A-Z][A-Z0-9_]{2,})\b/g)) raised.add(m[1]);
  }
  assert.ok(raised.size >= 20, `read the migrations (${raised.size} codes)`);
  assert.deepEqual([...raised].filter(c => !OUR_CODES.has(c)), [], 'a code a migration raises is missing from OUR_CODES');
  const failure = readFileSync(new URL('../extract/failure.ts', import.meta.url), 'utf8');
  const kinds = failure.slice(failure.indexOf('export type FailureCode'), failure.indexOf(';', failure.indexOf('export type FailureCode')));
  const codes = [...kinds.matchAll(/'([A-Z_]+)'/g)].map(m => m[1]);
  assert.ok(codes.length >= 10, 'read FailureCode');
  assert.deepEqual(codes.filter(c => !OUR_CODES.has(c)), [], 'a reading\'s failure code is missing from OUR_CODES');
});
