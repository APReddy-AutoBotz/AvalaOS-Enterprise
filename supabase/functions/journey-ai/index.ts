// journey-ai: the only route from the app to an AI provider.
//
// POST { action: 'health', workspaceId }                    -> checks sign-in, that the caller is an admin, key and model
// POST { action: 'run', workspaceId, task, segments[] }     -> runs a registered task with strict output
// POST { action: 'run', workspaceId, task, image }          -> the same, for tasks that read an image (a data URL)
// POST { action: 'transcribe', workspaceId, audio }         -> the text of a recorded answer (a data URL)
// POST { action: 'allowance', workspaceId }                 -> which key the workspace uses and, on the platform
//                                                              key, the monthly allowance and this month's use
//
// The caller's own token decides access (RLS). A caller presenting the project's secret key is a
// trusted server (it already has full database access): membership is not checked and no user is
// logged. The service key is otherwise used only to read the monthly budget and write the usage log.
// Before every provider call a signed-in person starts (run, transcribe, health), the per-minute AI limit is
// asked of the database (ai_call_admit, domain/ai/usage.ts AI_RATE_LIMIT); the trusted server is never limited.
// Provider keys (the platform's OPENAI_API_KEY, or a workspace's own key read from the Vault by the
// service role, see domain/ai/providers.ts) never leave this function. A workspace with its own key never
// falls back to the platform key, and only calls on the platform key count against its monthly allowance.
// Deployed with verify_jwt = false because the function authenticates the caller itself.

import { withCors } from '../../../domain/site/origins.ts';
import { logReason, monitorSend, watchServer } from '../../../domain/site/serverErrors.ts';
import {
  validateRequest, buildOpenAIRequest, buildImageRequest, verifyExcerpts, missingListsMessage,
  isRetryableStatus, monthlyBudgetExceeded, type ParsedResponse,
} from '../../../domain/ai/gateway.ts';
import { holdBackSegments, restoreHeld } from '../../../domain/ai/holdBack.ts';
import {
  KEY_TEST_LIMITED, keyTestLimited, RATE_LIMIT_UNAVAILABLE, admitArgs, rateLimitApplies, rateLimitedMessage, readAdmit, refusalOf, type AdmitAnswer,
} from '../../../domain/ai/usage.ts';
import { KEY_TEST_ADMINS_ONLY, KEY_TEST_REFUSED, mayTestKey } from '../../../domain/ai/keyTest.ts';
import { ProviderRequestError } from '../../../domain/ai/anthropic.ts';
import { EndpointError, assertPublicHost } from '../../../domain/ai/compatible.ts';
import { TASKS } from '../../../domain/ai/tasks.ts';
import { admitThenRead } from '../../../domain/ai/admit.ts';
import { KEY_CODE, KEY_CODES, PROVIDER_ERROR_PLAIN, alertDayStart, alertDue, keyTroubleOf, keyTroubleWords, ownerAlert, troubleStillOpen, type KeyTrouble } from '../../../domain/ai/refused.ts';
import { CONTACT_EMAIL } from '../../../domain/site/trust.ts';
import { keepSettingPath, keptRefusal } from '../../../domain/ai/keepFromAi.ts';
import { recoveredStillShown, watchPlatformKey } from '../../../domain/ai/watch.ts';
import { transcriptionLogLine, transcriptionUsage } from '../../../domain/ai/usage.ts';
import {
  decideConnection, isConnection, hostToCheck, parseProviderReply, providerRequest, takesReasoningEffort, taskNeed, testRequestBody, transcriptionTarget,
  unsupported, usesPlatformAllowance, validateAiChoice, type AiConnection,
} from '../../../domain/ai/providers.ts';

const TIMEOUT_MS = 120_000;
const BACKOFF_MS = [1000, 3000];

const env = (k: string) => Deno.env.get(k) ?? '';
const SUPABASE_URL = env('SUPABASE_URL');

function pickKey(jsonVar: string, legacyVar: string): string {
  try {
    const parsed = JSON.parse(env(jsonVar) || '{}');
    if (typeof parsed.default === 'string' && parsed.default) return parsed.default;
  } catch { /* fall through to the legacy key */ }
  return env(legacyVar);
}
const PUBLISHABLE_KEY = pickKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
const SECRET_KEY = pickKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');

