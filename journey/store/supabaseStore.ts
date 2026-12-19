import { readSoFarOf } from '../../domain/extract/readSoFar.ts';
import type { KeepSetting } from '../../domain/ai/keepSwitch.ts';
import { HELD_LABEL, type HeldCounts } from '../../domain/ai/holdBack.ts';
import { forgetOnSignOut } from '../forgetOnSignOut.ts';
import { codeNeeded, levelOf } from '../../domain/site/twoStep.ts';
import type { AuditEntry } from '../../domain/people/roles.ts';
import type { SectionComment } from '../../domain/docs/review.ts';
import { COMMENT_GONE, COMMENT_GONE_CODE } from '../../domain/docs/commentGone.ts';
import type { TestCaseEdit } from '../../domain/docs/testEdits.ts';
import { monthStart, USAGE_PAGES, usageMorePages } from '../../domain/ai/usage.ts';
import { readUseReport, reportFromThisMonth } from '../../domain/ai/useReport.ts';
import { documentSettingsFrom, validateBranding } from '../../domain/docs/branding.ts';
import { DEFAULT_SETTINGS, settingsFrom, validateSettings } from '../../domain/assess/settings.ts';
// The real store: Supabase auth, row level security for reads, and the model RPCs for writes.
// Uses only the project URL and the publishable key, which are safe in the browser.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { stateBefore } from '../../domain/processModel/putBack.ts';
import { readState, type SaveAnswer, type StoredSession } from '../../domain/discovery/session.ts';
import { decisionsFromEntries, decisionsToEntries } from '../../domain/assess/decisions.ts';
import type { StoredRequirement } from '../../domain/requirements/register.ts';
import type { SectionEdit } from '../../domain/docs/edits.ts';
import type { Proposal } from '../../domain/workitems/register.ts';
import type { WorkItem } from '../../domain/workitems/board.ts';
import { columnsOf } from '../../domain/workitems/columns.ts';
import { asCard, CARD_PAGE } from '../../domain/workitems/cards.ts';

const ITEM_COLUMNS = 'id, project_id, parent_id, item_type, title, description, acceptance_criteria, status, priority, owner_id, estimate_hours, start_date, due_date, process_id, step_ids, details, updated_at, sort_order, labels, sprint_id';
/** What a board's card reads (block 3 of 12 to 13 December 2026): every column but the description and the acceptance criteria. */
const CARD_COLUMNS = ITEM_COLUMNS.split(', ').filter(c => c !== 'description' && c !== 'acceptance_criteria').join(', ');
const itemFrom = (r: any): WorkItem => ({
  id: r.id, projectId: r.project_id, parentId: r.parent_id, type: r.item_type, title: r.title, description: r.description, acceptance: r.acceptance_criteria ?? [],
  status: r.status, priority: r.priority, ownerId: r.owner_id, estimateHours: r.estimate_hours === null ? null : Number(r.estimate_hours), startDate: r.start_date, dueDate: r.due_date,
  processId: r.process_id, stepIds: r.step_ids ?? [], requirements: r.details?.requirements ?? [], snapshot: r.details?.snapshot ?? {}, updatedAt: r.updated_at,
  sortOrder: Number(r.sort_order ?? 0), labels: r.labels ?? [], sprintId: r.sprint_id ?? null,
});
const SPRINT_COLUMNS = 'id, project_id, name, goal, starts_on, ends_on, state, started_at, closed_at';
const sprintFrom = (r: any): Sprint => ({ id: r.id, projectId: r.project_id, name: r.name, goal: r.goal, startsOn: r.starts_on, endsOn: r.ends_on, state: r.state, startedAt: r.started_at, closedAt: r.closed_at });
const COMMENT_COLUMNS = 'id, work_item_id, author_id, body, created_at, edited_at';
const commentFrom = (r: any): ItemComment => ({ id: r.id, workItemId: r.work_item_id, authorId: r.author_id, body: r.body, createdAt: r.created_at, editedAt: r.edited_at });

const SECTION_COMMENT_COLUMNS = 'id, doc_type, section_key, section_title, author_id, body, created_at, edited_at, resolved_at, resolved_by';
const sectionCommentFrom = (r: any): SectionComment => ({ id: r.id, docType: r.doc_type, sectionKey: r.section_key, sectionTitle: r.section_title, authorId: r.author_id, body: r.body, createdAt: r.created_at, editedAt: r.edited_at, resolvedAt: r.resolved_at, resolvedBy: r.resolved_by });

const REQ_TYPE = { BR: 'business', FR: 'functional', NFR: 'non_functional' } as const;
const REQ_KIND = { business: 'BR', functional: 'FR', non_functional: 'NFR' } as const;
import { readKept } from '../../domain/docs/keep.ts';
import { DRAFT_CHANGES_SHOWN, StoreError, type VersionRow, type VersionStateRow, type Draft, type ExtractionRow, type JourneyStore, type Me, type Member, type Person, type Invite, type ProcessRow, type RevisionRow, type SourceRow, type Workspace } from './types.ts';
import { CHOOSE_ACCOUNT, enabledProviders, providerScopes } from '../../domain/auth/providers.ts';
import { resetFailure } from '../../domain/auth/reset.ts';
import { weakPasswordWords } from '../../domain/auth/password.ts';
import type { ItemComment, ItemEvent } from '../../domain/workitems/collab.ts';
import type { Sprint } from '../../domain/workitems/sprints.ts';
import type { Module } from '../../domain/workspace/modules.ts';
import { validateApplication, type Application } from '../../domain/workspace/applications.ts';
import type { WalkthroughRequest } from '../../domain/site/inquiry.ts';
import { EXTRACTION_COLUMNS, EXTRACTION_USE_COLUMNS } from '../../domain/store/grantedSelects.ts';
import { checkName, NAME_WORDS } from '../../domain/people/name.ts';
import { CHANGED_MEANWHILE } from '../../domain/docs/readStamp.ts';
import { IF_YOURS_ENDED } from '../../domain/people/inviteEnds.ts';
import { allPages as readAllPages, type PageRead } from '../../domain/store/allPages.ts';
import { keepFrom, keptArgument, withKeptModels, type KeptModel, type KeptModels, type ProcessListRow } from '../../domain/store/processList.ts';
import type { ProcessListRead } from './types.ts';
import { keepFromStoreRead } from '../../domain/ai/keepFromAi.ts';
import { SOURCE_KEY_TAKEN, SOURCE_KEY_TAKEN_WORDS } from '../../domain/workspace/keepFile.ts';
import { companySignInOn, NO_COMPANY_ACCOUNT_YET, noCompanySignIn, readKind, readStatus, workDomain } from '../../domain/site/companySignIn.ts';

/** PostgREST returns custom SQLSTATEs PTxyz as HTTP status xyz; map the rest to sensible statuses. */
const APP_COLUMNS = 'id, name, aliases, kind, access, ui_allowed, remote, notes, updated_at, updated_by';
const applicationFrom = (r: Record<string, any>): Application => ({
  id: r.id, name: r.name, aliases: r.aliases ?? [], kind: r.kind, access: Array.isArray(r.access) ? r.access : [],
  uiAllowed: r.ui_allowed ?? null, remote: r.remote ?? null, notes: r.notes ?? '', updatedAt: r.updated_at, updatedBy: r.updated_by ?? null,
});

// A discovery session's row (package B; domain/discovery/session.ts).
const SESSION_COLUMNS = 'id, process_id, status, state, version, started_by, started_at, updated_at';
function sessionFrom(r: Record<string, any>): StoredSession {
  return {
    id: r.id, processId: r.process_id, status: r.status === 'finished' ? 'finished' : 'open', state: readState(r.state), version: Number(r.version),
    startedBy: r.started_by ?? null, startedAt: r.started_at, updatedAt: r.updated_at,
  };
}
/**
 * A write names the version it read twice: as the row's version, which the database refuses when it is not the
 * stored one (EDIT_CONFLICT), and as a filter, so an older copy matches no row. Either way: 'stale', never an overwrite.
 */
async function sessionWrite(q: PromiseLike<{ data: { version: number }[] | null; error: { message: string; code?: string } | null }>): Promise<SaveAnswer> {
  const { data, error } = await q;
  if (error?.code === '23514') return 'full';
  if (error && /^FINISHED: /.test(error.message)) return 'finished';
  if (error && /^EDIT_CONFLICT: /.test(error.message)) return 'stale';
  if (error) fail(error);
  return data && data.length ? { version: Number(data[0]!.version) } : 'stale';
}

/**
 * No row changed. Either the person may not change it (the words given) or someone else removed it first: which
 * one is read from whether the row is still there (overnight plan, round 2, item 4; `GONE` reads as
 * "Someone else changed this first", domain/site/trouble.ts).
 */
async function refusedOrGone(still: PromiseLike<{ data: unknown }>, refused: string): Promise<never> {
  const { data } = await still;
  if (!data) throw new StoreError(409, 'Someone else removed this first.', 'GONE');
  throw new StoreError(403, refused);
}

/** A person's save refused because the row changed since it was read (domain/docs/readStamp.ts). */
const changedMeanwhile = () => new StoreError(409, 'Someone else changed this first.', CHANGED_MEANWHILE);
/** A unique key taken meanwhile: someone else created the row first. */
const takenMeanwhile = (e: { code?: string } | null) => e?.code === '23505';

/** A column the database does not have yet: a migration not applied (Postgres 42703, or PostgREST's own word for it). */
const noColumn = (error: { code?: string; message?: string }) => error.code === '42703' || /column .* does not exist/i.test(error.message ?? '');

function fail(error: { message: string; code?: string; status?: number } | null, fallback = 500): never {
  const code = error?.code ?? '';
  const status = /^PT\d{3}$/.test(code) ? Number(code.slice(2)) : code === '42501' ? 403 : error?.status ?? fallback;
  // The database's own error names (VERSION_CONFLICT, CHANGED_MEANWHILE and the like) travel as the code.
  const named = /^([A-Z_]+): /.exec(error?.message ?? '')?.[1];
  const message = (error?.message ?? 'Request failed.').replace(/^[A-Z_]+: /, '');
  throw new StoreError(status, message, named);
}

