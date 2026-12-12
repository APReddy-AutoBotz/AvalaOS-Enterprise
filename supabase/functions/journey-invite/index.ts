// journey-invite: sends the invitation email for an open invitation, and removes a member's two-step sign-in.
//
// POST { workspaceId, email } -> { ok: true, sent: true, id }
// POST { action: 'remove-two-step', workspaceId, userId } -> { ok: true, removed }
//   An admin of the workspace who has given their own code removes another member's authenticator apps, for a
//   person who lost their phone (migration two_step_required). The database decides who may (two_step_removal_allowed,
//   asked as the caller) and records it in the audit trail (record_two_step_removed, as the caller). Only the removal
//   itself uses the project's secret key, because Supabase's admin call needs it; nothing else here does.
//
// The caller's own token decides access: list_people returns invitations only to admins, and the caller
// must be an admin member of the workspace. The email is built by domain/people/inviteEmail.ts and sent
// through Resend. Secrets: RESEND_API_KEY (unset: 503 EMAIL_NOT_CONFIGURED, nothing is sent). Optional:
// EMAIL_FROM (default "Avala OS <no-reply@avalaos.com>"), SITE_URL (default https://avalaos.com),
// ALLOWED_ORIGIN. Deployed with verify_jwt = false because the function authenticates the caller itself.