/** New sb_secret_ keys go in apikey only; legacy JWT service keys also need the Bearer header. */
const serviceHeaders = (): Record<string, string> =>
  SECRET_KEY.startsWith('sb_secret_')
    ? { apikey: SECRET_KEY, 'Content-Type': 'application/json' }
    : { apikey: SECRET_KEY, Authorization: `Bearer ${SECRET_KEY}`, 'Content-Type': 'application/json' };


const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, message: string) => reply(status, { ok: false, error: { code, message } });

/** Constant-time string comparison. */
function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True when the request carries the project's secret key (apikey header or Bearer). */
function isServerCaller(req: Request): boolean {
  const apikey = req.headers.get('apikey') ?? '';
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  return sameSecret(apikey, SECRET_KEY) || sameSecret(bearer, SECRET_KEY);
}

async function currentUser(authHeader: string): Promise<{ id: string } | null> {
  if (!authHeader.startsWith('Bearer ')) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: PUBLISHABLE_KEY, Authorization: authHeader } });
  if (!res.ok) return null;
  const user = await res.json();
  return typeof user?.id === 'string' ? { id: user.id } : null;
}

/** RLS answers this: a non-member sees no row. */
async function isMember(authHeader: string, workspaceId: string): Promise<boolean> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/workspaces?id=eq.${workspaceId}&select=id`, {
    headers: { apikey: PUBLISHABLE_KEY, Authorization: authHeader },
  });
  if (!res.ok) return false;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length === 1;
}

/** The caller's role in the workspace, as the row rules let the caller read it; null when it cannot be read. */
async function memberRole(authHeader: string, workspaceId: string, userId: string): Promise<string | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/workspace_members?workspace_id=eq.${workspaceId}&user_id=eq.${userId}&select=role`, {
    headers: { apikey: PUBLISHABLE_KEY, Authorization: authHeader },
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length === 1 && typeof rows[0]?.role === 'string' ? rows[0].role : null;
}

async function tokensUsedThisMonth(workspaceId: string): Promise<number> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ai_tokens_used_this_month`, {
    method: 'POST', headers: serviceHeaders(), body: JSON.stringify({ target_workspace: workspaceId }),
  });
  if (!res.ok) throw new Error(`budget lookup failed (${res.status})`);
  return Number(await res.json());
}

/** The per-minute limit: whether this call may start, recorded as started when it may (ai_call_admit). */
async function admitCall(workspaceId: string, userId: string, onPlatformKey: boolean): Promise<AdmitAnswer> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ai_call_admit`, {
    method: 'POST', headers: serviceHeaders(), body: JSON.stringify(admitArgs(workspaceId, userId, onPlatformKey)),
  });
  if (!res.ok) throw new Error(`limit check failed (${res.status})`);
  const answer = readAdmit(await res.json());
  if (!answer) throw new Error('limit check gave no answer');
  return answer;
}

async function logUsage(row: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/ai_usage`, {
    method: 'POST', headers: { ...serviceHeaders(), Prefer: 'return=minimal' }, body: JSON.stringify(row),
  });
  if (!res.ok) { console.error('ai_usage insert failed', res.status); await res.body?.cancel(); }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Whether the workspace's settings say it uses its own key (whether or not the key can still be read). */
async function settingsSaved(workspaceId: string): Promise<boolean> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/workspace_ai_settings?workspace_id=eq.${workspaceId}&select=workspace_id`, { headers: serviceHeaders() });
  if (!res.ok) throw new Error(`AI settings lookup failed (${res.status})`);
  const rows = await res.json();
  return Array.isArray(rows) && rows.length > 0;
}

/** How many times the workspace's key was tested in the last hour (the usage log's 'health' rows). */
async function keyTestsInLastHour(workspaceId: string): Promise<number> {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/ai_usage?workspace_id=eq.${workspaceId}&task=eq.health&created_at=gte.${since}&select=id&limit=50`, { headers: serviceHeaders() });
  if (!res.ok) throw new Error(`usage lookup failed (${res.status})`);
  const rows = await res.json();
  return Array.isArray(rows) ? rows.length : 0;
}

/** The workspace's own AI connection (with its key, read by the service role), or null when it has none. */
async function workspaceConnection(workspaceId: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/workspace_ai_connection`, {
    method: 'POST', headers: serviceHeaders(), body: JSON.stringify({ target_workspace: workspaceId }),
  });
  // 404: the lookup itself does not exist yet (database not migrated), so no workspace can have a key.
  if (res.status === 404) { await res.body?.cancel(); return null; }
  if (!res.ok) throw new Error(`AI settings lookup failed (${res.status})`);
  const found = await res.json();
  return found ? { ...validateAiChoice(found), apiKey: String(found.apiKey ?? '') } : null;
}

