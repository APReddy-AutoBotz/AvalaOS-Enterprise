import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RECOVERED_SHOWN_MS, WATCH_TITLE, parseDsn, platformRecoveredLine, platformTroubleEvent, recoveredStillShown,
  sentryEnvelope, sentryRequest, watchDue, watchHourStart, watchPlatformKey, type WatchIo,
} from './watch.ts';

// A made-up DSN of Sentry's shape; no real project.
const DSN = 'https://abc123def456@o1.ingest.de.sentry.io/4500000000000001';

test('a DSN is read into its envelope address and public key; anything else does nothing', () => {
  const d = parseDsn(DSN)!;
  assert.equal(d.publicKey, 'abc123def456');
  assert.equal(d.projectId, '4500000000000001');
  assert.equal(d.envelopeUrl, 'https://o1.ingest.de.sentry.io/api/4500000000000001/envelope/');
  assert.equal(d.dsn, DSN);
  for (const bad of ['', '   ', undefined, null, 'not a url', 'http://k@o1.ingest.sentry.io/1', 'https://o1.ingest.sentry.io/1', 'https://k:secret@o1.ingest.sentry.io/1', 'https://k@o1.ingest.sentry.io/abc']) {
    assert.equal(parseDsn(bad as string), null, String(bad));
  }
});

test('the clock hour, in UTC', () => {
  assert.equal(watchHourStart(new Date('2026-12-09T15:42:10.500Z')).toISOString(), '2026-12-09T15:00:00.000Z');
  assert.equal(watchHourStart(new Date('2026-12-09T16:00:00.000Z')).toISOString(), '2026-12-09T16:00:00.000Z');
});

test('once per kind per clock hour: an earlier trouble since the hour began stops it, one before does not', () => {
  const now = new Date('2026-12-09T15:42:00Z');
  assert.equal(watchDue(now, []), true);
  assert.equal(watchDue(now, ['2026-12-09T15:00:00Z']), false);
  assert.equal(watchDue(now, ['2026-12-09T15:41:59Z']), false);
  assert.equal(watchDue(now, ['2026-12-09T14:59:59Z']), true, 'the hour before does not count, so an outage is reported again each hour');
});

test('the event holds the kind, function, provider and status, and nothing of a person, a workspace or a key', () => {
  const e = platformTroubleEvent({ kind: 'no_credit', fn: 'journey-ai', provider: 'openai', status: 429 }, new Date('2026-12-09T15:42:00Z'), 'f'.repeat(32));
  assert.deepEqual(e.fingerprint, ['platform-ai-key', 'no_credit'], 'one issue per kind');
  assert.equal(e.level, 'error');
  assert.equal(e.environment, 'production');
  assert.equal((e.message as { formatted: string }).formatted, 'The platform AI key is out of credit or quota (journey-ai, openai, HTTP 429)');
  assert.deepEqual(e.tags, { watch: 'platform-ai-key', kind: 'no_credit', fn: 'journey-ai', provider: 'openai', status: '429', key_source: 'platform' });
  const text = JSON.stringify(e);
  for (const k of ['user', 'workspace', 'request', 'contexts', 'breadcrumbs', 'sk-', 'key=', 'Bearer']) assert.ok(!text.includes(k), k);
  assert.equal(WATCH_TITLE.refused, 'The platform AI key was refused');
});

test('a provider id is cut to safe characters: a provider\'s text cannot ride in on it', () => {
  const e = platformTroubleEvent({ kind: 'refused', fn: 'journey-extract', provider: 'openai <script>alert(1)</script> sk-live-123', status: 401 }, new Date(0), 'a'.repeat(32));
  const tags = e.tags as Record<string, string>;
  assert.match(tags.provider, /^[A-Za-z0-9._-]+$/);
  assert.ok(tags.provider.length <= 40);
});

test("the envelope is three lines in Sentry's shape, and the request carries the public key in Sentry's header", () => {
  const d = parseDsn(DSN)!;
  const at = new Date('2026-12-09T15:42:00Z');
  const event = platformTroubleEvent({ kind: 'refused', fn: 'journey-ai', provider: 'openai', status: 401 }, at, 'b'.repeat(32));
  const body = sentryEnvelope(d, event, at);
  const [head, item, payload] = body.split('\n').map(l => JSON.parse(l));
  assert.deepEqual(head, { event_id: 'b'.repeat(32), sent_at: '2026-12-09T15:42:00.000Z', dsn: DSN });
  assert.deepEqual(item, { type: 'event', content_type: 'application/json' });
  assert.equal(payload.event_id, 'b'.repeat(32));
  const req = sentryRequest(d, body);
  assert.equal(req.url, 'https://o1.ingest.de.sentry.io/api/4500000000000001/envelope/');
  assert.match(req.headers['X-Sentry-Auth'], /sentry_key=abc123def456/);
  assert.equal(req.headers['Content-Type'], 'application/x-sentry-envelope');
});