import { withCors } from '../../../domain/site/origins.ts';
import { logReason, monitorSend, watchServer } from '../../../domain/site/serverErrors.ts';
import { inviteEmail } from '../../../domain/people/inviteEmail.ts';
import { INVITE_SEND_LIMIT, inviteLimitWords, readAdmit } from '../../../domain/people/inviteLimit.ts';
import { validateEmail, type AccessLevel, type Job } from '../../../domain/people/roles.ts';
import { factorIdsToRemove } from '../../../domain/site/twoStepRequired.ts';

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
// Only for Supabase's admin call that removes a person's authenticator apps (removeTwoStep below).
const SECRET_KEY = pickKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, message: string) => reply(status, { ok: false, error: { code, message } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface People {
  members: { userId: string; name: string; role: AccessLevel }[];
  invites: { email: string; role: AccessLevel; job: Job | null; canApprove: boolean }[];
}

// Cross-site headers on every answer, for the allowed websites only (domain/site/origins.ts).
// An unexpected error reaches the error monitor: its kind and place only (domain/site/serverErrors.ts).
Deno.serve(withCors(watchServer('journey-invite', { dsn: env('SENTRY_DSN'), environment: env('SENTRY_ENVIRONMENT'), send: monitorSend(fetch), log: l => console.error(l) })(async req => {
  if (req.method === 'OPTIONS') return new Response('ok');
  if (req.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  if (!SUPABASE_URL || !PUBLISHABLE_KEY) return fail(500, 'NOT_CONFIGURED', 'Supabase environment is incomplete.');

  const body = await req.json().catch(() => null) as { action?: unknown; workspaceId?: unknown; email?: unknown; userId?: unknown } | null;
  if (body?.action === 'remove-two-step') return await removeTwoStep(req, body);
  const workspaceId = typeof body?.workspaceId === 'string' && UUID.test(body.workspaceId) ? body.workspaceId : null;
  if (!workspaceId) return fail(400, 'BAD_REQUEST', 'workspaceId must be a workspace id.');
  let email: string;
  try { email = validateEmail(typeof body?.email === 'string' ? body.email : ''); } catch (e) { return fail(400, 'BAD_REQUEST', (e as Error).message); }

  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return fail(401, 'UNAUTHENTICATED', 'Sign in again.');
  const asCaller = { apikey: PUBLISHABLE_KEY, Authorization: auth, 'Content-Type': 'application/json' };
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: asCaller });
  const user = userRes.ok ? await userRes.json() : null;
  if (typeof user?.id !== 'string') return fail(401, 'UNAUTHENTICATED', 'Sign in again.');

  const peopleRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/list_people`, { method: 'POST', headers: asCaller, body: JSON.stringify({ target_workspace: workspaceId }) });
  if (!peopleRes.ok) return fail(peopleRes.status === 404 ? 404 : 403, 'FORBIDDEN', 'You are not a member of this workspace.');
  const people = await peopleRes.json() as People;
  const me = people.members.find(m => m.userId === user.id);
  if (me?.role !== 'admin') return fail(403, 'FORBIDDEN', 'Only an admin can send invitations.');
  const invite = people.invites.find(i => i.email === email);
  if (!invite) return fail(404, 'NO_INVITATION', 'There is no open invitation for that address in this workspace.');

  const key = env('RESEND_API_KEY');
  if (!key) return fail(503, 'EMAIL_NOT_CONFIGURED', 'Invitation emails are not set up yet. Tell the person to sign in at avalaos.com with this address.');

  const wsRes = await fetch(`${SUPABASE_URL}/rest/v1/workspaces?id=eq.${workspaceId}&select=name,organizations(name)`, { headers: asCaller });
  const ws = wsRes.ok ? (await wsRes.json())[0] : null;
  if (!ws) return fail(404, 'WORKSPACE_NOT_FOUND', 'No such workspace.');

  let message: ReturnType<typeof inviteEmail>;
  try {
    message = inviteEmail({
      to: email, workspace: ws.name ?? '', organization: ws.organizations?.name ?? '',
      inviter: me.name === 'Unnamed member' ? '' : me.name,
      invite: { access: invite.role, job: invite.job, canApprove: invite.canApprove },
      siteUrl: env('SITE_URL') || 'https://avalaos.com',
    });
  } catch (e) {
    // The detail goes to the log only; the admin gets plain words (security read S2).
    console.error('invitation email could not be built', logReason(e));
    return fail(500, 'NOT_CONFIGURED', 'Invitation emails are not set up correctly yet. Tell the person to sign in at avalaos.com with this address.');
  }

  // At most a few emails to one address a day, and a few dozen from one workspace an hour (security read S1,
  // domain/people/inviteLimit.ts). Asked as the caller; until the migration invite_send_limit is applied the
  // function is not there (404) and the email is sent as before.
  const admit = await fetch(`${SUPABASE_URL}/rest/v1/rpc/invite_send_admit`, {
    method: 'POST', headers: asCaller,
    body: JSON.stringify({ target_workspace: workspaceId, target_email: email, per_address_day: INVITE_SEND_LIMIT.perAddressDay, per_workspace_hour: INVITE_SEND_LIMIT.perWorkspaceHour }),
  }).catch(() => null);
  if (admit && admit.status !== 404) {
    const said = admit.ok ? readAdmit(await admit.json().catch(() => null)) : null;
    if (!said) { console.error('invite send limit could not be checked', admit.status); return fail(503, 'LIMIT_UNAVAILABLE', 'The invitation could not be sent just now. Try again in a minute.'); }
    if ('reason' in said) return fail(429, 'TOO_MANY_INVITES', inviteLimitWords(said.reason));
  } else if (!admit) {
    console.error('invite send limit could not be checked', 'unreachable');
    return fail(503, 'LIMIT_UNAVAILABLE', 'The invitation could not be sent just now. Try again in a minute.');
  }

  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('EMAIL_FROM') || 'Avala OS <no-reply@avalaos.com>', to: [message.to], subject: message.subject, text: message.text, html: message.html }),
  });
  const result = await sent.json().catch(() => ({}));
  if (!sent.ok) {
    console.error('resend failed', sent.status, result?.name ?? '');
    return fail(502, 'EMAIL_FAILED', sent.status === 429 ? 'Too many emails sent today. Try again later.' : 'The email could not be sent. Try again later.');
  }
  return reply(200, { ok: true, sent: true, id: result?.id ?? null });
}), env('ALLOWED_ORIGIN')));

/**
 * The database's refusal, by the code its message starts with. PostgREST answers 404 both for a function that is not
 * there yet (its own code PGRST202: the migration is not applied) and for the database's "not a member" (P0002).
 */
async function refusal(res: Response): Promise<Response> {
  const said = await res.json().catch(() => null) as { code?: unknown; message?: unknown } | null;
  if (said?.code === 'PGRST202') return fail(501, 'NOT_AVAILABLE', 'This is not available yet.');
  const code = typeof said?.message === 'string' ? said.message.split(':')[0] : '';
  if (code === 'CODE_NEEDED') return fail(403, 'CODE_NEEDED', 'Sign in with the code from your own authenticator app first.');
  if (code === 'OWN_ACCOUNT') return fail(400, 'OWN_ACCOUNT', 'Remove your own two-step sign-in in Settings, You.');
  if (code === 'NOT_FOUND') return fail(404, 'NOT_FOUND', 'That person is not a member of this workspace.');
  return fail(403, 'FORBIDDEN', 'Only an admin of this workspace can do this.');
}

async function removeTwoStep(req: Request, body: { workspaceId?: unknown; userId?: unknown }): Promise<Response> {
  const workspaceId = typeof body.workspaceId === 'string' && UUID.test(body.workspaceId) ? body.workspaceId : null;
  const userId = typeof body.userId === 'string' && UUID.test(body.userId) ? body.userId : null;
  if (!workspaceId || !userId) return fail(400, 'BAD_REQUEST', 'workspaceId and userId must be ids.');
  if (!SECRET_KEY) return fail(500, 'NOT_CONFIGURED', 'Supabase environment is incomplete.');
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return fail(401, 'UNAUTHENTICATED', 'Sign in again.');
  const asCaller = { apikey: PUBLISHABLE_KEY, Authorization: auth, 'Content-Type': 'application/json' };
  const args = JSON.stringify({ target_workspace: workspaceId, target_user: userId });

  // 1. The database decides, as the caller: an admin of the workspace, with their own code given, about another member.
  const allowed = await fetch(`${SUPABASE_URL}/rest/v1/rpc/two_step_removal_allowed`, { method: 'POST', headers: asCaller, body: args });
  if (!allowed.ok) return refusal(allowed);

  // 2. Supabase's admin call, with the secret key: every authenticator app of that person. Removing a confirmed one
  //    signs them out everywhere.
  const admin = { apikey: SECRET_KEY, ...(SECRET_KEY.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${SECRET_KEY}` }) };
  const listed = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}/factors`, { headers: admin });
  if (!listed.ok) { console.error('two-step factors could not be listed', listed.status); return fail(502, 'FAILED', 'This could not be done just now. Try again in a minute.'); }
  const ids = factorIdsToRemove(await listed.json().catch(() => null));
  let removed = 0;
  for (const id of ids) {
    const gone = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}/factors/${id}`, { method: 'DELETE', headers: admin });
    if (gone.ok) removed++; else console.error('a two-step factor could not be removed', gone.status);
  }

  // 3. Recorded in the workspace's audit trail, as the caller, when anything was removed.
  if (removed > 0) {
    const recorded = await fetch(`${SUPABASE_URL}/rest/v1/rpc/record_two_step_removed`, {
      method: 'POST', headers: asCaller, body: JSON.stringify({ target_workspace: workspaceId, target_user: userId, removed }),
    });
    if (!recorded.ok) console.error('two-step removal not recorded', recorded.status);
  }
  if (removed < ids.length) return fail(502, 'FAILED', `Only ${removed} of ${ids.length} could be removed. Try again in a minute.`);
  return reply(200, { ok: true, removed });
}
