// journey-notify: the weekday "Needs you" email, and the link that stops it.
//
// POST { action: 'digest' } with header x-digest-secret   -> runs the digest (the schedule calls this; see
//      migration needs_email). For each person and workspace: what needs them by name, with the questions counted
//      as My work counts them (the first list, from each process's current model and the look kept in its sources,
//      no AI), new review comments on processes they are named on, and the board work someone else gave them
//      (domain/work/digest.ts, migrations assigned_email and digest_counts_and_comments);
//      an email only when something is new since the last run; what they have now is recorded.
//      Since migration digest_by_workspace: one workspace at a time (needs_digest_workspaces, then
//      needs_digest_input_for each), each recorded as soon as its emails are sent, so the function holds one
//      workspace's models at a time and a run that must stop has recorded all it finished (domain/work/digestRun.ts).
//      While those functions are not there, everything is read at once with needs_digest_input, as before.
// POST { action: 'unsubscribe', token }                     -> stops these emails for the person whose link it is
//      (the /unsubscribe page). Also POST ?unsubscribe=<token>: the one-click header mail apps use (RFC 8058).
//
// Secrets: RESEND_API_KEY (unset: the digest sends and records nothing, 503 EMAIL_NOT_CONFIGURED). Optional:
// EMAIL_FROM (default "Avala OS <no-reply@avalaos.com>"), SITE_URL (default https://avalaos.com), ALLOWED_ORIGIN,
// DIGEST_BUDGET_SECONDS (default 120: no workspace is started after it).
// The service key is used only for the needs_digest_* and unsubscribe_needs_email functions, which only the
// service role may call. Deployed with verify_jwt = false: the digest checks the schedule's secret, and an
// unsubscribe needs only the person's own token.

import { withCors } from '../../../domain/site/origins.ts';
import { logReason, monitorSend, watchServer } from '../../../domain/site/serverErrors.ts';
import { commentLines, digestFacts, namedNeeds, needsDigest, type AssignedItem, type DigestProcessRow } from '../../../domain/work/digest.ts';
import type { OpenComment } from '../../../domain/work/home.ts';
import type { AccessLevel, Job } from '../../../domain/people/roles.ts';
import { budgetFrom, doneEarlier, runOrder, runStateFrom, startAnother, workspaceList } from '../../../domain/work/digestRun.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const SUPABASE_URL = env('SUPABASE_URL');

function pickKey(jsonVar: string, legacyVar: string): string {
  try {
    const parsed = JSON.parse(env(jsonVar) || '{}');
    if (typeof parsed.default === 'string' && parsed.default) return parsed.default;
  } catch { /* fall through to the legacy key */ }
  return env(legacyVar);
}
const SECRET_KEY = pickKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
const serviceHeaders = (): Record<string, string> =>
  SECRET_KEY.startsWith('sb_secret_')
    ? { apikey: SECRET_KEY, 'Content-Type': 'application/json' }
    : { apikey: SECRET_KEY, Authorization: `Bearer ${SECRET_KEY}`, 'Content-Type': 'application/json' };

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, message: string) => reply(status, { ok: false, error: { code, message } });