function io(over: Partial<WatchIo> = {}) {
  const sent: { url: string; body: string }[] = [], logs: string[] = [], asked: { kind: string; since: string }[] = [];
  const base: WatchIo = {
    dsn: DSN,
    now: () => new Date('2026-12-09T15:42:00Z'),
    newId: () => 'c'.repeat(32),
    earlier: async (kind, since) => { asked.push({ kind, since: since.toISOString() }); return []; },
    send: async req => { sent.push({ url: req.url, body: req.body }); return 200; },
    log: l => { logs.push(l); },
  };
  return { io: { ...base, ...over }, sent, logs, asked };
}
const T = { kind: 'refused' as const, fn: 'journey-ai' as const, provider: 'openai', status: 401 };

test('the first trouble of its kind in the hour is sent once, asking ai_usage from the hour\'s start for that kind', async () => {
  const w = io();
  assert.equal(await watchPlatformKey(T, w.io), 'sent');
  assert.equal(w.sent.length, 1);
  assert.deepEqual(w.asked, [{ kind: 'refused', since: '2026-12-09T15:00:00.000Z' }]);
  assert.deepEqual(w.logs, []);
});

test('a second in the same hour sends nothing', async () => {
  const w = io({ earlier: async () => ['2026-12-09T15:10:00Z'] });
  assert.equal(await watchPlatformKey(T, w.io), 'not_due');
  assert.equal(w.sent.length, 0);
});

test('without SENTRY_DSN nothing is sent, and one line says the monitor is not set up', async () => {
  for (const dsn of ['', 'nonsense']) {
    const w = io({ dsn });
    assert.equal(await watchPlatformKey(T, w.io), 'no_dsn');
    assert.equal(w.sent.length, 0);
    assert.deepEqual(w.logs, ['platform watch: The platform AI key was refused (journey-ai); the error monitor is not set up (SENTRY_DSN)']);
  }
});

test('not due and no DSN: nothing at all, not even the log line', async () => {
  const w = io({ dsn: '', earlier: async () => ['2026-12-09T15:10:00Z'] });
  assert.equal(await watchPlatformKey(T, w.io), 'not_due');
  assert.deepEqual(w.logs, []);
});

test('a failed lookup, a refused send or a thrown send never throws: one log line, and the call goes on', async () => {
  const a = io({ earlier: async () => { throw new Error('503'); } });
  assert.equal(await watchPlatformKey(T, a.io), 'lookup_failed');
  assert.equal(a.sent.length, 0);
  assert.equal(a.logs.length, 1);

  const b = io({ send: async () => 429 });
  assert.equal(await watchPlatformKey(T, b.io), 'send_failed');
  assert.deepEqual(b.logs, ['platform watch: the error monitor answered 429']);

  const c = io({ send: async () => { throw new Error('network down'); } });
  assert.equal(await watchPlatformKey(T, c.io), 'send_failed');
  assert.equal(c.logs.length, 1);
});

test('a monitor that never answers, or a look-up that never ends, holds the call up for about 3 seconds at most', { timeout: 6_000 }, async () => {
  const never = <T>() => new Promise<T>(() => {});
  // The default limit: a send that never answers is given up after about 3 seconds, with one log line.
  const started = Date.now();
  const slow = io({ send: () => never<number>() });
  assert.equal(await watchPlatformKey(T, slow.io), 'send_failed');
  const took = Date.now() - started;
  assert.ok(took >= 2_900 && took < 4_000, `took ${took} ms`);
  assert.deepEqual(slow.logs, ['platform watch: could not report (no answer within 3 s)']);
  // The look-up the same way (a short limit, to keep the test quick).
  const stuck = io({ timeoutMs: 50, earlier: () => never<string[]>() });
  assert.equal(await watchPlatformKey(T, stuck.io), 'lookup_failed');
  assert.equal(stuck.sent.length, 0);
  assert.deepEqual(stuck.logs, ['platform watch: the lookup failed (no answer within 0.1 s)']);
});

test('what is sent names neither the DSN\'s key in the body nor anything of a person', async () => {
  const w = io();
  await watchPlatformKey({ ...T, kind: 'no_credit', fn: 'journey-extract' }, w.io);
  const [, , payload] = w.sent[0].body.split('\n');
  const e = JSON.parse(payload);
  assert.equal(e.tags.fn, 'journey-extract');
  assert.equal(e.tags.kind, 'no_credit');
  assert.ok(!payload.includes('abc123def456'), 'the public key goes in the header and the envelope head only');
});

test('Settings → AI, once the key works again: when it last failed, why, and since when it works', () => {
  assert.equal(
    platformRecoveredLine('no_credit', '9 December 2026 at 15:42 (UTC)', '10 December 2026 at 04:05 (UTC)'),
    'The platform AI key last failed on 9 December 2026 at 15:42 (UTC): refused for credit or quota. Calls on it have worked again since 10 December 2026 at 04:05 (UTC).',
  );
  assert.equal(
    platformRecoveredLine('refused', 'a', 'b'),
    'The platform AI key last failed on a: refused. Calls on it have worked again since b.',
  );
});

test('the mended trouble is shown for seven days after the key worked again, then not', () => {
  const worked = '2026-12-10T04:05:00Z';
  assert.equal(recoveredStillShown(worked, new Date('2026-12-10T05:00:00Z')), true);
  assert.equal(recoveredStillShown(worked, new Date(Date.parse(worked) + RECOVERED_SHOWN_MS - 1)), true);
  assert.equal(recoveredStillShown(worked, new Date(Date.parse(worked) + RECOVERED_SHOWN_MS)), false);
});