async function noteWorkspaceAi(workspaceId: string, fields: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/workspace_ai_settings?workspace_id=eq.${workspaceId}`, {
    method: 'PATCH', headers: { ...serviceHeaders(), Prefer: 'return=minimal' }, body: JSON.stringify(fields),
  });
  if (!res.ok) console.error('workspace_ai_settings update failed', res.status);
}

/** Whether the person is an admin of the workspace (for the words about the workspace's own key). */
async function isWorkspaceAdmin(workspaceId: string, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/workspace_members?workspace_id=eq.${workspaceId}&user_id=eq.${userId}&select=role`, { headers: serviceHeaders() });
  if (!res.ok) return false;
  const rows = await res.json();
  return Array.isArray(rows) && rows[0]?.role === 'admin';
}

/** Whether the signed-in person is the platform owner (the person who may create organizations). */
async function isPlatformOwner(authHeader: string): Promise<boolean> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/can_create_organization`, {
    method: 'POST', headers: { apikey: PUBLISHABLE_KEY, Authorization: authHeader, 'Content-Type': 'application/json' }, body: '{}',
  });
  return res.ok ? (await res.json()) === true : false;
}

const TROUBLE_CODES = `in.(${KEY_CODES.join(',')})`;

/**
 * The platform key refused, or its account out of credit: the owner is emailed on the first trouble of each calendar
 * day (UTC), read from ai_usage before this call's own row is written (owner, 6 December 2026: no new table); two
 * calls failing in the same second may both send, never neither. A failure to read or send is only logged.
 */
async function alertOwner(trouble: KeyTrouble, status: number, provider: string): Promise<void> {
  try {
    const now = new Date();
    const res = await fetch(`${SUPABASE_URL}/rest/v1/ai_usage?key_source=eq.platform&error_code=${TROUBLE_CODES}&created_at=gte.${alertDayStart(now).toISOString()}&select=created_at&limit=1`, { headers: serviceHeaders() });
    if (!res.ok) { console.error('key trouble lookup failed', res.status); return; }
    const rows = await res.json();
    if (!alertDue(now, Array.isArray(rows) ? rows.map((r: { created_at: string }) => r.created_at) : [])) return;
    const key = env('RESEND_API_KEY');
    if (!key) { console.error('the owner could not be emailed: RESEND_API_KEY is not set'); return; }
    const m = ownerAlert({ trouble, at: new Date(), fn: 'journey-ai', provider, status });
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('EMAIL_FROM') || 'Avala OS <no-reply@avalaos.com>', to: [CONTACT_EMAIL], subject: m.subject, text: m.text }),
    });
    if (!sent.ok) console.error('the owner\'s email failed', sent.status);
  } catch (e) {
    console.error('the owner could not be emailed', logReason(e));
  }
}

/**
 * The platform owner's line in Settings → AI: the last refusal of the platform key while no call has worked since,
 * and, for seven days after a call on it worked again, when it last failed and since when it works (domain/ai/watch.ts).
 */
async function platformKeyTrouble(): Promise<{ at: string; kind: KeyTrouble; workedAgainAt?: string } | null> {
  const [bad, good] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/ai_usage?key_source=eq.platform&error_code=${TROUBLE_CODES}&order=created_at.desc&limit=1&select=created_at,error_code`, { headers: serviceHeaders() }),
    fetch(`${SUPABASE_URL}/rest/v1/ai_usage?key_source=eq.platform&status=eq.ok&order=created_at.desc&limit=1&select=created_at`, { headers: serviceHeaders() }),
  ]);
  if (!bad.ok || !good.ok) return null;
  const b = (await bad.json())?.[0], g = (await good.json())?.[0];
  if (!b) return null;
  const kind: KeyTrouble = b.error_code === KEY_CODE.no_credit ? 'no_credit' : 'refused';
  if (troubleStillOpen(b.created_at, g?.created_at ?? null)) return { at: b.created_at, kind };
  const first = await fetch(`${SUPABASE_URL}/rest/v1/ai_usage?key_source=eq.platform&status=eq.ok&created_at=gt.${encodeURIComponent(b.created_at)}&order=created_at.asc&limit=1&select=created_at`, { headers: serviceHeaders() });
  const w = first.ok ? (await first.json())?.[0] : null;
  return w && recoveredStillShown(w.created_at, new Date()) ? { at: b.created_at, kind, workedAgainAt: w.created_at } : null;
}