async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: serviceHeaders(), body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name} failed (${res.status})`);
  return res.json();
}

/** As rpc, but `undefined` when the function is not in the database yet (PostgREST's own code PGRST202). */
async function rpcIfThere(name: string, args: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: serviceHeaders(), body: JSON.stringify(args) });
  if (res.status === 404) {
    const said = await res.json().catch(() => null) as { code?: unknown } | null;
    if (said?.code === 'PGRST202') return undefined;
    throw new Error(`${name} failed (404)`);
  }
  if (!res.ok) throw new Error(`${name} failed (${res.status})`);
  return res.json();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function unsubscribe(token: unknown): Promise<Response> {
  if (typeof token !== 'string' || !UUID.test(token)) return fail(400, 'INVALID_REQUEST', 'This link is not complete. Copy the whole link from the email.');
  const done = await rpc('unsubscribe_needs_email', { token });
  // The same answer whether or not the token matched, so a link cannot be used to probe for people.
  if (!done) console.warn('unsubscribe: no person for token');
  return reply(200, { ok: true });
}

interface PersonRow { workspaceId: string; workspace: string; organization: string; userId: string; email: string; name: string; access: AccessLevel; job: Job | null; canApprove: boolean; emailOn: boolean; token: string }
interface ProcessRow extends DigestProcessRow { workspaceId: string }
interface CommentRow extends OpenComment { workspaceId: string; processId: string }
interface AssignedRow extends AssignedItem { workspaceId: string; ownerId: string }

interface RunContext { resendKey: string; site: string; from: string }
interface Totals { people: number; sent: number; failed: number; recorded: number }

async function digest(): Promise<Response> {
  const resendKey = env('RESEND_API_KEY');
  if (!resendKey) return fail(503, 'EMAIL_NOT_CONFIGURED', 'Email is not set up yet; nothing was sent or recorded.');
  const ctx: RunContext = {
    resendKey,
    site: (env('SITE_URL') || 'https://avalaos.com').replace(/\/+$/, ''),
    from: env('EMAIL_FROM') || 'Avala OS <no-reply@avalaos.com>',
  };
  const totals: Totals = { people: 0, sent: 0, failed: 0, recorded: 0 };
  const startedAt = Date.now();
  const budgetMs = budgetFrom(env('DIGEST_BUDGET_SECONDS'));

  const workspaces = workspaceList(await rpcIfThere('needs_digest_workspaces', {}));
  if (workspaces === null) {
    // Migration digest_by_workspace not applied yet: everything at once, as before, with no time budget.
    await sendFor(await rpc('needs_digest_input', {}), ctx, totals, () => true);
    return reply(200, { ok: true, ...totals });
  }
  // Since migration digest_resume: where the runs are. The run starts after the workspace the last one finished and
  // goes round, leaving out those finished today, so every workspace takes its turn and none is read twice in a
  // morning. While it is not there, `state` is null and every run starts at the first workspace, as before.
  const state = runStateFrom(await rpcIfThere('needs_digest_run_state', {}));
  const order = runOrder(workspaces, state);
  // A person is started only while the run has time left; what was done is recorded at once, so the next run
  // reads what was left (the rest of a workspace and those after it) and sends nothing twice.
  const inTime = () => startAnother(startedAt, Date.now(), budgetMs);
  let done = 0;
  for (const workspace of order) {
    if (!inTime()) break;
    const { finished, people } = await sendFor(await rpc('needs_digest_input_for', { target_workspace: workspace }), ctx, totals, inTime, doneEarlier(state, workspace));
    if (state) await rpc('needs_digest_run_note', { target_workspace: workspace, workspace_done: finished, people });
    if (!finished) break;
    done++;
  }
  const left = order.length - done;
  if (left > 0) console.warn('digest stopped for time', { workspaces: workspaces.length, today: order.length, left });
  return reply(200, { ok: true, ...totals, workspaces: workspaces.length, ...(state ? { today: order.length } : {}), left });
}

/**
 * One read's emails (every workspace's, or one workspace's), then what each person has now is recorded. Stops
 * before a person once `inTime` says no, records those done, and answers whether every person was done, with the
 * people done in this run. People in `skip` were done by an earlier run this morning: left as they are.
 */
async function sendFor(input: any, ctx: RunContext, totals: Totals, inTime: () => boolean, skip: Set<string> = new Set()): Promise<{ finished: boolean; people: string[] }> {
  const { resendKey, site, from } = ctx;
  const people: PersonRow[] = input.people ?? [];
  // The questions as My work counts them; the model and the look are not kept past this point.
  const processes = ((input.processes ?? []) as ProcessRow[]).map(p => ({ ...digestFacts(p), workspaceId: p.workspaceId }));
  const commentRows: CommentRow[] = input.comments ?? [];
  const assignedRows: AssignedRow[] = input.assigned ?? [];
  const seen = new Map<string, string[]>((input.seen ?? []).map((s: any) => [`${s.userId}:${s.workspaceId}`, s.keys ?? []]));

  const record: { userId: string; workspaceId: string; keys: string[]; sent: boolean }[] = [];
  const doneNow: string[] = [];
  let reached = 0;
  for (const p of people) {
    if (skip.has(String(p.userId).toLowerCase())) { reached++; continue; }
    if (!inTime()) break;
    reached++;
    doneNow.push(p.userId);
    const mine = processes.filter(x => x.workspaceId === p.workspaceId);
    const needs = namedNeeds({ userId: p.userId, access: p.access, job: p.job, canApprove: p.canApprove }, mine);
    const assigned = assignedRows.filter(a => a.workspaceId === p.workspaceId && a.ownerId === p.userId);
    const comments = commentLines(p.userId, mine, commentRows.filter(c => c.workspaceId === p.workspaceId));
    const unsubscribeUrl = `${site}/unsubscribe?token=${p.token}`;
    const d = needsDigest({
      to: p.email, name: p.name, workspace: p.workspace, organization: p.organization, needs, assigned, comments,
      seen: seen.get(`${p.userId}:${p.workspaceId}`) ?? [], emailOn: p.emailOn, siteUrl: site, unsubscribeUrl,
    });
    if (!d.email) { record.push({ userId: p.userId, workspaceId: p.workspaceId, keys: d.keys, sent: false }); continue; }
    const oneClick = `${SUPABASE_URL}/functions/v1/journey-notify?unsubscribe=${p.token}`;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [d.email.to], subject: d.email.subject, text: d.email.text, html: d.email.html,
        headers: { 'List-Unsubscribe': `<${oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }),
    }).catch(() => null);
    if (res?.ok) {
      totals.sent++;
      record.push({ userId: p.userId, workspaceId: p.workspaceId, keys: d.keys, sent: true });
    } else {
      // Not recorded, so the same things count as new at the next run.
      totals.failed++;
      console.error('digest email failed', res?.status ?? 'unreachable');
      await res?.body?.cancel();
    }
    await sleep(600); // within Resend's rate limit
  }
  totals.people += reached - people.slice(0, reached).filter(p => skip.has(String(p.userId).toLowerCase())).length;
  totals.recorded += Number(await rpc('needs_digest_record', { entries: record })) || 0;
  return { finished: reached === people.length, people: doneNow };
}

