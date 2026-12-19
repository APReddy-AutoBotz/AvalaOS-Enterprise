-- Two-step sign-in can be required for an organization, carrying company sign-in's checks (the morning of
-- 19 December 2026, claude/review-morning-19-dec.md). NOT APPLIED: it waits for the owner's decision on two-step
-- sign-in, then a rolled-back trial with supabase/tests/two_step_required.sql and supabase/tests/company_sign_in.sql.
--
-- This file REPLACES #437's 20261212030000_two_step_required.sql, which must never be applied: both it and company
-- sign-in (20261219010000_company_sign_in, #591) redefine the same eight functions (is_workspace_admin,
-- can_edit_workspace, can_approve_workspace, is_organization_member, shares_workspace_with, create_workspace,
-- list_people, model_start_draft), so whichever came second removed the other's check. This one comes after #591 and
-- each of the eight carries both checks: the two-step level (session_level_ok, organization_level_ok) and company
-- sign-in (company_sign_in_ok, company_sign_in_ok_for_organization). Everything else is #437's, as #437 wrote it,
-- except:
--   * the plan's 5(a) (claude/plan-single-sign-on-13-dec.md): a session through the organization's own provider
--     counts as having given the code, once the organization requires company sign-in and its owner has confirmed
--     their company asks for a second factor (company_sign_in_counts_as_code, from #591). It is asked wherever #437
--     asked for aal2: the level checks, the restrictive rule's lists, switching it on or off, and removing another
--     member's apps;
--   * switching it on or off also needs company sign-in where the organization requires it, as every other change;
--   * the restrictive rule goes on every table of public that carries a workspace, read from the catalogue as #591
--     does, not from #437's list of 12 December, which now misses none but would miss a later table;
--   * the service role is read with #591's request_is_service(), not a second copy;
--   * two_step_status() also says, per organization, whether a company sign-in counts as the code (codeCounted), for
--     #421's screens.
-- #437's screens and journey-invite call the same functions by the same names with the same arguments.
--
-- A session is "aal1" after the password and "aal2" after the code from an authenticator app; Supabase writes the
-- level into the session's token (`aal`), which PostgREST hands the database as request.jwt.claims. Supabase does not
-- refuse an aal1 session on its own, so the wall is here (#437's header, parts 1 to 6, holds as written).
--
-- Functions are created closed (app_private_execute) and granted here to whoever must call them.

-- 1. The organization's setting.
alter table public.organizations
  add column two_step_required boolean not null default false,
  add column two_step_set_by uuid references public.profiles (id) on delete set null,
  add column two_step_set_at timestamptz;
create index organizations_two_step_set_by_idx on public.organizations (two_step_set_by);

-- The audit trail's kinds gain the three of this migration, added to the list as it stands, so another migration's
-- kinds (company_sign_in's, audit_complete's) stay whichever is applied first; the list is written back as it was.
do $kinds$
declare
  kinds text[];
begin
  select array_agg(distinct k order by k) into kinds from (
    select (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g'))[1] as k
      from pg_constraint c where c.conrelid = 'public.workspace_audit'::regclass and c.conname = 'workspace_audit_kind_check'
    union
    select unnest(array['two_step_required', 'two_step_not_required', 'two_step_removed'])) x;
  alter table public.workspace_audit drop constraint workspace_audit_kind_check;
  execute format('alter table public.workspace_audit add constraint workspace_audit_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ') from unnest(kinds) k));
end $kinds$;

-- The session's level, from the claims PostgREST sets (what auth.jwt() returns on Supabase).
create function app_private.session_aal() returns text
language sql stable set search_path = '' as $$
  select coalesce(app_private.request_claims() ->> 'aal', '')
$$;
-- Whether this session counts as having given the code for an organization: aal2, or the plan's 5(a).
create function app_private.session_has_code(target_organization uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app_private.session_aal() = 'aal2' or coalesce(app_private.company_sign_in_counts_as_code(target_organization), false)
$$;

-- 2. Whether this session may reach the workspace (or the organization). No workspace (a row of no workspace,
-- such as an extraction check's run) has no organization to require anything.
create function app_private.organization_level_ok(target_organization uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target_organization is null
      or app_private.session_aal() = 'aal2'
      or app_private.request_is_service()
      or not exists (select 1 from public.organizations o where o.id = target_organization and o.two_step_required
                        and not app_private.company_sign_in_counts_as_code(o.id))
$$;
create function app_private.session_level_ok(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target_workspace is null
      or app_private.session_aal() = 'aal2'
      or app_private.request_is_service()
      or not exists (
        select 1 from public.workspaces w join public.organizations o on o.id = w.organization_id
         where w.id = target_workspace and o.two_step_required
           and not app_private.company_sign_in_counts_as_code(o.id))
$$;
-- Row rules and the helpers below run with the signed-in person's rights, so they must be able to call these.
grant execute on function app_private.session_aal() to authenticated, service_role;
grant execute on function app_private.session_has_code(uuid) to authenticated, service_role;
grant execute on function app_private.organization_level_ok(uuid) to authenticated, service_role;
grant execute on function app_private.session_level_ok(uuid) to authenticated, service_role;

-- 4. The helpers for changing, approving and administering: each carries both walls, the two-step level and company
-- sign-in. Whichever migration redefines one of these later must keep both.
create or replace function app_private.is_workspace_admin(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = (select auth.uid())
      and m.role = 'admin'
  ) and app_private.session_level_ok(target_workspace) and app_private.company_sign_in_ok(target_workspace);
$$;
create or replace function app_private.can_edit_workspace(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = (select auth.uid())
      and m.role in ('admin', 'editor')
  ) and app_private.session_level_ok(target_workspace) and app_private.company_sign_in_ok(target_workspace);
$$;
create or replace function app_private.can_approve_workspace(target_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = (select auth.uid())
      and m.can_approve
  ) and app_private.session_level_ok(target_workspace) and app_private.company_sign_in_ok(target_workspace);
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
  )) and app_private.organization_level_ok(target_organization)
     and app_private.company_sign_in_ok_for_organization(target_organization);
$$;
-- Another person's name is readable only through a workspace this session may reach.
create or replace function app_private.shares_workspace_with(other_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members mine
    join public.workspace_members theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = other_user
      and app_private.session_level_ok(mine.workspace_id) and app_private.company_sign_in_ok(mine.workspace_id)
  );
$$;

-- Adding a workspace checks the owner itself, without the helpers: as company_sign_in left it, with the level check.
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
  ) or not app_private.organization_level_ok(target_organization)
    or not app_private.company_sign_in_ok_for_organization(target_organization) then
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

-- 3. The workspaces and organizations this session may not reach: those of a requiring organization the person
-- belongs to, unless the session has given its code, or a company sign-in counts as it (5(a)), or it is the service
-- role. Empty for nearly every session.
create function app_private.workspaces_needing_code() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when app_private.session_aal() = 'aal2' or app_private.request_is_service() then '{}'::uuid[]
    else array(select w.id from public.workspaces w join public.organizations o on o.id = w.organization_id
                where o.two_step_required and not app_private.company_sign_in_counts_as_code(o.id)
                  and exists (select 1 from public.workspace_members m where m.workspace_id = w.id and m.user_id = (select auth.uid())))
    end
$$;
create function app_private.organizations_needing_code() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when app_private.session_aal() = 'aal2' or app_private.request_is_service() then '{}'::uuid[]
    else array(select o.id from public.organizations o
                where o.two_step_required and not app_private.company_sign_in_counts_as_code(o.id)
                  and (o.created_by = (select auth.uid())
                       or exists (select 1 from public.workspaces w join public.workspace_members m on m.workspace_id = w.id
                                   where w.organization_id = o.id and m.user_id = (select auth.uid()))))
    end
$$;
grant execute on function app_private.workspaces_needing_code() to authenticated, service_role;
grant execute on function app_private.organizations_needing_code() to authenticated, service_role;

-- One restrictive rule per table of workspace content, beside company sign-in's: two restrictive rules on a table
-- must both pass. `(select …)` is asked once per statement. A row of no workspace passes. Every table of public that
-- carries a workspace gets it; the test fails for one that does not.
do $rules$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c
             join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'workspace_id' and x.table_type = 'BASE TABLE'
            order by 1 loop
    execute format('create policy two_step_level on public.%I as restrictive for all to authenticated '
                   'using (workspace_id is null or workspace_id <> all (coalesce((select app_private.workspaces_needing_code()), %L::uuid[]))) '
                   'with check (workspace_id is null or workspace_id <> all (coalesce((select app_private.workspaces_needing_code()), %L::uuid[])))',
                   t, '{}', '{}');
  end loop;
end $rules$;
create policy two_step_level on public.workspaces as restrictive for all to authenticated
  using (id <> all (coalesce((select app_private.workspaces_needing_code()), '{}'::uuid[])))
  with check (id <> all (coalesce((select app_private.workspaces_needing_code()), '{}'::uuid[])));
create policy two_step_level on public.organizations as restrictive for all to authenticated
  using (id <> all (coalesce((select app_private.organizations_needing_code()), '{}'::uuid[])))
  with check (id <> all (coalesce((select app_private.organizations_needing_code()), '{}'::uuid[])));

-- Starting (or reopening) a draft: as company_sign_in left it, with the level check.
create or replace function public.model_start_draft(target_process uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  proc public.processes;
  draft public.process_model_revisions;
  approved public.process_model_revisions;
  next_no int;
begin
  select * into proc from public.processes where id = target_process for update;
  if not found or not app_private.is_workspace_member(proc.workspace_id) or not app_private.session_level_ok(proc.workspace_id)
     or not app_private.company_sign_in_ok(proc.workspace_id) then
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

-- The people of a workspace: as company_sign_in left it (with how each signs in), with the level check.
create or replace function public.list_people(target_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  admin boolean;
  org uuid;
  c app_private.company_sign_in;
begin
  if not app_private.is_workspace_member(target_workspace) or not app_private.session_level_ok(target_workspace)
     or not app_private.company_sign_in_ok(target_workspace) then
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

-- 1. Switching it on or off: the owner only, from a session that has given its code (or whose company sign-in counts
-- as it), and through company sign-in where it is required; recorded in the audit trail of every workspace of the
-- organization.
create function public.set_two_step_required(target_organization uuid, required boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  org public.organizations;
begin
  if caller is null then
    raise exception 'Sign in required' using errcode = '28000';
  end if;
  select * into org from public.organizations where id = target_organization for update;
  if not found or org.created_by is distinct from caller or not app_private.company_sign_in_ok_for_organization(target_organization) then
    raise exception 'FORBIDDEN: only the organization''s owner can change this' using errcode = '42501';
  end if;
  if not app_private.session_has_code(target_organization) then
    raise exception 'CODE_NEEDED: sign in with the code from your authenticator app first' using errcode = '42501';
  end if;
  if required is null then
    raise exception 'Say whether it is required' using errcode = '22023';
  end if;
  if org.two_step_required = required then
    return jsonb_build_object('required', required, 'changed', false);
  end if;
  update public.organizations
     set two_step_required = required, two_step_set_by = caller, two_step_set_at = now()
   where id = target_organization;
  insert into public.workspace_audit (workspace_id, kind, actor, subject_label, detail)
  select w.id, case when required then 'two_step_required' else 'two_step_not_required' end, caller, org.name, ''
    from public.workspaces w where w.organization_id = target_organization;
  return jsonb_build_object('required', required, 'changed', true);
end $$;
grant execute on function public.set_two_step_required(uuid, boolean) to authenticated;

-- 5. What the screens need before anything else loads, readable at aal1: the session's level, and every
-- organization the person belongs to or owns, with whether it requires two-step sign-in, whether the person is its
-- owner, and whether a company sign-in counts as the code there.
create function public.two_step_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'level', nullif(app_private.session_aal(), ''),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'required', o.two_step_required,
                                          'owner', o.created_by = (select auth.uid()), 'setAt', o.two_step_set_at,
                                          'codeCounted', app_private.company_sign_in_counts_as_code(o.id))
                       order by o.name)
        from public.organizations o
       where o.created_by = (select auth.uid())
          or exists (select 1 from public.workspaces w join public.workspace_members m on m.workspace_id = w.id
                      where w.organization_id = o.id and m.user_id = (select auth.uid()))), '[]'::jsonb))