async function post(url: string, headers: Record<string, string>, body: BodyInit): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    // Never follow a redirect: a key goes only to the address it was checked for.
    return await fetch(url, { method: 'POST', signal: ctl.signal, headers, body, redirect: 'error' });
  } finally {
    clearTimeout(timer);
  }
}

/** One provider call with retries on transient statuses. The body is a Responses API body; providerRequest translates it for Anthropic. */
async function callResponses(conn: AiConnection, body: Record<string, unknown>): Promise<{ parsed: ParsedResponse; attempts: number; trouble: KeyTrouble | null; status: number }> {
  const target = providerRequest(conn, body);
  const payload = JSON.stringify(target.body);
  let attempts = 0;
  for (;;) {
    attempts++;
    let res: Response;
    try {
      res = await post(target.url, target.headers, payload);
    } catch (e) {
      if (attempts <= BACKOFF_MS.length) { await sleep(BACKOFF_MS[attempts - 1]); continue; }
      return { parsed: { ok: false, code: 'PROVIDER_ERROR', message: `Provider unreachable: ${(e as Error).name}`, usage: { input: 0, output: 0 } }, attempts, trouble: null, status: 0 };
    }
    if (isRetryableStatus(res.status) && attempts <= BACKOFF_MS.length) {
      // An account out of credit answers 429 too (OpenAI): asking again would not help, so it is read first.
      if (res.status === 429) {
        const j = await res.json().catch(() => ({}));
        if (keyTroubleOf(429, j)) return { parsed: parseProviderReply(conn, withError(j, 429)), attempts, trouble: 'no_credit', status: 429 };
      } else await res.body?.cancel();
      await sleep(BACKOFF_MS[attempts - 1]); continue;
    }
    const json = withError(await res.json().catch(() => ({ error: { message: `HTTP ${res.status}` } })), res.status, res.ok);
    return { parsed: parseProviderReply(conn, json), attempts, trouble: res.ok ? null : keyTroubleOf(res.status, json), status: res.status };
  }
}

/** A failed answer always carries an error the parsers read (the message goes to the log only, never a screen). */
function withError(json: any, status: number, ok = false) {
  const j = (json && typeof json === 'object') ? json : {};
  if (!ok && !j.error) j.error = { message: typeof j.message === 'string' ? j.message.slice(0, 300) : `HTTP ${status}` };
  return j;
}

const STATUS_FOR: Record<string, string> = { PROVIDER_ERROR: 'provider_error', INVALID_OUTPUT: 'invalid_output', TRUNCATED: 'truncated', REFUSED: 'refused' };

