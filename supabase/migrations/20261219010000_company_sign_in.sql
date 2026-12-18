-- Company sign-in (single sign-on with SAML 2.0) for an organization: the rules (pull request 1 of
-- claude/plan-single-sign-on-13-dec.md, sections 3 to 6, built on the night of 18 to 19 December 2026 with the plan's
-- advice on every open choice). NOT APPLIED: it waits for the owner's decisions (the plan's section 8, the Pro plan,
-- and a trial with a test identity provider), then a rolled-back trial with supabase/tests/company_sign_in.sql.
-- Nothing here switches single sign-on on: that is a setting of the project's authentication, and each customer's
-- provider is added with Supabase's command-line tool (the runbook, claude/runbook-company-sign-in-19-dec.md).
--
-- What Supabase gives (its page "Single Sign-On with SAML 2.0 for Projects"):
--   * a session signed in through a provider carries, in its token's `amr` list, an entry with method "sso/saml" and
--     the provider's id (`provider`); index 0 can be another method once a second factor is added, so the list is
--     searched for that entry;
--   * an account made through a provider has `sso:<provider id>` as its provider (app_metadata, and auth.identities);
--   * such an account is never joined to an existing account with the same email: a person who signed in with a
--     password before gets a second account.
--
-- After it:
--   1. app_private.company_sign_in: for an organization, its provider's id, whether company sign-in is required,
--      what happens to someone of the company with no invitation (refused, the only choice built: the plan's advice),
--      and whether its owner has confirmed in writing that their company asks for a second factor (the plan's 5(a)).
--      app_private.company_sign_in_domains: each domain checked by a DNS record, with the date, kept for one
--      organization only: a domain another organization already holds is refused. Only the Avala OS team writes
--      both, through the functions below, which nobody but postgres may call (the SQL editor, by the runbook).
--   2. "Required" is enforced here, as #437 does for two-step sign-in: one restrictive rule, company_sign_in, on every
--      table of public that carries a workspace, and on workspaces and organizations. A session reaches a workspace of
--      an organization that requires company sign-in only when it was signed in through that organization's own
--      provider. A password session of the same person, or one through another company's provider, sees nothing of
--      it. The same check is added to the helpers that decide what a person may change, approve or administer, and to
--      the three functions that check membership themselves (create_workspace, list_people, model_start_draft),
--      because functions run with the owner's rights skip row rules. The service role always passes.
--   3. Invitations: a company account (one made through a provider) is trusted for an address only when the
--      address's domain is checked for its own provider. In an organization with company sign-in, an invitation is
--      taken up only by its own provider's account on its checked domains, or, while company sign-in is optional,
--      by an account that is not a company account (a confirmed password, Google or Microsoft account), as today.
--      An account from another company's provider asserting the same address takes nothing. A company account is
--      made only for an address with an invitation it may take, or of someone already a member of an organization
--      whose provider it is (so an admin can move them to it); otherwise "Ask an admin of your workspace to invite
--      you.". Where company sign-in is required, an invitation must be to an address on a checked domain.
--   4. move_to_company_sign_in: an admin moves a member who signed in with a password to their company account (the
--      same address, made through the organization's provider): their roles, their name on processes and work
--      items, the comments they wrote or resolved, and the organization if they own it, in each workspace of the
--      organization the admin administers. The old account is left for #461's runbook to remove.
--   5. The audit trail's lines: company sign-in added, required, made optional, removed; the second factor
--      confirmed or withdrawn; a person moved to their company account.
--   6. company_sign_in_status(): what the screens need before anything else loads, readable from any session.
--   7. company_sign_in_counts_as_code(organization): the plan's 5(a) for #437. #437 is not in `next`; when it is
--      brought onto it after this, its level check becomes "aal2, or company_sign_in_counts_as_code", and each
--      helper it redefines keeps this migration's `and app_private.company_sign_in_ok(...)`. Its test group 10
--      then covers both walls.
--
-- Functions are created closed (app_private_execute) and granted here to whoever must call them.

-- 1. The organization's company sign-in, and its checked domains.
create table app_private.company_sign_in (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  provider_id uuid not null unique,
  required boolean not null default false,
  -- Someone of the company with no invitation. Only 'refuse' is built (the plan's advice; 'viewer' would join one
  -- named workspace as a viewer, a later choice per organization).
  uninvited text not null default 'refuse' check (uninvited in ('refuse')),
  -- The plan's 5(a): the organization's owner confirmed in writing that their company asks for a second factor.
  second_step_confirmed_at timestamptz,
  second_step_confirmed_by text check (second_step_confirmed_by is null or length(second_step_confirmed_by) between 1 and 200),
  added_by text not null check (length(added_by) between 1 and 200),
  added_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  check ((second_step_confirmed_at is null) = (second_step_confirmed_by is null))
);
alter table app_private.company_sign_in enable row level security;

create table app_private.company_sign_in_domains (
  domain text primary key check (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and length(domain) <= 253),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- The TXT record's value asked for and found, and when and by whom it was looked up.
  record_value text not null check (record_value ~ '^avala-os-verification=[A-Za-z0-9_-]{16,128}$'),
  checked_at timestamptz not null default now(),
  checked_by text not null check (length(checked_by) between 1 and 200)
);
create index company_sign_in_domains_organization_idx on app_private.company_sign_in_domains (organization_id);
alter table app_private.company_sign_in_domains enable row level security;

-- Who was moved to their company account, by whom and when; the comment rules read it, for this transaction only.
create table app_private.person_moves (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  from_user uuid not null,
  to_user uuid not null,
  moved_by uuid,
  moved_at timestamptz not null default now(),
  xact xid8 not null default pg_current_xact_id()
);
create index person_moves_xact_idx on app_private.person_moves (xact);
create index person_moves_organization_idx on app_private.person_moves (organization_id);
alter table app_private.person_moves enable row level security;

-- 5. The audit trail's kinds gain this migration's, added to the list as it stands, so another migration's kinds
-- (two_step_required's, for one) stay whichever is applied first; the list is written back in the form it had.
do $kinds$
declare
  kinds text[];
begin
  select array_agg(distinct k order by k) into kinds from (
    select (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g'))[1] as k
      from pg_constraint c where c.conrelid = 'public.workspace_audit'::regclass and c.conname = 'workspace_audit_kind_check'
    union
    select unnest(array['company_sign_in_added', 'company_sign_in_required', 'company_sign_in_optional',
      'company_sign_in_removed', 'company_second_step_confirmed', 'company_second_step_withdrawn',
      'moved_to_company_sign_in'])) x;
  alter table public.workspace_audit drop constraint workspace_audit_kind_check;
  execute format('alter table public.workspace_audit add constraint workspace_audit_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ') from unnest(kinds) k));
end $kinds$;

-- The session's claims, as PostgREST hands them to the database (what auth.jwt() returns on Supabase).
create function app_private.request_claims() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
create function app_private.request_is_service() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(app_private.request_claims() ->> 'role', '') = 'service_role'
$$;
-- The provider this session was signed in through: the `amr` entry whose method is "sso/saml". Null for any other.
create function app_private.session_company_provider() returns uuid
language sql stable set search_path = '' as $$
  select (e ->> 'provider')::uuid
    from jsonb_array_elements(case when jsonb_typeof(app_private.request_claims() -> 'amr') = 'array'
                                   then app_private.request_claims() -> 'amr' else '[]'::jsonb end) e
   where e ->> 'method' = 'sso/saml'
     and coalesce(e ->> 'provider', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   limit 1
$$;
-- The provider an account was made through, from its app_metadata ("sso:<id>"). Null for any other account.
create function app_private.company_provider_of(meta jsonb) returns uuid
language sql immutable set search_path = '' as $$
  select case when coalesce(meta ->> 'provider', '') ~* '^sso:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then substr(meta ->> 'provider', 5)::uuid end
$$;
create function app_private.account_company_provider(account uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select app_private.company_provider_of(u.raw_app_meta_data) from auth.users u where u.id = account
$$;
create function app_private.domain_of(address text) returns text
language sql immutable set search_path = '' as $$
  select lower(split_part(trim(coalesce(address, '')), '@', 2))
$$;

-- 2. Whether this session may reach the workspace, or the organization. No workspace (a row of no workspace, such as
-- an extraction check's run) has no organization to require anything.
create function app_private.company_sign_in_ok(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target_workspace is null
      or app_private.request_is_service()
      or not exists (
        select 1 from public.workspaces w join app_private.company_sign_in c on c.organization_id = w.organization_id
         where w.id = target_workspace and c.required
           and c.provider_id is distinct from app_private.session_company_provider())
$$;
create function app_private.company_sign_in_ok_for_organization(target_organization uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target_organization is null
      or app_private.request_is_service()
      or not exists (
        select 1 from app_private.company_sign_in c
         where c.organization_id = target_organization and c.required
           and c.provider_id is distinct from app_private.session_company_provider())
$$;
-- The workspaces and organizations this session may not reach: those of an organization requiring company sign-in
-- that the person belongs to, unless the session came through its provider. Empty for nearly every session.
create function app_private.workspaces_needing_company_sign_in() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when app_private.request_is_service() then '{}'::uuid[]
    else array(select w.id from public.workspaces w join app_private.company_sign_in c on c.organization_id = w.organization_id
                where c.required and c.provider_id is distinct from app_private.session_company_provider()
                  and exists (select 1 from public.workspace_members m where m.workspace_id = w.id and m.user_id = (select auth.uid())))
    end
$$;
create function app_private.organizations_needing_company_sign_in() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when app_private.request_is_service() then '{}'::uuid[]
    else array(select o.id from public.organizations o join app_private.company_sign_in c on c.organization_id = o.id
                where c.required and c.provider_id is distinct from app_private.session_company_provider()
                  and (o.created_by = (select auth.uid())
                       or exists (select 1 from public.workspaces w join public.workspace_members m on m.workspace_id = w.id
                                   where w.organization_id = o.id and m.user_id = (select auth.uid()))))
    end
$$;
-- 7. The plan's 5(a): a sign-in through the organization's own provider counts as two-step sign-in for it, once it
-- requires company sign-in and its owner has confirmed that their company asks for a second factor.
create function app_private.company_sign_in_counts_as_code(target_organization uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app_private.company_sign_in c
     where c.organization_id = target_organization and c.required and c.second_step_confirmed_at is not null
       and c.provider_id = app_private.session_company_provider())
$$;
-- Row rules and the helpers below run with the signed-in person's rights, so they must be able to call these.
grant execute on function app_private.request_claims() to authenticated, service_role;
grant execute on function app_private.request_is_service() to authenticated, service_role;
grant execute on function app_private.session_company_provider() to authenticated, service_role;
grant execute on function app_private.company_sign_in_ok(uuid) to authenticated, service_role;
grant execute on function app_private.company_sign_in_ok_for_organization(uuid) to authenticated, service_role;
grant execute on function app_private.workspaces_needing_company_sign_in() to authenticated, service_role;
grant execute on function app_private.organizations_needing_company_sign_in() to authenticated, service_role;
grant execute on function app_private.company_sign_in_counts_as_code(uuid) to authenticated, service_role;

-- One restrictive rule per table of workspace content. A restrictive rule narrows every other rule on the table; it
-- grants nothing by itself. `(select …)` is asked once per statement. A row of no workspace passes. Every table of
-- public that carries a workspace gets it; the test fails for one that does not, so a table added later needs it too.
do $rules$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c
             join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'workspace_id' and x.table_type = 'BASE TABLE'
            order by 1 loop
    execute format('create policy company_sign_in on public.%I as restrictive for all to authenticated '
                   'using (workspace_id is null or workspace_id <> all (coalesce((select app_private.workspaces_needing_company_sign_in()), %L::uuid[]))) '
                   'with check (workspace_id is null or workspace_id <> all (coalesce((select app_private.workspaces_needing_company_sign_in()), %L::uuid[])))',
                   t, '{}', '{}');
  end loop;
end $rules$;
create policy company_sign_in on public.workspaces as restrictive for all to authenticated
  using (id <> all (coalesce((select app_private.workspaces_needing_company_sign_in()), '{}'::uuid[])))
  with check (id <> all (coalesce((select app_private.workspaces_needing_company_sign_in()), '{}'::uuid[])));
create policy company_sign_in on public.organizations as restrictive for all to authenticated
  using (id <> all (coalesce((select app_private.organizations_needing_company_sign_in()), '{}'::uuid[])))
  with check (id <> all (coalesce((select app_private.organizations_needing_company_sign_in()), '{}'::uuid[])));

-- The helpers for changing, approving and administering, each as before with the company sign-in check added.
create or replace function app_private.is_workspace_admin(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = (select auth.uid())
      and m.role = 'admin'
  ) and app_private.company_sign_in_ok(target_workspace);
$$;
create or replace function app_private.can_edit_workspace(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = (select auth.uid())
      and m.role in ('admin', 'editor')
  ) and app_private.company_sign_in_ok(target_workspace);
$$;
create or replace function app_private.can_approve_workspace(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = (select auth.uid())
      and m.can_approve
  ) and app_private.company_sign_in_ok(target_workspace);
$$;
create or replace function app_private.is_organization_member(target_organization uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (exists (
    select 1 from public.organizations o
    where o.id = target_organization and o.created_by = (select auth.uid())
  ) or exists (
    select 1 from public.workspaces w
    join public.workspace_members m on m.workspace_id = w.id
    where w.organization_id = target_organization and m.user_id = (select auth.uid())
  )) and app_private.company_sign_in_ok_for_organization(target_organization);
$$;
-- Another person's name is readable only through a workspace this session may reach.
create or replace function app_private.shares_workspace_with(other_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members mine
    join public.workspace_members theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = other_user
      and app_private.company_sign_in_ok(mine.workspace_id)
  );
$$;

-- Adding a workspace checks the owner itself, without the helpers: as before, with the check added.
create or replace function public.create_workspace(target_organization uuid, workspace_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  new_workspace uuid;
begin
  if caller is null then
    raise exception 'Sign in required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.organizations o where o.id = target_organization and o.created_by = caller
  ) or not app_private.company_sign_in_ok_for_organization(target_organization) then
    raise exception 'Only the organization owner can add a workspace' using errcode = '42501';
  end if;
  if workspace_name is null or length(trim(workspace_name)) not between 1 and 120 then
    raise exception 'Workspace name must be 1 to 120 characters' using errcode = '22023';
  end if;

  insert into public.workspaces (organization_id, name, created_by)
  values (target_organization, trim(workspace_name), caller)
  returning id into new_workspace;

  insert into public.workspace_members (workspace_id, user_id, role, can_approve)
  values (new_workspace, caller, 'admin', true);

  return new_workspace;
end $$;

-- Starting (or reopening) a draft: as before, with the check. It returns an existing draft, with its whole model, on
-- membership alone, before any check that carries it (as #437's test found).
create or replace function public.model_start_draft(target_process uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  proc public.processes;
  draft public.process_model_revisions;
  approved public.process_model_revisions;
  next_no int;
begin
  select * into proc from public.processes where id = target_process for update;
  if not found or not app_private.is_workspace_member(proc.workspace_id) or not app_private.company_sign_in_ok(proc.workspace_id) then
    raise exception 'NOT_FOUND: process' using errcode = 'PT404';
  end if;

  select * into draft from public.process_model_revisions where process_id = proc.id and state = 'working';
  if found then
    return jsonb_build_object('revisionId', draft.id, 'revNo', draft.rev_no, 'seq', draft.edit_seq,
                              'model', draft.model, 'modelHash', draft.model_hash, 'created', false);
  end if;

  if not app_private.can_edit_workspace(proc.workspace_id) then
    raise exception 'FORBIDDEN: editing needs the editor or admin role' using errcode = 'PT403';
  end if;

  select * into approved from public.process_model_revisions where process_id = proc.id and state = 'approved';
  select coalesce(max(rev_no), 0) + 1 into next_no from public.process_model_revisions where process_id = proc.id;

  insert into public.process_model_revisions (workspace_id, process_id, rev_no, model, model_hash, based_on, created_by)
  values (
    proc.workspace_id, proc.id, next_no,
    coalesce(approved.model, app_private.empty_model(proc.name)),
    app_private.model_hash(coalesce(approved.model, app_private.empty_model(proc.name))),
    approved.id, auth.uid())
  returning * into draft;

  return jsonb_build_object('revisionId', draft.id, 'revNo', draft.rev_no, 'seq', draft.edit_seq,
                            'model', draft.model, 'modelHash', draft.model_hash, 'created', true);
end $$;

-- How each account signs in, for People's marks: "company" (through this organization's provider), "password",
-- "google", "microsoft", or "other" (another company's provider, or anything else).
create function app_private.sign_in_kind(meta jsonb, org_provider uuid) returns text
language sql immutable set search_path = '' as $$
  select case
    when app_private.company_provider_of(meta) is not null and app_private.company_provider_of(meta) = org_provider then 'company'
    when app_private.company_provider_of(meta) is not null then 'other'
    when coalesce(meta ->> 'provider', 'email') = 'email' then 'password'
    when meta ->> 'provider' = 'google' then 'google'
    when meta ->> 'provider' = 'azure' then 'microsoft'
    else 'other' end
$$;
-- The company account a member could be moved to: the same address, made through the organization's provider, on a
-- domain checked for it. Null when there is none.
create function app_private.company_account_for(member uuid, target_organization uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select c_acc.id
    from auth.users old_acc
    join app_private.company_sign_in c on c.organization_id = target_organization
    join auth.users c_acc on lower(c_acc.email) = lower(old_acc.email) and c_acc.id <> old_acc.id
   where old_acc.id = member
     and app_private.company_provider_of(old_acc.raw_app_meta_data) is distinct from c.provider_id
     and app_private.company_provider_of(c_acc.raw_app_meta_data) = c.provider_id
     and exists (select 1 from app_private.company_sign_in_domains d
                  where d.organization_id = target_organization and d.domain = app_private.domain_of(c_acc.email))
   order by c_acc.created_at
   limit 1
$$;

-- The people of a workspace: as before, with the check (it checks membership itself), and for an organization with
-- company sign-in, how each signs in and, for an admin, who can be moved to their company account.
create or replace function public.list_people(target_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  admin boolean;
  org uuid;
  c app_private.company_sign_in;
begin
  if not app_private.is_workspace_member(target_workspace) or not app_private.company_sign_in_ok(target_workspace) then
    raise exception 'NOT_FOUND: workspace' using errcode = 'PT404';
  end if;
  admin := app_private.is_workspace_admin(target_workspace);
  select w.organization_id into org from public.workspaces w where w.id = target_workspace;
  select * into c from app_private.company_sign_in where organization_id = org;
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', m.user_id, 'name', coalesce(nullif(trim(p.display_name), ''), 'Unnamed member'),
        'email', case when admin then u.email end, 'role', m.role, 'job', m.job, 'canApprove', m.can_approve, 'since', m.created_at
      ) || case when c.organization_id is null then '{}'::jsonb else jsonb_build_object(
        'signIn', app_private.sign_in_kind(u.raw_app_meta_data, c.provider_id),
        'movable', admin and app_private.company_account_for(m.user_id, org) is not null) end
      order by coalesce(nullif(trim(p.display_name), ''), 'Unnamed member'))
      from public.workspace_members m
      left join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = m.user_id
      where m.workspace_id = target_workspace), '[]'::jsonb),
    'invites', case when admin then coalesce((
      select jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role, 'job', i.job, 'canApprove', i.can_approve, 'at', i.created_at) order by i.created_at)
      from public.workspace_invites i where i.workspace_id = target_workspace), '[]'::jsonb) else '[]'::jsonb end,
    'companySignIn', case when c.organization_id is null then null else jsonb_build_object(
      'required', c.required,
      'domains', (select coalesce(jsonb_agg(d.domain order by d.domain), '[]'::jsonb) from app_private.company_sign_in_domains d where d.organization_id = org)) end
  );
end $$;

-- 3. Invitations. Whether an account may take an invitation to this address in this workspace.
create function app_private.may_take_invitation(account_provider uuid, address text, target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    -- A company account is trusted for an address only on a domain checked for its own provider.
    when account_provider is not null and not exists (
           select 1 from app_private.company_sign_in own join app_private.company_sign_in_domains d on d.organization_id = own.organization_id
            where own.provider_id = account_provider and d.domain = app_private.domain_of(address)) then false
    -- No company sign-in here: any account it trusts, as today.
    when c.organization_id is null then true
    -- Company sign-in here: its own provider's account, or, while it is optional, an account that is not a company's.
    when account_provider is not null then account_provider = c.provider_id
    else not c.required
  end
  from public.workspaces w left join app_private.company_sign_in c on c.organization_id = w.organization_id
  where w.id = target_workspace
$$;

-- Taking up invitations: as invite_ends wrote it, each one only when this account may take it. One it may not take
-- stays open, for the account that may (its own provider's, where company sign-in is required).
create or replace function app_private.claim_invites(uid uuid, address text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  inv record;
  provider uuid := app_private.account_company_provider(uid);
begin
  for inv in select * from public.workspace_invites
              where email = lower(coalesce(address, '')) and app_private.invite_open(created_at)
                and coalesce(app_private.may_take_invitation(provider, address, workspace_id), false) loop
    insert into public.workspace_members (workspace_id, user_id, role, job, can_approve)
    values (inv.workspace_id, uid, inv.role, inv.job, inv.can_approve)
    on conflict do nothing;
    insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label, detail)
    values (inv.workspace_id, 'joined', null, uid, inv.email, app_private.role_label(inv.role, inv.job, inv.can_approve));
    delete from public.workspace_invites where workspace_id = inv.workspace_id and email = inv.email;
  end loop;
end $$;

-- Making an account: as invite_ends wrote it, and a company account only for an address with an open invitation it
-- may take. The words are the plan's (section 4, choice (a)), shown by the sign-in page.
create or replace function app_private.require_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  provider uuid := app_private.company_provider_of(new.raw_app_meta_data);
begin
  if provider is not null then
    if exists (select 1 from public.workspace_invites i
                where i.email = lower(coalesce(new.email, '')) and app_private.invite_open(i.created_at)
                  and coalesce(app_private.may_take_invitation(provider, new.email, i.workspace_id), false)) then
      return new;
    end if;
    -- A member who signed in with a password before: their company account is made, so an admin can move them to it.
    if exists (select 1 from auth.users u
                 join public.workspace_members m on m.user_id = u.id
                 join public.workspaces w on w.id = m.workspace_id
                 join app_private.company_sign_in c on c.organization_id = w.organization_id
                where lower(u.email) = lower(coalesce(new.email, '')) and c.provider_id = provider
                  and exists (select 1 from app_private.company_sign_in_domains d
                               where d.organization_id = c.organization_id and d.domain = app_private.domain_of(new.email))) then
      return new;
    end if;
    raise exception 'NO_INVITATION: Ask an admin of your workspace to invite you.' using errcode = 'P0001';
  end if;
  -- Dashboard / admin-created users are marked by the auth admin API with an invited_at stamp.
  if new.invited_at is not null then return new; end if;
  if exists (select 1 from public.workspace_invites i where i.email = lower(coalesce(new.email, '')) and app_private.invite_open(i.created_at)) then return new; end if;
  raise exception 'Sign-up is by invitation. Ask a workspace admin to invite this email address.' using errcode = 'P0001';
end $$;

-- Inviting: as invite_waits_for_confirmation wrote it, with two changes. Where company sign-in is required, the address
-- must be on a checked domain. Joining at once takes an account that may take the invitation (the organization's own
-- provider's first), not any account with the address.
create or replace function public.invite_member(target_workspace uuid, member_email text, member_role text, member_job text default null, member_can_approve boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  addr text := lower(trim(coalesce(member_email, '')));
  existing uuid;
  label text := app_private.role_label(member_role, member_job, member_can_approve);
  c app_private.company_sign_in;
begin
  if caller is null or not app_private.is_workspace_admin(target_workspace) then
    raise exception 'FORBIDDEN: only an admin can add people' using errcode = '42501';
  end if;
  if addr !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' or length(addr) > 254 then
    raise exception 'Enter a work email address, like name@company.com.' using errcode = '22023';
  end if;
  perform app_private.check_role(member_role, member_job, member_can_approve);

  select c2.* into c from public.workspaces w join app_private.company_sign_in c2 on c2.organization_id = w.organization_id
   where w.id = target_workspace;
  if c.required and not exists (select 1 from app_private.company_sign_in_domains d
                                 where d.organization_id = c.organization_id and d.domain = app_private.domain_of(addr)) then
    raise exception 'COMPANY_DOMAIN: this organization signs in with its company account. Invite an address on %.',
      (select string_agg(d.domain, ', ' order by d.domain) from app_private.company_sign_in_domains d where d.organization_id = c.organization_id)
      using errcode = '22023';
  end if;

  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = target_workspace and lower(u.email) = addr) then
    raise exception 'CONFLICT: % is already in this workspace' , addr using errcode = '23505';
  end if;
  -- Only an address its owner has confirmed joins at once, and only an account that may take the invitation. The
  -- accounts are locked first, so a confirmation at this very moment is either seen here or comes after this and
  -- finds the invitation.
  perform 1 from auth.users where lower(email) = addr for share;
  select u.id into existing from auth.users u
   where lower(u.email) = addr and u.email_confirmed_at is not null
     and coalesce(app_private.may_take_invitation(app_private.company_provider_of(u.raw_app_meta_data), addr, target_workspace), false)
   order by (app_private.company_provider_of(u.raw_app_meta_data) is not null) desc, u.created_at
   limit 1;
  if existing is not null then
    insert into public.workspace_members (workspace_id, user_id, role, job, can_approve)
    values (target_workspace, existing, member_role, member_job, member_can_approve or member_role = 'admin');
    insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label, detail)
    values (target_workspace, 'joined', caller, existing, addr, label);
    return jsonb_build_object('state', 'member');
  end if;

  insert into public.workspace_invites (workspace_id, email, role, job, can_approve, invited_by)
  values (target_workspace, addr, member_role, member_job, member_can_approve or member_role = 'admin', caller)
  on conflict (workspace_id, email) do update set role = excluded.role, job = excluded.job, can_approve = excluded.can_approve, invited_by = excluded.invited_by, created_at = now();
  insert into public.workspace_audit (workspace_id, kind, actor, subject_label, detail)
  values (target_workspace, 'invited', caller, addr, label);
  return jsonb_build_object('state', 'invited');
end $$;

-- Sending an invitation again: as invite_ends wrote it, with the claim offered to every confirmed account with the
-- address (claim_invites decides which may take it), not to whichever one a single read returned.
create or replace function public.invite_send_admit(target_workspace uuid, target_email text, per_address_day int, per_workspace_hour int)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  addr text := lower(trim(coalesce(target_email, '')));
  n_addr int;
  n_ws int;
  account uuid;
begin
  if not app_private.is_workspace_admin(target_workspace) then
    raise exception 'Only an admin of the workspace sends invitations.' using errcode = '42501';
  end if;
  if addr = '' or per_address_day < 1 or per_workspace_hour < 1 then
    raise exception 'Invalid request.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('invite_send:' || target_workspace::text));
  select count(*) into n_addr from app_private.invite_sends
    where workspace_id = target_workspace and email = addr and sent_at > now() - interval '24 hours';
  if n_addr >= per_address_day then return jsonb_build_object('ok', false, 'reason', 'address'); end if;
  select count(*) into n_ws from app_private.invite_sends
    where workspace_id = target_workspace and sent_at > now() - interval '1 hour';
  if n_ws >= per_workspace_hour then return jsonb_build_object('ok', false, 'reason', 'workspace'); end if;
  insert into app_private.invite_sends (workspace_id, email) values (target_workspace, addr);
  delete from app_private.invite_sends where sent_at < now() - interval '2 days';
  -- Its 14 days start again, and a person who already has a confirmed account that may take it joins now.
  update public.workspace_invites set created_at = now() where workspace_id = target_workspace and email = addr;
  if found then
    for account in select u.id from auth.users u where lower(u.email) = addr and u.email_confirmed_at is not null
                    order by (app_private.company_provider_of(u.raw_app_meta_data) is not null) desc, u.created_at loop
      perform app_private.claim_invites(account, addr);
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end
$$;

-- After a sign-in through a company's provider: take up the invitations this account may take. The account's address
-- is the provider's word, trusted only on a domain checked for that provider (may_take_invitation), so this does not
-- wait for an email confirmation that a company account may never be asked for. Returns how many it took.
create function public.take_company_invitations() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  provider uuid := app_private.session_company_provider();
  addr text;
  before_n int;
  after_n int;
begin
  if caller is null or provider is null or app_private.account_company_provider(caller) is distinct from provider then
    return 0;
  end if;
  select u.email into addr from auth.users u where u.id = caller;
  select count(*) into before_n from public.workspace_members where user_id = caller;
  perform app_private.claim_invites(caller, addr);
  select count(*) into after_n from public.workspace_members where user_id = caller;
  return after_n - before_n;
end $$;
grant execute on function public.take_company_invitations() to authenticated;

-- 4. Moving a member from a password to their company account.
-- The comment rules keep a comment's author as it was; a move recorded in this same transaction is the one change
-- they let through. Asked through this function, which only the database owner's functions can satisfy.
create function app_private.moved_in_this_transaction(from_user uuid, to_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select from_user is not null and to_user is not null and exists (
    select 1 from app_private.person_moves pm
     where pm.xact = pg_current_xact_id() and pm.from_user = moved_in_this_transaction.from_user
       and pm.to_user = moved_in_this_transaction.to_user)
$$;
grant execute on function app_private.moved_in_this_transaction(uuid, uuid) to authenticated, service_role;

create or replace function app_private.comment_rules() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- The database clearing a deleted person's account (on delete set null) passes as it is.
  if pg_trigger_depth() > 1 and old.author_id is not null and new.author_id is null
     and (to_jsonb(new) - 'author_id') = (to_jsonb(old) - 'author_id') then
    return new;
  end if;
  -- A person moved to their company account (move_to_company_sign_in): the author goes from the old account to the
  -- new one, and nothing else changes.
  if new.author_id is distinct from old.author_id
     and (to_jsonb(new) - 'author_id') = (to_jsonb(old) - 'author_id')
     and app_private.moved_in_this_transaction(old.author_id, new.author_id) then
    return new;
  end if;
  new.workspace_id := old.workspace_id;
  new.work_item_id := old.work_item_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if new.body is distinct from old.body then new.edited_at := now(); else new.edited_at := old.edited_at; end if;
  return new;
end $$;

create or replace function app_private.document_comment_rules() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- The database clearing a deleted person's account (on delete set null) passes as it is: the author, or who
  -- resolved it, goes from someone to nobody, and nothing else changes.
  if pg_trigger_depth() > 1
     and (new.author_id is not distinct from old.author_id or (old.author_id is not null and new.author_id is null))
     and (new.resolved_by is not distinct from old.resolved_by or (old.resolved_by is not null and new.resolved_by is null))
     and (new.author_id is distinct from old.author_id or new.resolved_by is distinct from old.resolved_by)
     and (to_jsonb(new) - 'author_id' - 'resolved_by') = (to_jsonb(old) - 'author_id' - 'resolved_by') then
    return new;
  end if;
  -- A person moved to their company account (move_to_company_sign_in): the author, or who resolved it, goes from the
  -- old account to the new one, and nothing else changes.
  if (new.author_id is distinct from old.author_id or new.resolved_by is distinct from old.resolved_by)
     and (new.author_id is not distinct from old.author_id or app_private.moved_in_this_transaction(old.author_id, new.author_id))
     and (new.resolved_by is not distinct from old.resolved_by or app_private.moved_in_this_transaction(old.resolved_by, new.resolved_by))
     and (to_jsonb(new) - 'author_id' - 'resolved_by') = (to_jsonb(old) - 'author_id' - 'resolved_by') then
    return new;
  end if;
  new.workspace_id := old.workspace_id;
  new.process_id := old.process_id;
  new.doc_type := old.doc_type;
  new.section_key := old.section_key;
  new.section_title := old.section_title;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if new.body is distinct from old.body then
    if old.author_id is distinct from (select auth.uid()) then raise exception 'Only the author changes a comment''s text.' using errcode = '42501'; end if;
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  if (new.resolved_at is null) is distinct from (old.resolved_at is null) then
    if old.author_id is distinct from (select auth.uid()) and not app_private.can_edit_workspace(old.workspace_id) then
      raise exception 'Only the author or an editor resolves a comment.' using errcode = '42501';
    end if;
    if new.resolved_at is null then new.resolved_by := null; else new.resolved_at := now(); new.resolved_by := (select auth.uid()); end if;
  else
    new.resolved_at := old.resolved_at;
    new.resolved_by := old.resolved_by;
  end if;
  return new;
end $$;

-- An admin moves a member to their company account, in every workspace of the organization the admin administers.
-- Returns the workspaces moved and those left, where the person is a member and the admin is not an admin.
create function public.move_to_company_sign_in(target_workspace uuid, target_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  org uuid;
  new_account uuid;
  label text;
  w uuid;
  moved int := 0;
  left_n int := 0;
  m public.workspace_members;
begin
  if caller is null or not app_private.is_workspace_admin(target_workspace) then
    raise exception 'FORBIDDEN: only an admin of this workspace can do this' using errcode = '42501';
  end if;
  select w2.organization_id into org from public.workspaces w2 where w2.id = target_workspace;
  if not exists (select 1 from app_private.company_sign_in c where c.organization_id = org) then
    raise exception 'NO_COMPANY_SIGN_IN: this organization does not sign in with a company account' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspace_members x where x.workspace_id = target_workspace and x.user_id = target_user) then
    raise exception 'NOT_FOUND: that person is not a member of this workspace' using errcode = 'P0002';
  end if;
  new_account := app_private.company_account_for(target_user, org);
  if new_account is null then
    raise exception 'NO_COMPANY_ACCOUNT: they have not signed in with their company account yet' using errcode = 'P0002';
  end if;
  select coalesce(nullif(trim(p.display_name), ''), 'Unnamed member') into label from public.profiles p where p.id = target_user;

  insert into app_private.person_moves (organization_id, from_user, to_user, moved_by) values (org, target_user, new_account, caller);

  for w in select x.workspace_id from public.workspace_members x join public.workspaces ws on ws.id = x.workspace_id
            where x.user_id = target_user and ws.organization_id = org order by x.workspace_id loop
    if not app_private.is_workspace_admin(w) then
      left_n := left_n + 1;
      continue;
    end if;
    select * into m from public.workspace_members where workspace_id = w and user_id = target_user;
    -- Their role first, so the rules that a process's people and an item's owner are members hold.
    insert into public.workspace_members (workspace_id, user_id, role, job, can_approve)
    values (w, new_account, m.role, m.job, m.can_approve)
    on conflict (workspace_id, user_id) do update set role = excluded.role, job = excluded.job, can_approve = excluded.can_approve;
    update public.processes set analyst_id = new_account where workspace_id = w and analyst_id = target_user;
    update public.processes set approver_id = new_account where workspace_id = w and approver_id = target_user;
    update public.processes set architect_id = new_account where workspace_id = w and architect_id = target_user;
    update public.delivery_work_items set owner_id = new_account where workspace_id = w and owner_id = target_user;
    update public.delivery_work_item_comments set author_id = new_account where workspace_id = w and author_id = target_user;
    update public.document_comments set author_id = new_account where workspace_id = w and author_id = target_user;
    update public.document_comments set resolved_by = new_account where workspace_id = w and resolved_by = target_user;
    delete from public.workspace_members where workspace_id = w and user_id = target_user;
    insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label, detail)
    values (w, 'moved_to_company_sign_in', caller, new_account, label, '');
    moved := moved + 1;
  end loop;
  -- The organization, if they own it: the same person, now signing in with their company account.
  update public.organizations set created_by = new_account where id = org and created_by = target_user;
  return jsonb_build_object('moved', moved, 'left', left_n);
end $$;
grant execute on function public.move_to_company_sign_in(uuid, uuid) to authenticated;

-- 6. What the screens need before anything else loads, readable from any session: how this session and this account
-- signed in, and each organization the person belongs to or owns that has company sign-in.
create function public.company_sign_in_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'session', case when app_private.session_company_provider() is null then 'other' else 'company' end,
    'account', case when app_private.account_company_provider((select auth.uid())) is null then 'other' else 'company' end,
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', o.id, 'name', o.name, 'required', c.required, 'owner', o.created_by = (select auth.uid()),
          'reached', coalesce(c.provider_id = app_private.session_company_provider(), false),
          'secondStep', c.second_step_confirmed_at is not null,
          'domains', (select coalesce(jsonb_agg(d.domain order by d.domain), '[]'::jsonb)
                        from app_private.company_sign_in_domains d where d.organization_id = o.id))
        order by o.name)
        from public.organizations o join app_private.company_sign_in c on c.organization_id = o.id
       where o.created_by = (select auth.uid())
          or exists (select 1 from public.workspaces w join public.workspace_members x on x.workspace_id = w.id
                      where w.organization_id = o.id and x.user_id = (select auth.uid()))), '[]'::jsonb))
$$;
grant execute on function public.company_sign_in_status() to authenticated;

-- 1. The Avala OS team's functions, by the runbook, in the SQL editor. Nobody but postgres may call them. Each change
-- writes a line in the audit trail of every workspace of the organization, by "Avala OS" (no actor).
create function app_private.audit_organization(target_organization uuid, audit_kind text, audit_detail text) returns void
language sql security definer set search_path = '' as $$
  insert into public.workspace_audit (workspace_id, kind, actor, subject_label, detail)
  select w.id, audit_kind, null, o.name, coalesce(audit_detail, '')
    from public.workspaces w join public.organizations o on o.id = w.organization_id
   where w.organization_id = target_organization
$$;

-- A domain's check: the TXT record asked for was found. A domain another organization holds is refused.
create function app_private.record_domain_check(target_organization uuid, checked_domain text, found_value text, checker text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d text := lower(trim(coalesce(checked_domain, '')));
  holder uuid;
begin
  if not exists (select 1 from public.organizations where id = target_organization) then
    raise exception 'NOT_FOUND: organization' using errcode = 'P0002';
  end if;
  select organization_id into holder from app_private.company_sign_in_domains where domain = d;
  if holder is not null and holder <> target_organization then
    raise exception 'DOMAIN_TAKEN: % is already checked for another organization', d using errcode = '23505';
  end if;
  insert into app_private.company_sign_in_domains (domain, organization_id, record_value, checked_at, checked_by)
  values (d, target_organization, found_value, now(), checker)
  on conflict (domain) do update set record_value = excluded.record_value, checked_at = excluded.checked_at, checked_by = excluded.checked_by;
end $$;

-- A domain taken off (the company no longer uses it). Refused while it would leave a provider with no domain.
create function app_private.remove_domain_check(target_organization uuid, checked_domain text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from app_private.company_sign_in_domains where organization_id = target_organization and domain = lower(trim(coalesce(checked_domain, '')));
  if not found then
    raise exception 'NOT_FOUND: that domain is not checked for this organization' using errcode = 'P0002';
  end if;
  if exists (select 1 from app_private.company_sign_in where organization_id = target_organization)
     and not exists (select 1 from app_private.company_sign_in_domains where organization_id = target_organization) then
    raise exception 'LAST_DOMAIN: remove the company sign-in first, or check another domain' using errcode = '22023';
  end if;
end $$;

-- Company sign-in added for an organization, optional at first: its provider (from `supabase sso add`), at least one
-- checked domain.
create function app_private.add_company_sign_in(target_organization uuid, provider uuid, by_whom text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if provider is null then
    raise exception 'Give the provider''s id, as `supabase sso add` printed it' using errcode = '22023';
  end if;
  if not exists (select 1 from app_private.company_sign_in_domains where organization_id = target_organization) then
    raise exception 'NO_CHECKED_DOMAIN: check a domain by its DNS record first' using errcode = '22023';
  end if;
  insert into app_private.company_sign_in (organization_id, provider_id, added_by) values (target_organization, provider, by_whom);
  perform app_private.audit_organization(target_organization, 'company_sign_in_added',
    (select string_agg(domain, ', ' order by domain) from app_private.company_sign_in_domains where organization_id = target_organization));
end $$;

-- Required or optional. Required only on the organization owner's word (the runbook asks for it in writing).
create function app_private.set_company_sign_in_required(target_organization uuid, is_required boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app_private.company_sign_in set required = is_required, changed_at = now()
   where organization_id = target_organization and required is distinct from is_required;
  if found then
    perform app_private.audit_organization(target_organization,
      case when is_required then 'company_sign_in_required' else 'company_sign_in_optional' end, '');
  elsif not exists (select 1 from app_private.company_sign_in where organization_id = target_organization) then
    raise exception 'NOT_FOUND: this organization has no company sign-in' using errcode = 'P0002';
  end if;
end $$;

-- The plan's 5(a): the organization's owner confirmed in writing that their company asks for a second factor (their
-- name), or withdrew it (null).
create function app_private.confirm_company_second_step(target_organization uuid, confirmed_by text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app_private.company_sign_in
     set second_step_confirmed_at = case when confirmed_by is null then null else now() end,
         second_step_confirmed_by = confirmed_by, changed_at = now()
   where organization_id = target_organization;
  if not found then
    raise exception 'NOT_FOUND: this organization has no company sign-in' using errcode = 'P0002';
  end if;
  perform app_private.audit_organization(target_organization,
    case when confirmed_by is null then 'company_second_step_withdrawn' else 'company_second_step_confirmed' end, '');
end $$;

-- Removed (after `supabase sso remove`, which signs the provider's people out at once). Its domains are freed.
create function app_private.remove_company_sign_in(target_organization uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from app_private.company_sign_in where organization_id = target_organization;
  if not found then
    raise exception 'NOT_FOUND: this organization has no company sign-in' using errcode = 'P0002';
  end if;
  delete from app_private.company_sign_in_domains where organization_id = target_organization;
  perform app_private.audit_organization(target_organization, 'company_sign_in_removed', '');
end $$;