const toRevision = (r: Record<string, any>): RevisionRow => ({
  id: r.id, revNo: r.rev_no ?? r.revNo, state: r.state, seq: Number(r.edit_seq ?? r.seq ?? 0), modelHash: r.model_hash ?? r.modelHash ?? null,
  basedOn: r.based_on ?? r.basedOn ?? null, createdAt: r.created_at ?? r.createdAt, updatedAt: r.updated_at ?? r.updatedAt ?? null, approvedAt: r.approved_at ?? r.approvedAt ?? null, approvedBy: r.approved_by ?? r.approvedBy ?? null,
});
/** Processes a page of `process_list_facts` asks for: each brings its current model, so a page stays a few megabytes. */
const PROCESS_FACTS_PAGE = 50;
/** One process's row of `process_list_facts`, read as the store's own reads read each part (block 2 of 12 to 13 December 2026). */
const processListFrom = (f: ProcessListRow): ProcessListRead => {
  const revisions = (f.revisions ?? []).map(toRevision);
  const look = f.look;
  return {
    revisions, model: f.model ?? null, latestModel: f.latest_model ?? (revisions.length ? f.model ?? null : null),
    proposalStates: (f.proposal_states ?? []).map(x => (x === 'edited' ? 'proposed' : x) as ProcessListRead['proposalStates'][number]),
    decisions: decisionsFromEntries(f.assessment?.overrides),
    // As getSourceLook reads its row.
    look: look ? {
      look: look.look && typeof look.look === 'object' && typeof (look.look as any).sources === 'string' ? look.look as any : null,
      dismissed: Array.isArray(look.dismissed) ? look.dismissed.filter((k: unknown): k is string => typeof k === 'string') : [], version: Number(look.version),
    } : null,
    comments: (f.comments ?? []).map(sectionCommentFrom),
    sources: (f.sources ?? []).map(x => ({ key: x.source_key, createdAt: x.created_at })),
    firstEdits: (f.first_edits ?? []).map(e => ({ origin: e.origin, summary: e.summary, createdAt: e.createdAt })),
  };
};
const toProcess = (p: Record<string, any>): ProcessRow => ({ id: p.id, workspaceId: p.workspace_id, name: p.name, description: p.description ?? '', updatedAt: p.updated_at, analystId: p.analyst_id ?? null, architectId: p.architect_id ?? null, approverId: p.approver_id ?? null });
const toSource = (r: Record<string, any>): SourceRow => ({
  id: r.id, key: r.source_key, title: r.title, fileName: r.file_name ?? '', format: r.format, kind: r.kind ?? '', inferred: Boolean(r.inferred),
  segmentCount: Number(r.segment_count ?? 0), warnings: Array.isArray(r.warnings) ? r.warnings : [], createdAt: r.created_at, archived: Boolean(r.archived_at),
});
const SOURCE_COLUMNS = 'id, source_key, title, file_name, format, kind, inferred, warnings, segment_count, created_at, archived_at';
const VERSION_COLUMNS = 'id, number, model_revision_id, approved_at, approved_by, approved_by_name, reason, changes, kept_at, kept_by_name';
const versionFrom = (r: Record<string, any>): VersionRow => ({
  id: r.id, number: Number(r.number), revisionId: r.model_revision_id, approvedAt: r.approved_at, approvedBy: r.approved_by ?? null, approvedByName: r.approved_by_name ?? null,
  reason: r.reason ?? null, changes: { sections: r.changes?.sections ?? [], documents: r.changes?.documents ?? [], look: r.changes?.look ?? [] }, keptAt: r.kept_at ?? null, keptByName: r.kept_by_name ?? null,
});
const toMe = (u: { id: string; email?: string | null } | null | undefined): Me | null => (u ? { id: u.id, email: u.email ?? '' } : null);
/**
 * The signed-in person from a session, with whether two-step sign-in still asks for a code (domain/site/twoStep.ts):
 * read from the session itself (its token's level and the user's factors), so it needs no call and can run inside
 * Supabase's own change listener.
 */
const meFromSession = (session: { access_token?: string; user?: { id: string; email?: string | null; factors?: { status?: string; factor_type?: string }[] | null } | null } | null | undefined): Me | null => {
  const me = toMe(session?.user);
  if (!me) return null;
  return codeNeeded({ level: levelOf(session?.access_token), factors: session?.user?.factors ?? [] }) ? { ...me, codeNeeded: true } : me;
};
/** Supabase's sign-in errors carry their own code (`mfa_verification_failed` and the like); kept for `codeTrouble`. */
const authFail = (e: { message: string; status?: number; code?: string }): never => { throw new StoreError(e.status ?? 400, e.message, e.code); };

/** The server's counts of what it held back (`journey-ai`'s `held`); anything else is no count. */
function heldFrom(v: unknown): HeldCounts | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: HeldCounts = {};
  for (const [k, n] of Object.entries(v)) if (k in HELD_LABEL && Number.isInteger(n) && (n as number) > 0) out[k as keyof HeldCounts] = n as number;
  return out;
}

/** Who last switched keeping a person's words away from the AI, and when (keep_from_ai_who); nobody when not recorded. */
const switchedBy = (row: { keep_from_ai_by?: string | null; keep_from_ai_at?: string | null } | null | undefined): Pick<KeepSetting, 'byId' | 'at'> =>
  ({ byId: row?.keep_from_ai_by ?? null, at: row?.keep_from_ai_at ?? null });

/**
 * `options.fetch` is for tests only (domain/workspace/fewRequests.test.ts): a recording stand-in for the network, so a
 * test counts the requests a read makes. The app never passes it.
 */