// Cross-site headers on every answer, for the allowed websites only (domain/site/origins.ts).
// An unexpected error reaches the error monitor: its kind and place only (domain/site/serverErrors.ts).
Deno.serve(withCors(watchServer('journey-notify', { dsn: env('SENTRY_DSN'), environment: env('SENTRY_ENVIRONMENT'), send: monitorSend(fetch), log: l => console.error(l) })(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok');
  if (req.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  if (!SUPABASE_URL || !SECRET_KEY) return fail(500, 'NOT_CONFIGURED', 'Supabase environment is incomplete.');

  // One-click unsubscribe from a mail app: POST to the link in the List-Unsubscribe header.
  const oneClick = new URL(req.url).searchParams.get('unsubscribe');
  if (oneClick !== null) { await req.body?.cancel(); return unsubscribe(oneClick); }

  const body = await req.json().catch(() => null);
  try {
    if (body?.action === 'unsubscribe') return await unsubscribe(body.token);
    if (body?.action === 'digest') {
      const secret = req.headers.get('x-digest-secret') ?? '';
      if (!/^[0-9a-f]{64}$/.test(secret) || !(await rpc('needs_digest_secret_ok', { candidate: secret }))) return fail(401, 'UNAUTHENTICATED', 'Not the schedule.');
      return await digest();
    }
    return fail(400, 'INVALID_REQUEST', 'Unknown action.');
  } catch (e) {
    console.error('journey-notify', logReason(e));
    return fail(500, 'FAILED', 'Something went wrong. Try again in a minute.');
  }
}), env('ALLOWED_ORIGIN')));