$$;
grant execute on function public.two_step_status() to authenticated;

-- 6. An admin removing another member's authenticator apps. Asked first (no write), then recorded once journey-invite
-- has removed them with Supabase's admin call. The admin must have given their own code (or a company sign-in that
-- counts as it), so a password alone cannot take another person's second step away.
create function public.two_step_removal_allowed(target_workspace uuid, target_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  label text;
begin
  if not app_private.is_workspace_admin(target_workspace) then
    raise exception 'FORBIDDEN: only an admin of this workspace can do this' using errcode = '42501';
  end if;
  if not app_private.session_has_code((select w.organization_id from public.workspaces w where w.id = target_workspace)) then
    raise exception 'CODE_NEEDED: sign in with the code from your authenticator app first' using errcode = '42501';
  end if;
  if target_user = (select auth.uid()) then
    raise exception 'OWN_ACCOUNT: remove your own in Settings, You' using errcode = '22023';
  end if;
  select coalesce(nullif(trim(p.display_name), ''), 'Unnamed member') into label
    from public.workspace_members m left join public.profiles p on p.id = m.user_id
   where m.workspace_id = target_workspace and m.user_id = target_user;
  if not found then
    raise exception 'NOT_FOUND: that person is not a member of this workspace' using errcode = 'P0002';
  end if;
  return label;
end $$;
create function public.record_two_step_removed(target_workspace uuid, target_user uuid, removed integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  label text := public.two_step_removal_allowed(target_workspace, target_user);
begin
  if removed is null or removed < 0 then
    raise exception 'Say how many were removed' using errcode = '22023';
  end if;
  insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label, detail)
  values (target_workspace, 'two_step_removed', (select auth.uid()), target_user, label,
          case when removed = 1 then '1 authenticator app' else removed || ' authenticator apps' end);
end $$;
grant execute on function public.two_step_removal_allowed(uuid, uuid) to authenticated;
grant execute on function public.record_two_step_removed(uuid, uuid, integer) to authenticated;