// Cross-site headers on every answer, for the allowed websites only (domain/site/origins.ts).
// An unexpected error reaches the error monitor: its kind and place only (domain/site/serverErrors.ts).
Deno.serve(withCors(watchServer('journey-ai', { dsn: env('SENTRY_DSN'), environment: env('SENTRY_ENVIRONMENT'), send: monitorSend(fetch), log: l => console.error(l) })(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok');
  if (req.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SECRET_KEY) return fail(500, 'NOT_CONFIGURED', 'Supabase environment is incomplete.');

  // Who is calling first: a person's sign-in is checked before the body is read, so a caller who has not signed in
  // learns nothing of what the function takes (item 7, domain/ai/admit.ts).
  const authHeader = req.headers.get('Authorization') ?? '';
  const serverCaller = isServerCaller(req);
  const admitted = await admitThenRead({ serverCaller, currentUser: () => currentUser(authHeader), readBody: () => req.json().catch(() => null) });
  if (!('caller' in admitted)) return fail(admitted.status, admitted.code, admitted.message);

  const v = validateRequest(admitted.body, TASKS);
  if (!v.ok) return fail(400, v.code, v.message);
  const request = v.value;

  let userId: string | null = null;
  if (admitted.caller.kind === 'server') {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/workspaces?id=eq.${request.workspaceId}&select=id`, { headers: serviceHeaders() });
    const rows = res.ok ? await res.json() : [];
    if (!Array.isArray(rows) || rows.length !== 1) return fail(404, 'WORKSPACE_NOT_FOUND', 'No such workspace.');
  } else {
    const user = { id: admitted.caller.id };
    if (!(await isMember(authHeader, request.workspaceId))) return fail(403, 'FORBIDDEN', 'You are not a member of this workspace.');
    // "Test this key" is for admins only (S5): refused before the key is read or any provider is called.
    if (request.action === 'health' && !mayTestKey(await memberRole(authHeader, request.workspaceId, user.id))) {
      return fail(403, 'ADMIN_ONLY', KEY_TEST_ADMINS_ONLY);
    }
    userId = user.id;
  }

  // The workspace's own key when it has one, otherwise the platform key. A workspace set to use its own key
  // whose key can no longer be read stops here, never falling back to the platform's (F05).
  let conn: AiConnection;
  try {
    const [own, saved] = await Promise.all([workspaceConnection(request.workspaceId), settingsSaved(request.workspaceId)]);
    const decided = decideConnection(own, saved, { apiKey: env('OPENAI_API_KEY'), model: env('OPENAI_MODEL') || 'gpt-5.5' });
    if (!isConnection(decided)) return fail(decided.code === 'WORKSPACE_KEY_MISSING' ? 409 : 500, decided.code, decided.message);
    conn = decided;
  } catch (e) {
    // The detail goes to the log only; the caller gets a plain message (item 7).
    console.error('AI settings lookup failed', logReason(e));
    return fail(500, 'AI_SETTINGS_UNAVAILABLE', 'The workspace\'s AI settings could not be read just now. Try again in a minute.');
  }
  const model = conn.model;

  // AI use and limits (Settings): no provider call, so no address check. The allowance is a server setting.
  if (request.action === 'allowance') {
    const onPlatform = usesPlatformAllowance(conn);
    let used: number | null = null;
    if (onPlatform) { try { used = await tokensUsedThisMonth(request.workspaceId); } catch { used = null; } }
    // The platform owner's line in Settings → AI: the platform key refused, until a call on it works again.
    let keyTrouble: { at: string; kind: KeyTrouble } | null = null;
    if (!serverCaller && await isPlatformOwner(authHeader).catch(() => false)) keyTrouble = await platformKeyTrouble().catch(() => null);
    return reply(200, {
      ok: true, source: conn.source, provider: conn.provider,
      budget: onPlatform ? Number(env('AI_MONTHLY_TOKEN_BUDGET') || 2_000_000) : null, used, keyTrouble,
    });
  }

  // An address an admin typed (an OpenAI-compatible endpoint) must resolve only to public addresses, checked
  // before every call. Where the runtime cannot look the name up, the call is refused rather than made blind.
  const host = hostToCheck(conn);
  if (host) {
    try {
      const resolve = Deno.resolveDns;
      if (!resolve) throw new EndpointError('This server cannot check the endpoint\'s address, so it does not call it.');
      await assertPublicHost(host, (h, t) => resolve(h, t));
    } catch (e) {
      if (request.action === 'health' && conn.source === 'workspace') await noteWorkspaceAi(request.workspaceId, { last_tested_at: new Date().toISOString(), last_test_ok: false });
      return fail(422, 'ENDPOINT_NOT_ALLOWED', e instanceof EndpointError ? e.message : 'The endpoint\'s address could not be checked.');
    }
  }
  const usage = (row: Record<string, unknown>) => logUsage({ ...row, provider: conn.provider, key_source: conn.source });

  const budget = Number(env('AI_MONTHLY_TOKEN_BUDGET') || 2_000_000);
  const checkAllowance = async (): Promise<Response | null> => {
    if (!usesPlatformAllowance(conn)) return null;
    try {
      if (monthlyBudgetExceeded(await tokensUsedThisMonth(request.workspaceId), budget)) return fail(429, 'BUDGET_EXCEEDED', 'This workspace has used its AI allowance for the month.');
    } catch (e) {
      // The detail goes to the log only; the caller gets a plain message (item 7).
      console.error('allowance lookup failed', logReason(e));
      return fail(500, 'BUDGET_UNAVAILABLE', 'The AI allowance could not be checked just now. Try again in a minute.');
    }
    return null;
  };

  // The per-minute limit, asked once per request just before its provider call, after the request's own checks
  // (so a request refused for another reason is not counted). Never for the trusted server.
  const checkRate = async (): Promise<Response | null> => {
    if (!rateLimitApplies(request.action, serverCaller) || !userId) return null;
    try {
      const refused = refusalOf(await admitCall(request.workspaceId, userId, usesPlatformAllowance(conn)));
      if (!refused) return null;
      const res = reply(429, { ok: false, error: { code: 'RATE_LIMITED', message: rateLimitedMessage(refused.scope, refused.retryAfterSeconds), retryAfterSeconds: refused.retryAfterSeconds } });
      res.headers.set('Retry-After', String(refused.retryAfterSeconds));
      return res;
    } catch (e) {
      // The detail goes to the log only; the caller gets a plain message (item 7).
      console.error('AI limit check failed', logReason(e));
      return fail(500, 'RATE_LIMIT_UNAVAILABLE', RATE_LIMIT_UNAVAILABLE);
    }
  };

  // "Test this key": a tiny real request through the same address, key and model the workspace uses. On the
  // platform key it is checked against the allowance like any call; on the workspace's own key it has its own
  // small limit instead, so a workspace whose allowance is used up can still switch to its own key. Every
  // test is logged with its tokens, working or not (F03).
  if (request.action === 'health') {
    if (conn.source === 'workspace') {
      let tests: number;
      try { tests = await keyTestsInLastHour(request.workspaceId); } catch (e) {
        console.error('key test count failed', logReason(e));
        return fail(500, 'BUDGET_UNAVAILABLE', 'The key could not be tested just now. Try again in a minute.');
      }
      if (keyTestLimited(tests)) return fail(429, 'TEST_LIMIT', KEY_TEST_LIMITED);
    } else {
      const over = await checkAllowance();
      if (over) return over;
    }
    const limited = await checkRate();
    if (limited) return limited;
    const target = providerRequest(conn, testRequestBody(conn));
    const started = Date.now();
    let status = 0, tokens = { input: 0, output: 0 };
    try {
      const res = await post(target.url, target.headers, JSON.stringify(target.body));
      status = res.status;
      const json = await res.json().catch(() => ({}));
      const u = parseProviderReply(conn, json).usage;
      tokens = { input: Number(u.input) || 0, output: Number(u.output) || 0 };
    } catch { /* unreachable, or a reply that could not be read: the status says which */ }
    const ok = status >= 200 && status < 300;
    await usage({ workspace_id: request.workspaceId, user_id: userId, task: 'health', model, status: ok ? 'ok' : 'provider_error', input_tokens: tokens.input, output_tokens: tokens.output, attempts: 1, error_code: ok ? null : `HTTP_${status}`, duration_ms: Date.now() - started });
    if (conn.source === 'workspace') await noteWorkspaceAi(request.workspaceId, { last_tested_at: new Date().toISOString(), last_test_ok: ok });
    if (status === 401 || status === 403) return fail(502, 'PROVIDER_AUTH', KEY_TEST_REFUSED);
    if (status === 404) return fail(502, 'MODEL_UNAVAILABLE', `The provider has no model or deployment named ${model} for this key.`);
    if (status === 429) return fail(502, 'PROVIDER_LIMIT', 'The key works, but the provider says its rate limit or quota is used up.');
    if (!ok) return fail(502, 'PROVIDER_ERROR', status ? `The provider returned ${status}.` : 'The provider could not be reached.');
    return reply(200, { ok: true, model, provider: conn.provider, source: conn.source, tasks: Object.keys(TASKS) });
  }

  const used = async () => { if (conn.source === 'workspace') await noteWorkspaceAi(request.workspaceId, { last_used_at: new Date().toISOString() }); };

  // A refused key or an account out of credit: the owner is emailed (platform key, before this call's row is
  // logged), the workspace's key is marked as needing a look, and the person gets plain words (owner, 6 December 2026).
  const beforeKeyTroubleLogged = async (trouble: KeyTrouble | null, status: number) => {
    if (!trouble || conn.source !== 'platform') return;
    await alertOwner(trouble, status, conn.provider);
    // The error monitor hears it too, at most once per kind per clock hour (domain/ai/watch.ts); nothing until SENTRY_DSN is set.
    await watchPlatformKey({ kind: trouble, fn: 'journey-ai', provider: conn.provider, status }, {
      dsn: env('SENTRY_DSN'), environment: env('SENTRY_ENVIRONMENT'), log: l => console.error(l),
      earlier: async (kind, since) => {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/ai_usage?key_source=eq.platform&error_code=eq.${KEY_CODE[kind]}&created_at=gte.${since.toISOString()}&select=created_at&limit=1`, { headers: serviceHeaders() });
        if (!res.ok) throw new Error(`ai_usage ${res.status}`);
        const rows = await res.json();
        return Array.isArray(rows) ? rows.map((r: { created_at: string }) => r.created_at) : [];
      },
      send: async req => { const r = await fetch(req.url, { method: 'POST', headers: req.headers, body: req.body, redirect: 'error' }); await r.body?.cancel(); return r.status; },
    });
  };
  const keyTroubleReply = async (trouble: KeyTrouble) => {
    if (conn.source === 'workspace') await noteWorkspaceAi(request.workspaceId, { last_test_ok: false });
    const admin = conn.source === 'workspace' ? await isWorkspaceAdmin(request.workspaceId, userId) : false;
    return fail(502, KEY_CODE[trouble], keyTroubleWords(trouble, conn.source === 'workspace' ? 'workspace' : 'platform', admin));
  };

  // Readiness 2.3 (night 2, item 9; awaits the owner's decision; domain/ai/keepFromAi.ts): never for the trusted server.
  const kept = serverCaller ? null : await keptRefusal(() => fetch(`${SUPABASE_URL}/rest/v1/${keepSettingPath(request.workspaceId)}`, { headers: serviceHeaders() }), { action: request.action, segments: request.segments ?? [] } as never);
  if (kept) return fail(kept.status, kept.code, kept.message);

  if (request.action === 'transcribe') {
    const off = unsupported(conn, 'transcription');
    if (off) return fail(422, 'NOT_SUPPORTED_BY_PROVIDER', off);
    const over = await checkAllowance();
    if (over) return over;
    const limited = await checkRate();
    if (limited) return limited;
    const [head, data] = request.audio!.split(',');
    const mime = head.slice(5).split(';')[0];
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const ext = ({ 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-m4a': 'm4a' } as Record<string, string>)[mime] ?? 'webm';
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mime }), `answer.${ext}`);
    // gpt-transcribe since the release that counts its use by the second (gpt-4o-transcribe ends 26 February 2027;
    // the secret OPENAI_TRANSCRIBE_MODEL set to it puts voice back until then).
    const tmodel = env('OPENAI_TRANSCRIBE_MODEL') || 'gpt-transcribe';
    const ttarget = transcriptionTarget(conn);
    form.append('model', tmodel);
    const started = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let ok = false, text = '', code = 'PROVIDER_ERROR', tokens = { input: 0, output: 0 }, trouble: KeyTrouble | null = null, status = 0;
    try {
      const res = await fetch(ttarget.url, { method: 'POST', body: form, signal: ctl.signal, headers: ttarget.headers, redirect: 'error' });
      const json = await res.json().catch(() => ({}));
      ok = res.ok && typeof json.text === 'string';
      text = ok ? json.text : '';
      // An answered request: its usage in tokens or in seconds, else estimated from the recording's size
      // (domain/ai/usage.ts), with one log line naming the form read and the model, never the reply's content.
      // A refused request (an error status) counts nothing, as before.
      if (res.ok) {
        const counted = transcriptionUsage(json, bytes.length);
        tokens = { input: counted.input, output: counted.output };
        const line = transcriptionLogLine(counted.form, tmodel);
        if (line.level === 'warn') console.warn(line.text); else console.log(line.text);
      }
      status = res.status;
      trouble = res.ok ? null : keyTroubleOf(res.status, json);
      if (!ok) code = trouble ? KEY_CODE[trouble] : 'PROVIDER_ERROR';
    } catch { ok = false; } finally { clearTimeout(timer); }
    await beforeKeyTroubleLogged(trouble, status);
    await usage({ workspace_id: request.workspaceId, user_id: userId, task: 'transcribe', model: tmodel, status: ok ? 'ok' : 'provider_error', input_tokens: tokens.input, output_tokens: tokens.output, attempts: 1, error_code: ok ? null : code, duration_ms: Date.now() - started });
    if (trouble) return keyTroubleReply(trouble);
    if (!ok) return fail(502, code, 'The recording could not be transcribed. Try again, or type the answer.');
    await used();
    return reply(200, { ok: true, text, model: tmodel });
  }

  const task = TASKS[request.task!];
  const off = unsupported(conn, taskNeed(task));
  if (off) return fail(422, 'NOT_SUPPORTED_BY_PROVIDER', off);
  const over = await checkAllowance();
  if (over) return over;

  const segments = request.segments ?? [];
  // The hold-back rule (domain/ai/holdBack.ts, plan claude/hold-back-rule-plan-6-dec.md): card, bank account, identity
  // and phone numbers and pasted secrets leave as placeholders; the reply gets the person's values back before its
  // quotes are checked against the person's own text. The values never reach a log; only the counts by kind do.
  const held = holdBackSegments(segments);
  if (Object.keys(held.held.counts).length) console.log('held back', task.id, JSON.stringify(held.held.counts));
  const openaiBody = task.input === 'image' ? buildImageRequest(task, request.image!, model) : buildOpenAIRequest(task, held.segments, model);
  const effort = task.reasoningEffort || env('OPENAI_REASONING_EFFORT') || 'low';
  if (takesReasoningEffort(model)) openaiBody.reasoning = { effort };
  // An input the provider cannot take (an image over Anthropic's size limit) is refused before any call.
  try { providerRequest(conn, openaiBody); } catch (e) {
    if (e instanceof ProviderRequestError) return fail(e.code === 'TOO_LARGE' ? 413 : 400, e.code, e.message);
    throw e;
  }
  const limited = await checkRate();
  if (limited) return limited;

  const started = Date.now();
  let { parsed, attempts, trouble, status } = await callResponses(conn, openaiBody);
  if (!parsed.ok && parsed.code === 'INVALID_OUTPUT') {
    // The first reply's tokens were spent too: both calls are counted (F03).
    const first = parsed.usage;
    const again = await callResponses(conn, openaiBody);
    attempts += again.attempts;
    trouble = again.trouble; status = again.status;
    parsed = { ...again.parsed, usage: { ...again.parsed.usage, input: again.parsed.usage.input + first.input, output: again.parsed.usage.output + first.output } } as ParsedResponse;
  }
  if (parsed.ok) parsed = { ...parsed, data: restoreHeld(parsed.data, held.held.restore) };
  // A reply lacking a list its task requires is refused, not passed on unchecked (F16).
  let verified: ReturnType<typeof verifyExcerpts> | null = null;
  if (parsed.ok && task.input !== 'image') {
    verified = verifyExcerpts(parsed.data, task.verifyArrays, segments);
    if (verified.missing.length) parsed = { ok: false, code: 'INVALID_OUTPUT', message: missingListsMessage(verified.missing), usage: parsed.usage };
  }

  await beforeKeyTroubleLogged(trouble, status);
  await usage({
    workspace_id: request.workspaceId,
    user_id: userId,
    task: task.id,
    model,
    status: parsed.ok ? 'ok' : STATUS_FOR[parsed.code],
    input_tokens: parsed.usage.input,
    output_tokens: parsed.usage.output,
    attempts,
    error_code: parsed.ok ? null : trouble ? KEY_CODE[trouble] : parsed.code,
    duration_ms: Date.now() - started,
  });

  if (!parsed.ok) {
    // The provider's own text goes to the log only, never to a screen (owner, 6 December 2026).
    if (trouble || parsed.code === 'PROVIDER_ERROR') console.error('provider answer', task.id, status, trouble ? KEY_CODE[trouble] : parsed.code);
    if (trouble) return keyTroubleReply(trouble);
    if (parsed.code === 'PROVIDER_ERROR') return fail(502, 'PROVIDER_ERROR', PROVIDER_ERROR_PLAIN);
    return fail(502, parsed.code, parsed.message);
  }
  await used();
  if (task.input === 'image' || !verified) return reply(200, { ok: true, data: parsed.data, dropped: [], usage: parsed.usage, model, held: held.held.counts });
  return reply(200, { ok: true, data: verified.data, dropped: verified.dropped, usage: parsed.usage, model, held: held.held.counts });
}), env('ALLOWED_ORIGIN')));
