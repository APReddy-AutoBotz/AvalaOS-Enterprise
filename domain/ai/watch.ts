// The platform's own watch (plan claude/platform-watch-plan-10-dec.md in the owner's project, overnight plan of
// 9 December 2026): when the platform's AI key is refused or its account is out of credit, the server function
// tells the error monitor (Sentry), at most once per kind per clock hour, with no person's text, no workspace,
// no person and no key. On 9 December the key ran out of credit, people read "we are fixing it", and nobody knew.
//
// Pure: the reading of ai_usage and the sending are passed in by the function (journey-ai, journey-extract), so
// each adds one import and one call. No new package: the event is one HTTPS request to Sentry's envelope address.
// It does nothing until the server's secret SENTRY_DSN is set.

import type { KeyTrouble } from './refused.ts';
import { withinTime } from '../site/withinTime.ts';

/** How often one kind may be reported: once per clock hour (UTC). */
export const WATCH_HOUR_MS = 60 * 60 * 1000;

/**
 * The start of the clock hour (UTC). A clock hour, not "the last 60 minutes": while an outage lasts every call
 * writes a row, so a look back over a rolling hour would always find one and never report again.
 */
export function watchHourStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / WATCH_HOUR_MS) * WATCH_HOUR_MS);
}

/** Whether to report: no earlier trouble of the same kind since the clock hour began (times already logged). */
export function watchDue(now: Date, earlierSameKindAt: string[]): boolean {
  const start = watchHourStart(now).getTime();
  return !earlierSameKindAt.some(at => Date.parse(at) >= start);
}

/** A Sentry DSN read into where to send and with which public key; null when it is missing or not a DSN. */
export interface Dsn { dsn: string; host: string; projectId: string; publicKey: string; envelopeUrl: string }
export function parseDsn(raw: string | undefined | null): Dsn | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  let u: URL;
  try { u = new URL(text); } catch { return null; }
  if (u.protocol !== 'https:' || !u.username || u.password) return null;
  const projectId = u.pathname.replace(/^\/+|\/+$/g, '');
  if (!/^\d+$/.test(projectId)) return null;
  const host = u.host;
  return {
    dsn: `https://${u.username}@${host}/${projectId}`,
    host, projectId, publicKey: u.username,
    envelopeUrl: `https://${host}/api/${projectId}/envelope/`,
  };
}

/** What the event may say about the trouble: nothing of a person's, a workspace's, or the provider's text. */
export interface PlatformTrouble {
  kind: KeyTrouble;
  /** The server function that met it. */
  fn: 'journey-ai' | 'journey-extract';
  /** The provider's id (openai, azure-openai, …), never its answer. */
  provider: string;
  /** The provider's HTTP status, 0 when it could not be reached. */
  status: number;
}

export const WATCH_TITLE: Record<KeyTrouble, string> = {
  refused: 'The platform AI key was refused',
  no_credit: 'The platform AI key is out of credit or quota',
};