export function createSupabaseStore(url: string, publishableKey: string, options: { fetch?: typeof fetch } = {}): JourneyStore {
  const db: SupabaseClient = createClient(url, publishableKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'avala.journey.auth' }, ...(options.fetch ? { global: { fetch: options.fetch } } : {}) });
  /** A version's look, kept once per workspace by its fingerprint (package 14, change c). */
  async function lookOf(workspaceId: string, fingerprint: string) {
    const { data, error } = await db.from('document_looks').select('look').eq('workspace_id', workspaceId).eq('fingerprint', fingerprint).single();
    if (error) fail(error);
    return (data as any).look;
  }

  /**
   * Models held in the page's memory by their revision's hash, for the one read (domain/store/processList.ts,
   * `withKeptModels`): a workspace's last read's models, for the last few workspaces read. Never written to storage.
   */
  const held = new Map<string, Map<string, KeptModel>>();
  const HELD_WORKSPACES = 3;

  /** Every row of a read, page by page (domain/store/allPages.ts): the next page after the rows received, to an empty page. */
  const allPages = <T,>(page: PageRead<T>, size?: number) => readAllPages(page, e => fail(e as Parameters<typeof fail>[0]), size);
  /** Rows grouped by one of their fields, in the order they came. */
  const groupBy = <T,>(rows: T[], key: (r: T) => string) => {
    const out: Record<string, T[]> = {};
    for (const r of rows) (out[key(r)] ??= []).push(r);
    return out;
  };

  /** Calls an edge function with the user's session; errors carry the function's own message and code. */
  async function call(name: string, body: Record<string, unknown>): Promise<any> {
    const { data, error } = await db.functions.invoke(name, { body });
    if (!error) return data;
    const res: Response | undefined = (error as any).context;
    let message = error.message, status = 500, code: string | undefined, runId: string | undefined;
    if (res && typeof res.json === 'function') {
      status = res.status;
      try {
        const j = await res.json();
        message = j?.error?.message ?? j?.message ?? message;
        if (typeof j?.error?.code === 'string') code = j.error.code;
        if (typeof j?.error?.runId === 'string') runId = j.error.runId;
      } catch { /* keep the generic message */ }
    }
    throw new StoreError(status, message, code, { runId });
  }

  /** Whether a review comment is still there, when a change to it reached no row (deleted meanwhile, or not allowed). */
  const commentThere = async (id: string) => Boolean((await db.from('document_comments').select('id').eq('id', id).maybeSingle()).data);
  return {
    kind: 'supabase',
    async currentUser() {
      const { data } = await db.auth.getSession();
      return meFromSession(data.session);
    },
    onAuthChange(listener) {
      const { data } = db.auth.onAuthStateChange((_e, session) => listener(meFromSession(session)));
      return () => data.subscription.unsubscribe();
    },

    // Two-step sign-in (domain/site/twoStep.ts): Supabase's authenticator-app factors. The key is returned once, to
    // the page that shows it, and is never logged or kept here.
    async listTwoStep() {
      const { data, error } = await db.auth.mfa.listFactors();
      if (error) authFail(error);
      return (data?.totp ?? []).filter(f => f.status === 'verified').map(f => ({ id: f.id, createdAt: f.created_at, name: f.friendly_name ?? null }));
    },
    async startTwoStep() {
      // A setup left unfinished earlier is dropped first, so unconfirmed factors never pile up.
      const { data: list } = await db.auth.mfa.listFactors();
      for (const f of (list?.all ?? []).filter(f => f.factor_type === 'totp' && f.status !== 'verified')) await db.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator app, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}` });
      if (error) authFail(error);
      return { factorId: data!.id, qrCode: data!.totp.qr_code, secret: data!.totp.secret };
    },
    async confirmTwoStep(factorId, code) {
      const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) authFail(error);
    },
    async cancelTwoStep(factorId) {
      const { error } = await db.auth.mfa.unenroll({ factorId });
      if (error) authFail(error);
    },
    async removeTwoStep(factorId, code) {
      // Supabase removes a confirmed factor only from a session past the second step: the code first.
      const checked = await db.auth.mfa.challengeAndVerify({ factorId, code });
      if (checked.error) authFail(checked.error);
      const { error } = await db.auth.mfa.unenroll({ factorId });
      if (error) authFail(error);
      await db.auth.refreshSession();
    },
    async signInCode(factorId, code) {
      const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) authFail(error);
    },
    async signIn(email, password) {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) fail({ message: error.message, status: error.status ?? 400 });
    },
    async signUp(email, password) {
      const { data, error } = await db.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/work` } });
      if (error) fail({ message: weakPasswordWords(error) ?? (/database error|invitation/i.test(error.message) ? `Sign-up is by invitation. Ask a workspace admin to invite this email address, then create the account with it. ${IF_YOURS_ENDED}` : error.message), status: error.status ?? 400 });
      return { needsConfirmation: !data.session };
    },
    async signOut() { held.clear(); forgetOnSignOut(); await db.auth.signOut(); },
    async requestPasswordReset(email) {
      const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/reset-password` });
      // Only too many requests and a request that reached nobody are said; any answer Supabase gave would say
      // whether the address has an account (domain/auth/reset.ts).
      const said = resetFailure(error);
      if (said) fail(said);
    },
    async setNewPassword(password) {
      const { error } = await db.auth.updateUser({ password });
      if (error) fail({ message: weakPasswordWords(error) ?? error.message, status: error.status ?? 400 });
    },
    async signInProviders() {
      try {
        const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: publishableKey } });
        return res.ok ? enabledProviders(await res.json()) : [];
      } catch { return []; }
    },
    async signInWithProvider(provider) {
      const { error } = await db.auth.signInWithOAuth({
        provider, options: { redirectTo: `${location.origin}/signin`, scopes: providerScopes(provider), queryParams: CHOOSE_ACCOUNT },
      });
      if (error) fail({ message: error.message, status: error.status ?? 400 });
    },
    async companySignInOffered() {
      try {
        const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: publishableKey } });
        return res.ok ? companySignInOn(await res.json()) : false;
      } catch { return false; }
    },
    async signInWithCompany(email) {
      let domain: string;
      try { domain = workDomain(email); } catch (e) { throw new StoreError(422, (e as Error).message); }
      // Back on /signin with company=1, so a refusal there is said in the plan's words (domain/auth/providers.ts).
      const { data, error } = await db.auth.signInWithSSO({ domain, options: { redirectTo: `${location.origin}/signin?company=1` } });
      if (error) {
        // Supabase answers 404 (or says so) when no provider is set up for the domain.
        if (error.status === 404 || /no sso provider|not found|sso_provider_not_found/i.test(`${error.message} ${(error as { code?: string }).code ?? ''}`)) {
          throw new StoreError(404, noCompanySignIn(domain), 'NO_COMPANY_SIGN_IN');
        }
        fail({ message: error.message, status: error.status ?? 400 });
      }
      if (!data?.url) throw new StoreError(502, 'Your company’s sign-in page did not answer. Try again.');
      location.assign(data.url);
    },
    async companySignInStatus() {
      const { data, error } = await db.rpc('company_sign_in_status');
      // Until the migration company_sign_in is applied the database has no such function (PGRST202): no company sign-in.
      if (error) return null;
      return readStatus(data);
    },
    async takeCompanyInvitations() {
      const { data, error } = await db.rpc('take_company_invitations');
      if (error?.code === 'PGRST202') return 0;
      if (error) fail(error);
      return typeof data === 'number' ? data : 0;
    },
    async moveToCompanySignIn(workspaceId, userId) {
      const { data, error } = await db.rpc('move_to_company_sign_in', { target_workspace: workspaceId, target_user: userId });
      if (error) {
        if (/^NO_COMPANY_ACCOUNT:/.test(error.message ?? '')) throw new StoreError(404, NO_COMPANY_ACCOUNT_YET, 'NO_COMPANY_ACCOUNT');
        fail(error);
      }
      const r = data as { moved?: number; left?: number } | null;
      return { moved: Number(r?.moved ?? 0), left: Number(r?.left ?? 0) };
    },

    async listWorkspaces() {
      const { data: auth } = await db.auth.getUser();
      if (!auth.user) throw new StoreError(401, 'Sign in again.');
      const { data, error } = await db
        .from('workspace_members')
        .select('role, job, can_approve, workspaces(id, name, organization_id, organizations(name, modules, created_by))')
        .eq('user_id', auth.user.id);
      if (error) fail(error);
      return (data ?? []).flatMap((m: any): Workspace[] => (m.workspaces ? [{
        id: m.workspaces.id, name: m.workspaces.name, organizationName: m.workspaces.organizations?.name ?? '',
        role: m.role, canApprove: Boolean(m.can_approve), job: m.job ?? null,
        organizationId: m.workspaces.organization_id, canAddWorkspace: m.workspaces.organizations?.created_by === auth.user!.id, ...(m.workspaces.organizations?.modules ? { modules: m.workspaces.organizations.modules } : {}),
      }] : [])).sort((a, b) => a.organizationName.localeCompare(b.organizationName) || a.name.localeCompare(b.name));
    },
    async createWorkspace(organizationId, name) {
      const { data, error } = await db.rpc('create_workspace', { target_organization: organizationId, workspace_name: name });
      if (error) fail(error);
      return data as string;
    },
    async setOrganizationModules(organizationId, modules) {
      const { data, error } = await db.rpc('set_organization_modules', { target_organization: organizationId, org_modules: modules });
      if (error) fail(error);
      return data as Module[];
    },
    async canCreateOrganization() {
      const { data, error } = await db.rpc('can_create_organization');
      if (error) fail(error);
      return data === true;
    },
    // Once an owner is listed (as on the live project) this is exactly the platform owner; on a new deployment
    // with none listed the section shows and the database still refuses to list anything.
    async isPlatformOwner() { return this.canCreateOrganization(); },
    async listWalkthroughRequests() {
      const { data, error } = await db.rpc('list_walkthrough_requests');
      if (error) fail(error);
      return (data ?? []) as WalkthroughRequest[];
    },
    async setWalkthroughRequestStatus(id, status) {
      const { error } = await db.rpc('set_walkthrough_request_status', { target: id, new_status: status });
      if (error) fail(error);
    },
    async noteWalkthroughReply(id) {
      const { error } = await db.rpc('note_walkthrough_reply', { target: id });
      if (error) fail(error);
    },
    async deleteWalkthroughRequest(id) {
      const { error } = await db.rpc('delete_walkthrough_request', { target: id });
      if (error) fail(error);
    },
    async createOrganization(organizationName, workspaceName) {
      const { data, error } = await db.rpc('create_organization', { organization_name: organizationName, workspace_name: workspaceName });
      if (error) fail(error);
      return { workspaceId: (data as any).workspaceId };
    },

    async getKeepFromAi(workspaceId) {
      // Any failed read is a failure, as every other read (fault 4, #383): keep_from_ai is applied. The whole row, so
      // that who and when read as nobody until keep_from_ai_who adds them. Every reader asks for `on`.
      const { data, error } = await db.from('workspace_settings').select('*').eq('workspace_id', workspaceId).maybeSingle();
      if (error) fail(error);
      return { on: keepFromStoreRead(data, null), ...switchedBy(data) };
    },
    async getSettings(workspaceId) {
      const { data, error } = await db.from('workspace_settings').select('assessment, updated_at').eq('workspace_id', workspaceId).maybeSingle();
      if (error) fail(error);
      return data ? { settings: settingsFrom(data.assessment), custom: true, updatedBy: null, updatedAt: data.updated_at } : { settings: { ...DEFAULT_SETTINGS }, custom: false, updatedBy: null, updatedAt: null };
    },
    async saveSettings(workspaceId, settings) {
      const valid = validateSettings(settings);
      const { data: auth } = await db.auth.getUser();
      if (!auth.user) throw new StoreError(401, 'Sign in again.');
      const { error } = await db.from('workspace_settings').upsert({ workspace_id: workspaceId, assessment: valid, updated_by: auth.user.id, updated_at: new Date().toISOString() }, { onConflict: 'workspace_id' });
      if (error) fail(error);
    },
    async setKeepFromAi(workspaceId, on) {
      const { data: auth } = await db.auth.getUser();
      if (!auth.user) throw new StoreError(401, 'Sign in again.');
      // Only the switch and the writer the row's rule asks for; who switched it and when are set by the database.
      // updated_at is left alone, so the assessment settings' own "changed" time does not move.
      const { data, error } = await db.from('workspace_settings')
        .upsert({ workspace_id: workspaceId, keep_from_ai: on, updated_by: auth.user.id }, { onConflict: 'workspace_id' })
        .select('*').single();
      if (error) fail(error);
      return { on: keepFromStoreRead(data, null), ...switchedBy(data) };
    },
    async getDocumentSettings(workspaceId) {
      const { data, error } = await db.from('document_settings').select('settings').eq('workspace_id', workspaceId).maybeSingle();
      if (error) fail(error);
      return documentSettingsFrom(data?.settings);
    },
    async saveDocumentSettings(workspaceId, settings) {
      const valid = { branding: validateBranding(settings.branding), layouts: settings.layouts };
      const { data: auth } = await db.auth.getUser();
      if (!auth.user) throw new StoreError(401, 'Sign in again.');
      const { error } = await db.from('document_settings').upsert({ workspace_id: workspaceId, settings: valid, updated_by: auth.user.id, updated_at: new Date().toISOString() }, { onConflict: 'workspace_id' });
      if (error) fail(error);
    },
    async listProcesses(workspaceId) {
      const { data, error } = await db.from('processes').select('id, workspace_id, name, description, updated_at, analyst_id, architect_id, approver_id')
        .eq('workspace_id', workspaceId).is('archived_at', null).order('updated_at', { ascending: false });
      if (error) fail(error);
      return (data ?? []).map(toProcess);
    },
    async createProcess(workspaceId, name) {
      const { data, error } = await db.from('processes').insert({ workspace_id: workspaceId, name: name.trim() })
        .select('id, workspace_id, name, description, updated_at, analyst_id, architect_id, approver_id').single();
      if (error) fail(error);
      return toProcess(data);
    },
    async getProcess(processId) {
      const { data, error } = await db.from('processes').select('id, workspace_id, name, description, updated_at, analyst_id, architect_id, approver_id').eq('id', processId).maybeSingle();
      if (error) fail(error);
      return data ? toProcess(data) : null;
    },

    async setProcessPeople(processId, p) {
      const { error } = await db.from('processes').update({ analyst_id: p.analystId, architect_id: p.architectId, approver_id: p.approverId }).eq('id', processId);
      if (error) fail(error);
    },

    async listRevisions(processId) {
      const { data, error } = await db.from('process_model_revisions')
        .select('id, rev_no, state, edit_seq, model_hash, based_on, created_at, updated_at, approved_at, approved_by')
        .eq('process_id', processId).order('rev_no', { ascending: false });
      if (error) fail(error);
      return (data ?? []).map(toRevision);
    },
    async getModel(revisionId) {
      const { data, error } = await db.from('process_model_revisions').select('model').eq('id', revisionId).maybeSingle();
      if (error) fail(error);
      return (data?.model as ProcessModel | undefined) ?? null;
    },
    async startDraft(processId): Promise<Draft> {
      const { data, error } = await db.rpc('model_start_draft', { target_process: processId });
      if (error) fail(error);
      const d = data as any;
      return { revisionId: d.revisionId, revNo: d.revNo, seq: Number(d.seq), model: d.model, modelHash: d.modelHash ?? null };
    },
    async savePatch(revisionId, expectedSeq, patch, origin, summary) {
      const { data, error } = await db.rpc('model_save_patch', { target_revision: revisionId, expected_seq: expectedSeq, patch, origin, summary });
      if (error) fail(error);
      return { seq: Number((data as any).seq) };
    },
    async versionStates(workspaceId, processId) {
      const { data, error } = await db.rpc('version_states', { target_workspace: workspaceId, target_process: processId ?? null });
      if (error) fail(error);
      return ((data as any[]) ?? []).map((r): VersionStateRow => ({
        processId: r.process_id,
        latest: r.latest_version_id ? { id: r.latest_version_id, number: Number(r.latest_number), approvedAt: r.latest_approved_at, approvedBy: r.latest_approved_by ?? null, approvedByName: r.latest_approved_by_name ?? null, keptAt: r.latest_kept_at ?? null } : null,
        approvedRevisionId: r.approved_revision_id ?? null, approvedRevNo: r.approved_rev_no === null || r.approved_rev_no === undefined ? null : Number(r.approved_rev_no),
        approvedHasVersion: Boolean(r.approved_has_version), processChanged: Boolean(r.process_changed),
        workspaceChanges: Array.isArray(r.workspace_changes) ? r.workspace_changes : [], changesSeen: Number(r.changes_seen ?? 0),
      }));
    },
    async approveVersion(i) {
      const { data, error } = await db.rpc('approve_version', {
        target_process: i.processId, target_revision: i.revisionId, expected_seq: i.expectedSeq, expected_version: i.expectedVersion, expected_changes: i.expectedChanges,
        reason: i.reason, documents: i.documents, fingerprints: i.fingerprints, look: i.look, changes: i.changes, inputs: i.inputs,
      });
      if (error) fail(error);
      return { versionId: (data as any).versionId, number: Number((data as any).number) };
    },
    async keepVersionAsReadsNow(i) {
      const { data, error } = await db.rpc('keep_version_as_reads_now', {
        target_process: i.processId, expected_version: i.expectedVersion, expected_changes: i.expectedChanges,
        reason: i.reason, documents: i.documents, fingerprints: i.fingerprints, look: i.look, changes: i.changes, inputs: i.inputs,
      });
      if (error) fail(error);
      return { versionId: (data as any).versionId, number: Number((data as any).number) };
    },
    async listVersions(processId) {
      const { data, error } = await db.from('approved_versions').select(VERSION_COLUMNS).eq('process_id', processId).order('number', { ascending: false });
      if (error) fail(error);
      return ((data as any[]) ?? []).map(versionFrom);
    },
    async listDraftChanges(processId) {
      const { data: proc, error: pe } = await db.from('processes').select('workspace_id').eq('id', processId).single();
      if (pe) fail(pe);
      const { data, error } = await db.from('draft_changes').select('id, process_id, kind, change, origin, items, item_count, actor, created_at')
        .eq('workspace_id', (proc as any).workspace_id).or(`process_id.eq.${processId},process_id.is.null`)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(DRAFT_CHANGES_SHOWN);
      if (error) fail(error);
      return ((data as any[]) ?? []).map(r => ({
        id: Number(r.id), processId: r.process_id ?? null, kind: r.kind, change: r.change, origin: r.origin,
        items: Array.isArray(r.items) ? r.items : [], itemCount: Number(r.item_count ?? 1), actor: r.actor ?? null, createdAt: r.created_at,
      }));
    },
    async getVersionPrints(versionId) {
      const { data, error } = await db.from('approved_versions').select('workspace_id, fingerprints, inputs, look_fingerprint').eq('id', versionId).single();
      if (error) fail(error);
      const v = data as any;
      return { fingerprints: v.fingerprints ?? {}, inputs: v.inputs && Object.keys(v.inputs).length ? v.inputs : null, lookFingerprint: v.look_fingerprint };
    },
    async getVersionLook(versionId) {
      const { data, error } = await db.from('approved_versions').select('workspace_id, look_fingerprint').eq('id', versionId).single();
      if (error) fail(error);
      return lookOf((data as any).workspace_id, (data as any).look_fingerprint);
    },
    async getVersion(versionId) {
      const { data, error } = await db.from('approved_versions').select(`${VERSION_COLUMNS}, workspace_id, documents, look_fingerprint`).eq('id', versionId).single();
      if (error) fail(error);
      const v = data as any;
      return { ...versionFrom(v), kept: readKept(v.documents), look: await lookOf(v.workspace_id, v.look_fingerprint) };
    },
    async listSources(processId) {
      const { data, error } = await db.from('process_sources').select(SOURCE_COLUMNS)
        .eq('process_id', processId).order('created_at', { ascending: true });
      if (error) fail(error);
      return (data ?? []).map(toSource);
    },
    async getSourceSegments(sourceId) {
      const { data, error } = await db.from('process_sources').select('segments').eq('id', sourceId).maybeSingle();
      if (error) fail(error);
      if (!data) throw new StoreError(404, 'Source not found.');
      return data.segments as any;
    },
    async listSourceSegments(processId) {
      // Twenty sources a request: a source's text can be large, so a page stays a few megabytes at most.
      const rows = await allPages<any>((from, to) => db.from('process_sources').select('id, segments').eq('process_id', processId).order('created_at').order('id').range(from, to), 20);
      return Object.fromEntries(rows.map(r => [r.id as string, r.segments]));
    },
    async addSource(processId, input) {
      const process = await this.getProcess(processId);
      if (!process) throw new StoreError(404, 'Process not found.');
      const { data, error } = await db.from('process_sources').insert({
        workspace_id: process.workspaceId, process_id: processId, source_key: input.key, title: input.title.trim().slice(0, 200) || 'Untitled source',
        file_name: input.fileName.slice(0, 300), format: input.format, kind: input.kind, segments: input.segments, inferred: input.inferred,
        warnings: input.warnings.slice(0, 50), byte_size: input.byteSize,
      }).select(SOURCE_COLUMNS).single();
      // Another source took the key first (the table keeps one per process): said by its code, not the database's words.
      if (error?.code === '23505') throw new StoreError(409, SOURCE_KEY_TAKEN_WORDS, SOURCE_KEY_TAKEN);
      if (error) fail(error);
      return { ...toSource(data), segmentCount: input.segments.length };
    },
    async archiveSource(sourceId) {
      const { error } = await db.from('process_sources').update({ archived_at: new Date().toISOString() }).eq('id', sourceId);
      if (error) fail(error);
    },
    aiAvailable: true,
    async readFlowchartImage(workspaceId, dataUrl) {
      const r = await call('journey-ai', { action: 'run', workspaceId, task: 'readFlowchart', image: dataUrl });
      return r.data;
    },
    async transcribe(workspaceId, audio) {
      const r = await call('journey-ai', { action: 'transcribe', workspaceId, audio });
      return String(r.text ?? '');
    },
    async startExtraction(workspaceId, processId, sourceIds) {
      const r = await call('journey-extract', { action: 'create', workspaceId, processId, sourceIds });
      return { runId: r.runId };
    },
    async lookAtExtraction(runId) {
      await call('journey-extract', { action: 'look', runId });
    },
    async runAiTask(workspaceId, task, segments) {
      const r = await call('journey-ai', { action: 'run', workspaceId, task, segments });
      const u = r.usage as { input?: number; output?: number } | undefined;
      return { data: r.data, usage: u ? { input: Number(u.input) || 0, output: Number(u.output) || 0 } : undefined, held: heldFrom(r.held) };
    },
    async getSourceLook(processId) {
      const { data, error } = await db.from('process_source_looks').select('look, dismissed, version').eq('process_id', processId).maybeSingle();
      if (error) fail(error);
      if (!data) return null;
      const look = data.look && typeof data.look === 'object' && typeof (data.look as any).sources === 'string' ? data.look : null;
      return { look, dismissed: Array.isArray(data.dismissed) ? data.dismissed.filter((k: unknown) => typeof k === 'string') : [], version: Number(data.version) };
    },
    async saveSourceLook(processId, workspaceId, next, version) {
      const row = { look: next.look ?? {}, dismissed: next.dismissed };
      if (version === null) {
        const { data, error } = await db.from('process_source_looks').insert({ process_id: processId, workspace_id: workspaceId, ...row }).select('version').maybeSingle();
        // Another page added it first: read again.
        if (error?.code === '23505') return null;
        if (error) fail(error);
        return Number(data?.version ?? 1);
      }
      // Only a write on the version that was read goes through; the database counts it.
      const { data, error } = await db.from('process_source_looks').update(row).eq('process_id', processId).eq('version', version).select('version');
      if (error) fail(error);
      return data && data.length ? Number(data[0].version) : null;
    },
    async getDiscoverySession(processId) {
      const { data, error } = await db.from('discovery_sessions').select(SESSION_COLUMNS).eq('process_id', processId).eq('status', 'open').maybeSingle();
      if (error) fail(error);
      return data ? sessionFrom(data) : null;
    },
    async startDiscoverySession(processId, workspaceId, state) {
      const { data, error } = await db.from('discovery_sessions').insert({ process_id: processId, workspace_id: workspaceId, state }).select(SESSION_COLUMNS).single();
      // Another page started one first (one open session per process): read that one.
      if (error?.code === '23505') return null;
      if (error) fail(error);
      return sessionFrom(data);
    },
    async saveDiscoverySession(sessionId, state, version) {
      return sessionWrite(db.from('discovery_sessions').update({ state, version }).eq('id', sessionId).eq('version', version).select('version'));
    },
    async finishDiscoverySession(sessionId, version) {
      return sessionWrite(db.from('discovery_sessions').update({ status: 'finished', version }).eq('id', sessionId).eq('version', version).select('version'));
    },
    async getAssessmentDecisions(processId) {
      const { data, error } = await db.from('assessments').select('overrides').eq('process_id', processId).order('updated_at', { ascending: false }).limit(1).maybeSingle();
      if (error) fail(error);
      return decisionsFromEntries(data?.overrides);
    },
    async getAssessmentRead(processId) {
      const { data, error } = await db.from('assessments').select('overrides, model_revision_id, updated_at').eq('process_id', processId).order('updated_at', { ascending: false }).limit(1).maybeSingle();
      if (error) fail(error);
      return { decisions: decisionsFromEntries(data?.overrides), stamp: data ? { revisionId: data.model_revision_id as string, at: data.updated_at as string } : null };
    },
    async saveAssessment(processId, input) {
      const process = await this.getProcess(processId);
      if (!process) throw new StoreError(404, 'Process not found.');
      const row = {
        workspace_id: process.workspaceId, process_id: processId, model_revision_id: input.revisionId, model_hash: input.modelHash,
        rules_version: input.rulesVersion, result: input.result, overrides: decisionsToEntries(input.decisions), is_stale: false,
      };
      if (input.read !== undefined) {
        // A person's save (block 1 of 10 December): the row it read must still be the latest, unchanged. The database
        // stamps updated_at itself (assessments_touch), so the update writes only while the stamp matches.
        const { data: latest, error: e0 } = await db.from('assessments').select('model_revision_id, updated_at').eq('process_id', processId).order('updated_at', { ascending: false }).limit(1).maybeSingle();
        if (e0) fail(e0);
        const now = latest ? `${latest.model_revision_id}@${latest.updated_at}` : null;
        if ((input.read ? `${input.read.revisionId}@${input.read.at}` : null) !== now) throw changedMeanwhile();
        if (input.read && input.read.revisionId === input.revisionId) {
          const { data, error } = await db.from('assessments').update(row).eq('model_revision_id', input.revisionId).eq('updated_at', input.read.at).select('updated_at');
          if (error) fail(error);
          if (!data?.length) throw changedMeanwhile();
          return { revisionId: input.revisionId, at: data[0]!.updated_at as string };
        }
        const { data, error } = await db.from('assessments').insert(row).select('updated_at').single();
        if (takenMeanwhile(error)) throw changedMeanwhile();
        if (error) fail(error);
        return { revisionId: input.revisionId, at: data.updated_at as string };
      }
      const { data, error } = await db.from('assessments').upsert(row, { onConflict: 'model_revision_id' }).select('updated_at').single();
      if (error) fail(error);
      return { revisionId: input.revisionId, at: data.updated_at as string };
    },
    async listRequirements(processId) {
      const { data, error } = await db.from('requirements').select('code, requirement_type, statement, rationale, priority, acceptance_criteria, links, origin, derivation_key, state, user_edited, sort_order').eq('process_id', processId).order('sort_order');
      if (error) fail(error);
      return (data ?? []).map((r: any): StoredRequirement => {
        const l = r.links ?? {};
        return { code: r.code, kind: REQ_KIND[r.requirement_type as keyof typeof REQ_KIND], key: r.derivation_key, category: l.category ?? 'user', title: l.title ?? r.code, statement: r.statement, rationale: r.rationale, priority: r.priority, acceptance: r.acceptance_criteria ?? [], stepIds: l.stepIds ?? [], ruleIds: l.ruleIds ?? [], exceptionIds: l.exceptionIds ?? [], traces: l.traces ?? [], gaps: l.gaps ?? [], origin: r.origin, edited: r.user_edited, state: r.state, order: r.sort_order, baseHash: l.baseHash ?? null, ...(typeof l.retiredReason === 'string' ? { retiredReason: l.retiredReason } : {}) };
      });
    },
    async listRequirementCodes(workspaceId) {
      const rows = await allPages<any>((from, to) => db.from('requirements').select('process_id, code, statement, state').eq('workspace_id', workspaceId).order('process_id').order('sort_order').order('id').range(from, to));
      const by = groupBy(rows, r => r.process_id as string);
      return Object.fromEntries(Object.entries(by).map(([p, rs]) => [p, rs.map(r => ({ code: r.code, statement: r.statement, state: r.state }))]));
    },
    async listProcessFacts(workspaceId) {
      // Not there until the migration process_list_facts is applied: the database answers that it has no such function
      // (PGRST202), and the lists read each process as before.
      let missing = false;
      let rows: any[];
      // The models this page already holds for the workspace, as they were when the read began: a read that ends
      // meanwhile replaces what is held, never what this read puts back.
      const kept: KeptModels = held.get(workspaceId) ?? new Map();
      const keptArg = keptArgument(kept);
      try {
        // A function returning rows answers a list, as a table does; supabase-js types an rpc's answer as one row or a list.
        // With nothing held, `kept` is not sent, so the call is the same as before this change.
        rows = await readAllPages<any>((from, to) => db.rpc('process_list_facts', { target_workspace: workspaceId, ...(kept.size ? { kept: keptArg } : {}) }).select('id, facts').order('id').range(from, to) as unknown as PromiseLike<{ data: any[] | null; error: unknown }>, e => {
          if ((e as { code?: string } | null)?.code === 'PGRST202') { missing = true; throw e; }
          return fail(e as Parameters<typeof fail>[0]);
        }, PROCESS_FACTS_PAGE);
      } catch (e) { if (missing) return null; throw e; }
      // Put back the models left out; a process whose model cannot be put back is left out of the map, so it is read alone.
      const whole = rows.map(r => ({ id: r.id as string, row: withKeptModels(r.facts as ProcessListRow, kept) }));
      held.delete(workspaceId);
      held.set(workspaceId, keepFrom(whole.flatMap(w => (w.row ? [w.row] : []))));
      while (held.size > HELD_WORKSPACES) held.delete(held.keys().next().value as string);
      return new Map(whole.flatMap((w): [string, ProcessListRead][] => (w.row ? [[w.id, processListFrom(w.row)]] : [])));
    },
    async listProjects(workspaceId) {
      // A board's own columns since migration board_columns; before it is applied, the boards are read as before,
      // without them, and the board offers no Columns setting (journey/pages/BoardColumns.tsx).
      const read = (cols: string) => db.from('delivery_projects').select(cols).eq('workspace_id', workspaceId).is('archived_at', null).order('created_at');
      let { data, error } = await read('id, name, description, board_columns');
      if (error && noColumn(error)) ({ data, error } = await read('id, name, description'));
      if (error) fail(error);
      return ((data ?? []) as any[]).map(p => ({ id: p.id, name: p.name, description: p.description, ...('board_columns' in p ? { boardColumns: p.board_columns ? columnsOf(p.board_columns) : null } : {}) }));
    },
    async saveBoardColumns(projectId, columns) {
      const { data, error } = await db.from('delivery_projects').update({ board_columns: columns }).eq('id', projectId).select('board_columns');
      if (error && noColumn(error)) throw new StoreError(501, 'This database cannot keep a board\'s own columns yet.');
      // The shape is checked on the page first (checkColumns); a refusal here is the database's CHECK, in words.
      if (error?.code === '23514') throw new StoreError(400, 'These columns could not be saved: they are not a shape the board takes.');
      if (error) fail(error);
      if (!data?.length) throw new StoreError(403, 'Changing the columns needs the editor or admin role.');
      return columnsOf(data[0]!.board_columns);
    },
    async createProject(workspaceId, name) {
      const { data, error } = await db.from('delivery_projects').insert({ workspace_id: workspaceId, name }).select('id, name, description').single();
      if (error) fail(error);
      return data as any;
    },
    async confirmProposals(processId, projectId, keys) {
      const { data, error } = await db.rpc('confirm_proposals', { target_process: processId, target_project: projectId, proposal_keys: keys });
      if (error) fail(error);
      return data as { created: number; skipped: number };
    },
    async listWorkItems(projectId) {
      // Page by page, so a board past the server's 1,000 rows a request is read whole (block 3 of 12 to 13 December 2026).
      const rows = await allPages<any>((from, to) => db.from('delivery_work_items').select(ITEM_COLUMNS).eq('project_id', projectId).order('sort_order').order('id').range(from, to));
      return rows.map(itemFrom);
    },
    async listBoardCards(projectId) {
      const rows = await allPages<any>((from, to) => db.from('delivery_work_items').select(CARD_COLUMNS).eq('project_id', projectId).order('sort_order').order('id').range(from, to), CARD_PAGE);
      return rows.map(r => asCard(itemFrom({ ...r, description: '', acceptance_criteria: [] })));
    },
    async getWorkItem(itemId) {
      const { data, error } = await db.from('delivery_work_items').select(ITEM_COLUMNS).eq('id', itemId).maybeSingle();
      if (error) fail(error);
      return data ? itemFrom(data) : null;
    },
    async listOwnWorkItems(projectIds, userId) {
      if (!projectIds.length) return [];
      const rows = await allPages<any>((from, to) => db.from('delivery_work_items').select(ITEM_COLUMNS).in('project_id', projectIds).eq('owner_id', userId).order('sort_order').order('id').range(from, to));
      return rows.map(itemFrom);
    },
    async listMembers(workspaceId) {
      const { data: rows, error } = await db.from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId);
      if (error) fail(error);
      const ids = (rows ?? []).map(r => r.user_id as string);
      if (!ids.length) return [];
      const { data: profiles, error: e2 } = await db.from('profiles').select('id, display_name').in('id', ids);
      if (e2) fail(e2);
      const name = new Map((profiles ?? []).map(p => [p.id as string, (p.display_name as string).trim()]));
      return (rows ?? []).map(r => ({ userId: r.user_id as string, name: name.get(r.user_id as string) || 'Unnamed member', role: r.role as Member['role'] })).sort((a, b) => a.name.localeCompare(b.name));
    },
    async listPeople(workspaceId) {
      const { data, error } = await db.rpc('list_people', { target_workspace: workspaceId });
      if (error) fail(error);
      const d = data as { members: any[]; invites: any[]; companySignIn?: { required?: unknown; domains?: unknown } | null };
      // Where the organization has company sign-in (migration company_sign_in): how each signs in, who can be moved.
      const company = d.companySignIn && typeof d.companySignIn === 'object'
        ? { required: d.companySignIn.required === true, domains: Array.isArray(d.companySignIn.domains) ? d.companySignIn.domains.filter((x): x is string => typeof x === 'string') : [] }
        : null;
      return {
        members: d.members.map((m): Person => ({
          userId: m.userId, name: m.name, email: m.email ?? null, role: m.role, job: m.job ?? null, canApprove: Boolean(m.canApprove), since: m.since,
          ...(company ? { signIn: readKind(m.signIn), movable: m.movable === true } : {}),
        })),
        invites: d.invites.map((i): Invite => ({ email: i.email, role: i.role, job: i.job ?? null, canApprove: Boolean(i.canApprove), at: i.at })),
        companySignIn: company,
      };
    },
    async invitePerson(workspaceId, email, r) {
      const { data, error } = await db.rpc('invite_member', { target_workspace: workspaceId, member_email: email, member_role: r.access, member_job: r.job, member_can_approve: r.canApprove });
      if (error) fail(error);
      return { state: (data as { state: 'member' | 'invited' }).state };
    },
    async changePerson(workspaceId, userId, r) {
      const { error } = await db.rpc('change_member', { target_workspace: workspaceId, target_user: userId, member_role: r.access, member_job: r.job, member_can_approve: r.canApprove });
      if (error) fail(error);
    },
    async removePerson(workspaceId, userId) {
      const { error } = await db.rpc('remove_member', { target_workspace: workspaceId, target_user: userId });
      if (error) fail(error);
    },
    async sendInviteEmail(workspaceId, email) {
      await call('journey-invite', { workspaceId, email });
    },
    async getWorkspaceAi(workspaceId) {
      const { data, error } = await db.from('workspace_ai_settings')
        .select('provider, model, endpoint, key_hint, updated_at, last_used_at, last_tested_at, last_test_ok').eq('workspace_id', workspaceId).maybeSingle();
      if (error) fail(error);
      return data ? {
        provider: data.provider, model: data.model, endpoint: data.endpoint ?? null, keyHint: data.key_hint, updatedAt: data.updated_at,
        lastUsedAt: data.last_used_at ?? null, lastTestedAt: data.last_tested_at ?? null, lastTestOk: data.last_test_ok ?? null,
      } : null;
    },
    async saveWorkspaceAi(workspaceId, input) {
      const { error } = await db.rpc('set_workspace_ai', { target_workspace: workspaceId, ai_provider: input.provider, ai_model: input.model, ai_endpoint: input.endpoint, api_key: input.apiKey ?? null });
      if (error) fail(error);
    },
    async clearWorkspaceAi(workspaceId) {
      const { error } = await db.rpc('clear_workspace_ai', { target_workspace: workspaceId });
      if (error) fail(error);
    },
    async testWorkspaceAi(workspaceId) {
      const r = await call('journey-ai', { action: 'health', workspaceId });
      return { model: String(r?.model ?? ''), source: r?.source === 'workspace' ? 'workspace' : 'platform' };
    },
    async getMyName() {
      const { data: auth } = await db.auth.getUser();
      if (!auth.user) return null;
      const { data, error } = await db.from('profiles').select('display_name').eq('id', auth.user.id).maybeSingle();
      if (error || !data) return null;
      return String(data.display_name ?? '').trim();
    },
    async setMyName(raw) {
      const checked = checkName(raw);
      if (!checked.ok) throw new StoreError(422, checked.reason, 'NAME_INVALID');
      const { data: auth } = await db.auth.getUser();
      if (!auth.user) throw new StoreError(401, 'Sign in again to change your name.');
      // The row policy lets a person update only their own row; the database trims and checks the name again.
      const { data, error } = await db.from('profiles').update({ display_name: checked.name }).eq('id', auth.user.id).select('display_name').maybeSingle();
      if (error) {
        if (error.code === '23514' || /NAME_INVALID/.test(error.message ?? '')) throw new StoreError(422, NAME_WORDS.refused, 'NAME_INVALID');
        fail(error);
      }
      if (!data) throw new StoreError(404, 'Your profile could not be found. Sign out and in again.');
      return String(data.display_name).trim();
    },
    async getNeedsEmail() {
      const { data: auth } = await db.auth.getUser();
      if (!auth.user) return null;
      const { data, error } = await db.from('notification_settings').select('needs_email').eq('user_id', auth.user.id).maybeSingle();
      if (error) return null; // not available (yet): the page leaves the choice out
      return data ? Boolean(data.needs_email) : true; // no row yet: on, as for everyone
    },
    async setNeedsEmail(on) {
      const { error } = await db.rpc('set_needs_email', { email_on: on });
      if (error) fail(error);
    },
    async getAiAllowance(workspaceId) {
      const a = await call('journey-ai', { action: 'allowance', workspaceId }).catch(() => null);
      return a?.ok ? {
        source: a.source === 'workspace' ? 'workspace' : 'platform',
        budget: typeof a.budget === 'number' ? a.budget : null,
        used: typeof a.used === 'number' ? a.used : null,
      } : null;
    },
    async getAiUseReport(workspaceId, fromMonth) {
      const { data, error } = await db.rpc('ai_use_report', { target_workspace: workspaceId, from_month: fromMonth });
      // Until the migration ai_use_report is applied the database has no such function (PGRST202): this month is read
      // row by row as "AI use this month" reads it, with the month's readings, and the page says so.
      if (error?.code === 'PGRST202' || (error && /ai_use_report/.test(error.message ?? '') && /find|exist/i.test(error.message ?? ''))) {
        const now = new Date();
        const from = monthStart(now).toISOString();
        const [usage, runs] = await Promise.all([
          this.getAiUsage(workspaceId),
          db.from('extraction_runs').select(EXTRACTION_USE_COLUMNS)
            .eq('workspace_id', workspaceId).eq('kind', 'process').gte('created_at', from).limit(1000),
        ]);
        if (runs.error) fail(runs.error);
        // Two links join a run to its process, so the names are read apart rather than embedded.
        const ids = [...new Set((runs.data ?? []).map((r: any) => r.process_id as string))];
        const named = ids.length ? await db.from('processes').select('id, name').in('id', ids) : { data: [], error: null };
        if (named.error) fail(named.error);
        const names = new Map((named.data ?? []).map((p: any) => [p.id as string, p.name as string]));
        const readings = (runs.data ?? []).map((r: any) => ({ createdAt: r.created_at, processId: r.process_id, process: names.get(r.process_id) ?? 'A process no longer here',
          status: r.status, inputTokens: Number(r.input_tokens) || 0, outputTokens: Number(r.output_tokens) || 0 }));
        return reportFromThisMonth(usage.rows, readings, now, usage.partial);
      }
      if (error) fail(error);
      const report = readUseReport(data);
      if (!report) throw new StoreError(500, 'The AI use report could not be read.');
      return report;
    },
    async getAiUsage(workspaceId) {
      // The server returns at most a set number of rows per request (1,000 by default) and says nothing when it
      // stops there, so the month is read page by page until a page comes back short (finding F11 of the
      // outside review). Past USAGE_PAGES.max rows the page says the figures cover the most recent ones.
      const from = monthStart(new Date()).toISOString();
      const readAll = async () => {
        const all: any[] = [];
        for (let at = 0; at < USAGE_PAGES.max; at += USAGE_PAGES.size) {
          const { data, error } = await db.from('ai_usage').select('created_at, task, user_id, input_tokens, output_tokens, status, key_source')
            .eq('workspace_id', workspaceId).gte('created_at', from).order('created_at', { ascending: false }).order('id', { ascending: false })
            .range(at, at + USAGE_PAGES.size - 1);
          if (error) fail(error);
          all.push(...(data ?? []));
          if (!usageMorePages(data?.length ?? 0)) return { rows: all, partial: false };
        }
        return { rows: all, partial: true };
      };
      const [read, allowance] = await Promise.all([readAll(), call('journey-ai', { action: 'allowance', workspaceId }).catch(() => null)]);
      const data = read.rows;
      const rows = (data ?? []).map((r: any) => ({
        createdAt: r.created_at, task: r.task, userId: r.user_id ?? null, inputTokens: Number(r.input_tokens) || 0,
        outputTokens: Number(r.output_tokens) || 0, status: r.status, keySource: r.key_source === 'workspace' ? 'workspace' as const : 'platform' as const,
      }));
      return {
        rows,
        partial: read.partial,
        allowance: allowance?.ok ? {
          source: allowance.source === 'workspace' ? 'workspace' : 'platform',
          budget: typeof allowance.budget === 'number' ? allowance.budget : null,
          used: typeof allowance.used === 'number' ? allowance.used : null,
        } : null,
        keyTrouble: allowance?.ok && allowance.keyTrouble && typeof allowance.keyTrouble.at === 'string'
          ? {
            at: allowance.keyTrouble.at, kind: allowance.keyTrouble.kind === 'no_credit' ? 'no_credit' : 'refused',
            workedAgainAt: typeof allowance.keyTrouble.workedAgainAt === 'string' ? allowance.keyTrouble.workedAgainAt : null,
          } : null,
      };
    },
    async cancelInvite(workspaceId, email) {
      const { error } = await db.rpc('cancel_invite', { target_workspace: workspaceId, invite_email: email });
      if (error) fail(error);
    },
    async auditLog(workspaceId) {
      const { data, error } = await db.rpc('workspace_audit_log', { target_workspace: workspaceId });
      if (error) fail(error);
      return (data ?? []) as AuditEntry[];
    },
    async updateWorkItem(id, e, readAt) {
      const row: Record<string, unknown> = {};
      if (e.title !== undefined) row.title = e.title;
      if (e.description !== undefined) row.description = e.description;
      if (e.status !== undefined) row.status = e.status;
      if (e.priority !== undefined) row.priority = e.priority;
      if (e.ownerId !== undefined) row.owner_id = e.ownerId;
      if (e.estimateHours !== undefined) row.estimate_hours = e.estimateHours;
      if (e.startDate !== undefined) row.start_date = e.startDate;
      if (e.dueDate !== undefined) row.due_date = e.dueDate;
      if (e.parentId !== undefined) row.parent_id = e.parentId;
      if (e.labels !== undefined) row.labels = e.labels;
      if (e.sprintId !== undefined) row.sprint_id = e.sprintId;
      if (!readAt) {
        const { data, error } = await db.from('delivery_work_items').update(row).eq('id', id).select(ITEM_COLUMNS).single();
        if (error) fail(error);
        return itemFrom(data);
      }
      // Written only while the stamp the page read still stands (delivery_work_items_touch moves it on every update).
      const { data, error } = await db.from('delivery_work_items').update(row).eq('id', id).eq('updated_at', readAt).select(ITEM_COLUMNS);
      if (error) fail(error);
      if (data?.length) return itemFrom(data[0]);
      const { data: still } = await db.from('delivery_work_items').select('id, updated_at').eq('id', id).maybeSingle();
      if (!still) throw new StoreError(409, 'Someone else removed this first.', 'GONE');
      if (still.updated_at !== readAt) throw changedMeanwhile();
      throw new StoreError(403, 'Changing an item needs the editor or admin role.');
    },
    async createWorkItem(projectId, n) {
      const { data: project, error: e1 } = await db.from('delivery_projects').select('workspace_id').eq('id', projectId).single();
      if (e1) fail(e1);
      const { data, error } = await db.from('delivery_work_items').insert({
        workspace_id: project.workspace_id, project_id: projectId, item_type: n.type, title: n.title, description: n.description,
        parent_id: n.parentId, owner_id: n.ownerId, priority: n.priority, estimate_hours: n.estimateHours, start_date: n.startDate,
        due_date: n.dueDate, status: n.status, sort_order: n.sortOrder, labels: n.labels,
      }).select(ITEM_COLUMNS).single();
      if (error) fail(error);
      return itemFrom(data);
    },
    async deleteWorkItem(id) {
      const { data, error } = await db.from('delivery_work_items').delete().eq('id', id).select('id');
      if (error) fail(error);
      if (!data?.length) return refusedOrGone(db.from('delivery_work_items').select('id').eq('id', id).maybeSingle(), 'This item could not be deleted. Deleting needs the editor or admin role.');
    },
    async listComments(workItemId) {
      const { data, error } = await db.from('delivery_work_item_comments').select(COMMENT_COLUMNS).eq('work_item_id', workItemId).order('created_at');
      if (error) fail(error);
      return (data ?? []).map(commentFrom);
    },
    async addComment(workItemId, body) {
      const { data: item, error: e1 } = await db.from('delivery_work_items').select('workspace_id').eq('id', workItemId).single();
      if (e1) fail(e1);
      const { data, error } = await db.from('delivery_work_item_comments').insert({ workspace_id: item.workspace_id, work_item_id: workItemId, body }).select(COMMENT_COLUMNS).single();
      if (error) fail(error);
      return commentFrom(data);
    },
    async editComment(id, body) {
      const { data, error } = await db.from('delivery_work_item_comments').update({ body }).eq('id', id).select(COMMENT_COLUMNS);
      if (error) fail(error);
      if (!data?.length) return refusedOrGone(db.from('delivery_work_item_comments').select('id').eq('id', id).maybeSingle(), 'Only the person who wrote a comment can edit it.');
      return commentFrom(data[0]);
    },
    async deleteComment(id) {
      const { data, error } = await db.from('delivery_work_item_comments').delete().eq('id', id).select('id');
      if (error) fail(error);
      if (!data?.length) return refusedOrGone(db.from('delivery_work_item_comments').select('id').eq('id', id).maybeSingle(), 'Only the person who wrote a comment, or an admin, can delete it.');
    },
    async listApplications(workspaceId) {
      const { data, error } = await db.from('workspace_applications').select(APP_COLUMNS).eq('workspace_id', workspaceId).order('name');
      if (error) fail(error);
      return (data ?? []).map(applicationFrom);
    },
    async saveApplication(workspaceId, input, id) {
      const { data: rows, error: e0 } = await db.from('workspace_applications').select('id, name, aliases').eq('workspace_id', workspaceId);
      if (e0) fail(e0);
      const v = validateApplication(input, (rows ?? []).map(r => ({ id: r.id, name: r.name, aliases: r.aliases ?? [] })), id);
      const row = { name: v.name, aliases: v.aliases, kind: v.kind, access: v.access, ui_allowed: v.uiAllowed, remote: v.remote, notes: v.notes };
      const q = id ? db.from('workspace_applications').update(row).eq('id', id) : db.from('workspace_applications').insert({ workspace_id: workspaceId, ...row });
      const { data, error } = await q.select(APP_COLUMNS);
      if (error) {
        if ((error as { code?: string }).code === '23505') throw new StoreError(409, `"${v.name}" is already on the list.`);
        fail(error);
      }
      if (!data?.length) { if (id) return refusedOrGone(db.from('workspace_applications').select('id').eq('id', id).maybeSingle(), 'Changing the applications list needs the editor or admin role.'); throw new StoreError(403, 'Changing the applications list needs the editor or admin role.'); }
      return applicationFrom(data[0]);
    },
    async deleteApplication(id) {
      const { data, error } = await db.from('workspace_applications').delete().eq('id', id).select('id');
      if (error) fail(error);
      if (!data?.length) return refusedOrGone(db.from('workspace_applications').select('id').eq('id', id).maybeSingle(), 'Changing the applications list needs the editor or admin role.');
    },
    async listSprints(projectId) {
      const { data, error } = await db.from('delivery_sprints').select(SPRINT_COLUMNS).eq('project_id', projectId).order('created_at');
      if (error) fail(error);
      return (data ?? []).map(sprintFrom);
    },
    async createSprint(projectId, v) {
      const { data: project, error: e1 } = await db.from('delivery_projects').select('workspace_id').eq('id', projectId).single();
      if (e1) fail(e1);
      const { data, error } = await db.from('delivery_sprints').insert({ workspace_id: project.workspace_id, project_id: projectId, name: v.name, goal: v.goal, starts_on: v.startsOn, ends_on: v.endsOn }).select(SPRINT_COLUMNS).single();
      if (error) fail(error);
      return sprintFrom(data);
    },
    async updateSprint(id, v) {
      const row: Record<string, unknown> = {};
      if (v.name !== undefined) row.name = v.name;
      if (v.goal !== undefined) row.goal = v.goal;
      if (v.startsOn !== undefined) row.starts_on = v.startsOn;
      if (v.endsOn !== undefined) row.ends_on = v.endsOn;
      if (v.state !== undefined) row.state = v.state;
      const { data, error } = await db.from('delivery_sprints').update(row).eq('id', id).select(SPRINT_COLUMNS);
      if (error) {
        if ((error as { code?: string }).code === '23505') throw new StoreError(409, 'Another sprint is already running on this board. Complete it first.');
        fail(error);
      }
      if (!data?.length) return refusedOrGone(db.from('delivery_sprints').select('id').eq('id', id).maybeSingle(), 'Changing a sprint needs the editor or admin role.');
      return sprintFrom(data[0]);
    },
    async closeSprint(id, moveTo) {
      const { data, error } = await db.rpc('close_sprint', { target_sprint: id, move_to: moveTo });
      if (error) fail(error);
      return Number(data ?? 0);
    },
    async deleteSprint(id) {
      const { data, error } = await db.from('delivery_sprints').delete().eq('id', id).select('id');
      if (error) fail(error);
      if (!data?.length) return refusedOrGone(db.from('delivery_sprints').select('id').eq('id', id).maybeSingle(), 'Deleting a sprint needs the editor or admin role.');
    },
    async importWorkItems(projectId, planned) {
      if (!planned.length) return 0;
      const { data: project, error: e1 } = await db.from('delivery_projects').select('workspace_id').eq('id', projectId).single();
      if (e1) fail(e1);
      const { data: last, error: e2 } = await db.from('delivery_work_items').select('sort_order').eq('project_id', projectId).order('sort_order', { ascending: false }).limit(1);
      if (e2) fail(e2);
      const base = Number(last?.[0]?.sort_order ?? 0);
      const ids = planned.map(() => crypto.randomUUID());
      // One statement: the parent links are checked at its end, so the import lands whole or not at all.
      const { error } = await db.from('delivery_work_items').insert(planned.map((p, n) => ({
        id: ids[n], workspace_id: project.workspace_id, project_id: projectId, parent_id: p.parent === null ? null : ids[p.parent], item_type: p.type,
        title: p.title, description: p.description, status: p.status, priority: p.priority, owner_id: p.ownerId, estimate_hours: p.estimateHours,
        start_date: p.startDate, due_date: p.dueDate, labels: p.labels, sort_order: base + n + 1,
      })));
      if (error) fail(error);
      return planned.length;
    },
    async listItemHistory(workItemId) {
      const { data, error } = await db.from('delivery_work_item_events').select('id, work_item_id, actor_id, kind, field, old_value, new_value, created_at').eq('work_item_id', workItemId).order('id', { ascending: false }).limit(200);
      if (error) fail(error);
      return (data ?? []).map((r: any): ItemEvent => ({ id: String(r.id), workItemId: r.work_item_id, actorId: r.actor_id, kind: r.kind, field: r.field, oldValue: r.old_value, newValue: r.new_value, createdAt: r.created_at }));
    },
    async listWorkspaceActivity(workspaceId) {
      const [comments, events] = await Promise.all([
        allPages<any>((from, to) => db.from('delivery_work_item_comments').select(COMMENT_COLUMNS).eq('workspace_id', workspaceId).order('created_at').order('id').range(from, to)),
        allPages<any>((from, to) => db.from('delivery_work_item_events').select('id, work_item_id, actor_id, kind, field, old_value, new_value, created_at').eq('workspace_id', workspaceId).order('id', { ascending: false }).range(from, to)),
      ]);
      const history = groupBy(events, r => r.work_item_id as string);
      return {
        comments: Object.fromEntries(Object.entries(groupBy(comments, r => r.work_item_id as string)).map(([k, rs]) => [k, rs.map(commentFrom)])),
        // The newest 200 of each item, as listItemHistory reads them.
        history: Object.fromEntries(Object.entries(history).map(([k, rs]) => [k, rs.slice(0, 200).map((r): ItemEvent => ({ id: String(r.id), workItemId: r.work_item_id, actorId: r.actor_id, kind: r.kind, field: r.field, oldValue: r.old_value, newValue: r.new_value, createdAt: r.created_at }))])),
      };
    },
    async listProposals(processId) {
      const { data, error } = await db.from('work_item_proposals').select('derivation_key, item_type, parent_key, title, description, acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order, confirmed_work_item_id, base_hash, updated_at').eq('process_id', processId).not('derivation_key', 'is', null).order('sort_order');
      if (error) fail(error);
      return (data ?? []).map((r: any): Proposal => ({ updatedAt: r.updated_at,
        key: r.derivation_key, type: r.item_type, parentKey: r.parent_key, title: r.title, description: r.description, acceptance: r.acceptance_criteria ?? [], stepIds: r.step_ids ?? [],
        requirements: r.requirement_codes ?? [], state: r.state === 'edited' ? 'proposed' : r.state, rejectedReason: r.rejected_reason, edited: r.user_edited, order: r.sort_order, workItemId: r.confirmed_work_item_id, baseHash: r.base_hash,
      }));
    },
    async saveProposals(processId, rows, readAt) {
      if (!rows.length) return {};
      // All or nothing (round 2 of 11 to 12 December 2026, on the owner's yes to the migration save_work_item_proposals):
      // one call writes every work item the save names, after locking them and checking each stamp the person read
      // (`readAt`, null for an item read as new), or writes none and refuses with 409. Before, the items were separate
      // writes, and a save that met someone else's change halfway kept the items written before it. A save with no
      // stamps read (the stage bringing derived items in) goes through the same call with none to check.
      const row = (r: Proposal) => ({
        derivation_key: r.key, item_type: r.type, parent_key: r.parentKey, title: r.title, description: r.description,
        acceptance_criteria: r.acceptance, step_ids: r.stepIds, requirement_codes: r.requirements, state: r.state, rejected_reason: r.rejectedReason, user_edited: r.edited, sort_order: r.order, base_hash: r.baseHash ?? null,
      });
      const { data, error } = await db.rpc('save_work_item_proposals', { p_process_id: processId, p_rows: rows.map(row), p_read: readAt ?? {} });
      if (error?.code === 'PT409') throw changedMeanwhile();
      if (error) fail(error);
      return (data ?? {}) as Record<string, string>;
    },
    async listDocumentEdits(processId) {
      const { data, error } = await db.from('document_edits').select('doc_type, section_key, html, base_hash, updated_by, updated_at').eq('process_id', processId);
      if (error) fail(error);
      return (data ?? []).map((r: any): SectionEdit => ({ docType: r.doc_type, sectionKey: r.section_key, html: r.html, baseHash: r.base_hash, updatedBy: r.updated_by, updatedAt: r.updated_at }));
    },
    async saveDocumentEdit(processId, edit, readAt, was) {
      const process = await this.getProcess(processId);
      if (!process) throw new StoreError(404, 'Process not found.');
      const me = (await db.auth.getUser()).data.user?.id;
      const at = new Date().toISOString();
      const row = { workspace_id: process.workspaceId, process_id: processId, doc_type: edit.docType, section_key: edit.sectionKey, html: edit.html, base_hash: edit.baseHash, updated_by: me, updated_at: at };
      if (readAt === undefined) {
        const { error } = await db.from('document_edits').upsert(row, { onConflict: 'process_id,doc_type,section_key' });
        if (error) fail(error);
        return at;
      }
      // A person's save (block 1 of 10 December): no edit when read, so insert (refused when someone else's came
      // first); else update only while the edit's stamp is the one read.
      if (readAt === null) {
        const { error } = await db.from('document_edits').insert(row);
        if (takenMeanwhile(error)) throw changedMeanwhile();
        if (error) fail(error);
        return at;
      }
      const { data, error } = await db.from('document_edits').update(row).eq('process_id', processId).eq('doc_type', edit.docType).eq('section_key', was ?? edit.sectionKey).eq('updated_at', readAt).select('updated_at');
      if (takenMeanwhile(error)) throw changedMeanwhile();
      if (error) fail(error);
      if (!data?.length) throw changedMeanwhile();
      return at;
    },
    async removeDocumentEdit(processId, docType, sectionKey, readAt) {
      const q = db.from('document_edits').delete().eq('process_id', processId).eq('doc_type', docType).eq('section_key', sectionKey);
      if (readAt === undefined || readAt === null) {
        const { error } = await q;
        if (error) fail(error);
        return;
      }
      const { data, error } = await q.eq('updated_at', readAt).select('section_key');
      if (error) fail(error);
      if (!data?.length) throw changedMeanwhile();
    },
    async listSectionComments(processId) {
      const { data, error } = await db.from('document_comments').select(SECTION_COMMENT_COLUMNS).eq('process_id', processId).order('created_at');
      if (error) fail(error);
      return (data ?? []).map(sectionCommentFrom);
    },
    async addSectionComment(processId, c) {
      const process = await this.getProcess(processId);
      if (!process) throw new StoreError(404, 'Process not found.');
      const { data, error } = await db.from('document_comments').insert({ workspace_id: process.workspaceId, process_id: processId, doc_type: c.docType, section_key: c.sectionKey, section_title: c.sectionTitle.slice(0, 300), body: c.body }).select(SECTION_COMMENT_COLUMNS).single();
      if (error) fail(error);
      return sectionCommentFrom(data);
    },
    async editSectionComment(id, body) {
      const { data, error } = await db.from('document_comments').update({ body }).eq('id', id).select(SECTION_COMMENT_COLUMNS);
      if (error) fail(error);
      if (!data?.length) throw (await commentThere(id)) ? new StoreError(403, 'Only the person who wrote a comment can change it.') : new StoreError(404, COMMENT_GONE, COMMENT_GONE_CODE);
      return sectionCommentFrom(data[0]);
    },
    async resolveSectionComment(id, resolved) {
      // The database records when and by whom; the time sent here only says "resolved".
      const { data, error } = await db.from('document_comments').update({ resolved_at: resolved ? new Date().toISOString() : null }).eq('id', id).select(SECTION_COMMENT_COLUMNS);
      if (error) fail(error);
      if (!data?.length) throw (await commentThere(id)) ? new StoreError(403, 'Only the author or an editor can resolve a comment.') : new StoreError(404, COMMENT_GONE, COMMENT_GONE_CODE);
      return sectionCommentFrom(data[0]);
    },
    async deleteSectionComment(id) {
      const { data, error } = await db.from('document_comments').delete().eq('id', id).select('id');
      if (error) fail(error);
      if (!data?.length && await commentThere(id)) throw new StoreError(403, 'Only the person who wrote a comment, or an admin, can delete it.');
    },
    async listTestEdits(processId) {
      const { data, error } = await db.from('test_case_edits').select('case_code, fields, set_aside, base_hash, updated_by, updated_at').eq('process_id', processId);
      if (error) fail(error);
      return (data ?? []).map((r: any): TestCaseEdit => ({ caseCode: r.case_code, fields: r.fields ?? {}, setAside: r.set_aside, baseHash: r.base_hash, updatedBy: r.updated_by, updatedAt: r.updated_at }));
    },
    async saveTestEdit(processId, edit) {
      const process = await this.getProcess(processId);
      if (!process) throw new StoreError(404, 'Process not found.');
      const me = (await db.auth.getUser()).data.user?.id;
      const { error } = await db.from('test_case_edits').upsert({
        workspace_id: process.workspaceId, process_id: processId, case_code: edit.caseCode, fields: edit.fields, set_aside: edit.setAside, base_hash: edit.baseHash, updated_by: me, updated_at: new Date().toISOString(),
      }, { onConflict: 'process_id,case_code' });
      if (error) fail(error);
    },
    async removeTestEdit(processId, caseCode) {
      const { error } = await db.from('test_case_edits').delete().eq('process_id', processId).eq('case_code', caseCode);
      if (error) fail(error);
    },
    async saveRequirements(processId, rows) {
      if (!rows.length) return;
      const process = await this.getProcess(processId);
      if (!process) throw new StoreError(404, 'Process not found.');
      const { error } = await db.from('requirements').upsert(rows.map(r => ({
        workspace_id: process.workspaceId, process_id: processId, code: r.code, requirement_type: REQ_TYPE[r.kind], statement: r.statement, rationale: r.rationale,
        priority: r.priority, acceptance_criteria: r.acceptance, links: { title: r.title, category: r.category, stepIds: r.stepIds, ruleIds: r.ruleIds, exceptionIds: r.exceptionIds, traces: r.traces, gaps: r.gaps, baseHash: r.baseHash ?? null, ...(r.retiredReason ? { retiredReason: r.retiredReason } : {}) },
        origin: r.origin, derivation_key: r.key, state: r.state, user_edited: r.edited, sort_order: r.order,
      })), { onConflict: 'process_id,code' });
      if (error) fail(error);
    },
    async latestExtraction(processId): Promise<ExtractionRow | null> {
      const { data, error } = await db.from('extraction_runs').select(EXTRACTION_COLUMNS)
        .eq('process_id', processId).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) fail(error);
      if (!data) return null;
      return {
        id: data.id, status: data.status, error: data.error, createdAt: data.created_at, updatedAt: data.updated_at, model: (data.result as any)?.model ?? null,
        tokens: (Number(data.input_tokens) || 0) + (Number(data.output_tokens) || 0),
        readSoFar: readSoFarOf((data.result as any)?.failure?.readSoFar),
      };
    },
    async modelBefore(revisionId, seq) {
      const { data: rev, error } = await db.from('process_model_revisions').select('process_id, based_on').eq('id', revisionId).maybeSingle();
      if (error) fail(error);
      if (!rev) return null;
      let start: ProcessModel | null;
      if (rev.based_on) {
        const { data: base, error: e2 } = await db.from('process_model_revisions').select('model').eq('id', rev.based_on).maybeSingle();
        if (e2) fail(e2);
        start = (base?.model as ProcessModel | undefined) ?? null;
      } else {
        // As model_start_draft began it: the empty model under the process's name.
        const { data: p, error: e3 } = await db.from('processes').select('name').eq('id', rev.process_id).maybeSingle();
        if (e3) fail(e3);
        start = p ? emptyModel(p.name) : null;
      }
      if (!start) return null;
      const edits = await allPages<any>((from, to) => db.from('process_model_edits').select('seq, patch').eq('revision_id', revisionId).lt('seq', seq).order('seq').order('id').range(from, to));
      return stateBefore(start, edits.map(e => ({ seq: Number(e.seq), patch: e.patch })), seq);
    },
    async history(processId) {
      const { data, error } = await db.rpc('model_history', { target_process: processId });
      if (error) fail(error);
      const d = data as any;
      return { revisions: (d.revisions ?? []).map(toRevision), edits: d.edits ?? [] };
    },
  };
}