const clean = (s: string, max = 40) => String(s ?? '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, max) || 'unknown';

/**
 * The event. One Sentry issue per kind (a fixed fingerprint), so an outage is one issue with a count. Tags only
 * hold fixed words and numbers; the provider's id is cut to letters, digits, dots, dashes and underscores.
 */
export function platformTroubleEvent(t: PlatformTrouble, at: Date, eventId: string, environment = 'production'): Record<string, unknown> {
  return {
    event_id: eventId,
    timestamp: at.getTime() / 1000,
    platform: 'javascript',
    level: 'error',
    logger: 'platform-watch',
    environment: clean(environment, 30),
    message: { formatted: `${WATCH_TITLE[t.kind]} (${t.fn}, ${clean(t.provider)}, HTTP ${Number(t.status) || 0})` },
    fingerprint: ['platform-ai-key', t.kind],
    tags: { watch: 'platform-ai-key', kind: t.kind, fn: t.fn, provider: clean(t.provider), status: String(Number(t.status) || 0), key_source: 'platform' },
    extra: {
      what_people_see: 'AI is unavailable for now (PLATFORM_UNAVAILABLE)',
      what_to_do: t.kind === 'refused'
        ? 'Renew or replace the key in the server\'s secrets; then Settings → AI → Test this key.'
        : 'Add credit or raise the limit with the provider; then Settings → AI → Test this key.',
      how_often: 'At most once per kind per clock hour (UTC), while it lasts.',
    },
  };
}

/** Sentry's envelope: a header line, an item header line and the event, each on its own line. */
export function sentryEnvelope(d: Dsn, event: Record<string, unknown>, sentAt: Date): string {
  return [
    JSON.stringify({ event_id: event.event_id, sent_at: sentAt.toISOString(), dsn: d.dsn }),
    JSON.stringify({ type: 'event', content_type: 'application/json' }),
    JSON.stringify(event),
  ].join('\n');
}

/** The request: where, with the public key in Sentry's own header. */
export function sentryRequest(d: Dsn, body: string): { url: string; headers: Record<string, string>; body: string } {
  return {
    url: d.envelopeUrl,
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=avala-platform-watch/1.0, sentry_key=${d.publicKey}`,
    },
    body,
  };
}

/** What the function passes in: its clock, its reading of ai_usage, its sending, its log. */
export interface WatchIo {
  /** The value of the server's secret SENTRY_DSN ('' when not set). */
  dsn: string;
  environment?: string;
  now?: () => Date;
  newId?: () => string;
  /** When earlier troubles of this kind on the platform key were logged since `since` (rows already written). */
  earlier: (kind: KeyTrouble, since: Date) => Promise<string[]>;
  send: (req: { url: string; headers: Record<string, string>; body: string }) => Promise<number>;
  log: (line: string) => void;
  /** How long the look-up and the send may take each (default `MONITOR_TIMEOUT_MS`, about 3 seconds). */
  timeoutMs?: number;
}

/** What happened, for the tests and the log. */
export type WatchOutcome = 'sent' | 'not_due' | 'no_dsn' | 'lookup_failed' | 'send_failed';

const randomId = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
};

/**
 * Reports one platform-key trouble to the error monitor, if none of its kind was logged since the clock hour began.
 * Never throws, and never waits more than about 3 seconds for each of the look-up and the send: a failed or slow
 * one is one log line and the call goes on as before. Without SENTRY_DSN it logs
 * that the monitor is not set up, at the same pace, and sends nothing.
 */
export async function watchPlatformKey(t: PlatformTrouble, io: WatchIo): Promise<WatchOutcome> {
  try {
    const now = (io.now ?? (() => new Date()))();
    let earlier: string[];
    try {
      earlier = await withinTime(io.earlier(t.kind, watchHourStart(now)), io.timeoutMs);
    } catch (e) {
      io.log(`platform watch: the lookup failed (${(e as Error)?.message ?? e})`);
      return 'lookup_failed';
    }
    if (!watchDue(now, earlier)) return 'not_due';
    const dsn = parseDsn(io.dsn);
    if (!dsn) {
      io.log(`platform watch: ${WATCH_TITLE[t.kind]} (${t.fn}); the error monitor is not set up (SENTRY_DSN)`);
      return 'no_dsn';
    }
    const event = platformTroubleEvent(t, now, (io.newId ?? randomId)(), io.environment || 'production');
    const status = await withinTime(io.send(sentryRequest(dsn, sentryEnvelope(dsn, event, now))), io.timeoutMs);
    if (status < 200 || status >= 300) { io.log(`platform watch: the error monitor answered ${status}`); return 'send_failed'; }
    return 'sent';
  } catch (e) {
    io.log(`platform watch: could not report (${(e as Error)?.message ?? e})`);
    return 'send_failed';
  }
}

/** How long after the key works again Settings → AI still says when it last failed. */
export const RECOVERED_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

/** The platform owner's line once a call on the key has worked again, with both times already in words. */
export function platformRecoveredLine(kind: KeyTrouble, failedWhen: string, workedWhen: string): string {
  const why = kind === 'refused' ? 'refused' : 'refused for credit or quota';
  return `The platform AI key last failed at ${failedWhen}: ${why}. Calls on it have worked again since ${workedWhen}.`;
}

/** Whether to still show a trouble that has since been mended: for RECOVERED_SHOWN_MS after it worked again. */
export function recoveredStillShown(workedAgainAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(workedAgainAt) < RECOVERED_SHOWN_MS;
}
