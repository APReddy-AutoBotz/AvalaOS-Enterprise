-- Deleting a workspace or an organization on request (the privacy page's promise; runbook
-- claude/runbook-delete-a-workspace-13-dec.md). Rehearsed on the scratch database on 12 December 2026:
--
-- * A bare `delete from public.workspaces` (or organizations) as postgres takes every row of the workspace with it,
--   by the database's own links, and its AI key leaves Vault (workspace_key_leaves_vault). Nothing in any table
--   names it afterwards. Accounts stay, by design: a person may be in other workspaces.
-- * One link refuses it: a document revision that names the model revision it was built from
--   (document_revisions.model_revision_id, two links with no ON DELETE). The process's revisions and the document's
--   revisions go in separate cascades, so the first is refused while the second still names it. Nothing writes
--   that table today, so a workspace with no such row deletes; one with a row could not be deleted at all.
-- * Nothing checks that the id typed is the workspace meant, nothing counts what went for the reply to the customer,
--   and the weekday email's progress row (digest_resume, if applied) keeps naming a deleted workspace.
--
-- This migration:
-- 1. gives the two document-revision links ON DELETE CASCADE, so a document revision goes with the model revision
--    it was built from, as it already goes with its document;
-- 2. adds app_private.delete_workspace(id, name) and app_private.delete_organization(id, name), for the owner in
--    the SQL editor. Each refuses unless the name typed is the workspace's (or organization's) own, deletes, checks
--    that no table still holds a row of the workspace (else it raises, and nothing is deleted), forgets the
--    workspace in the weekday email's progress row if that table exists, and returns a receipt: what went, counted,
--    and how many people are left with no workspace. Never callable by visitors, signed-in people or the server's
--    own key: postgres only.
-- Nothing else changes. Works before and after: no screen and no server function calls either function.

alter table public.document_revisions drop constraint document_revisions_model_revision_id_fkey;
alter table public.document_revisions add constraint document_revisions_model_revision_id_fkey
  foreign key (model_revision_id) references public.process_model_revisions (id) on delete cascade;
alter table public.document_revisions drop constraint document_revisions_model_same_ws;
alter table public.document_revisions add constraint document_revisions_model_same_ws
  foreign key (model_revision_id, workspace_id) references public.process_model_revisions (id, workspace_id) on delete cascade;

-- What one workspace holds, counted, for the receipt. Counts only: never a name or text of its content.
create function app_private.workspace_holds(target uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'processes', (select count(*) from public.processes where workspace_id = target),
    'sources', (select count(*) from public.process_sources where workspace_id = target),
    'approvedVersions', (select count(*) from public.approved_versions where workspace_id = target),
    'boards', (select count(*) from public.delivery_projects where workspace_id = target),
    'workItems', (select count(*) from public.delivery_work_items where workspace_id = target),
    'members', (select count(*) from public.workspace_members where workspace_id = target),
    'invitations', (select count(*) from public.workspace_invites where workspace_id = target),
    'aiKey', exists (select 1 from app_private.workspace_ai_keys where workspace_id = target));
$$;

-- Deletes the given workspaces (all of one organization, or one), after the checks; shared by the two below.
create function app_private.delete_workspaces(targets uuid[])
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  t record;
  n bigint;
  holds jsonb := '{}';
  w uuid;
  alone int;
begin
  foreach w in array targets loop
    holds := holds || jsonb_build_object(w::text, app_private.workspace_holds(w));
  end loop;
  -- People whose only workspaces are these: their accounts stay; the owner asks the customer about them.
  select count(*) into alone from (
    select m.user_id from public.workspace_members m where m.workspace_id = any(targets)
    except select m.user_id from public.workspace_members m where not (m.workspace_id = any(targets))) x;
  -- The weekday email's progress row (migration digest_resume), when it exists, stops naming them.
  if to_regclass('app_private.needs_digest_run') is not null then
    execute 'update app_private.needs_digest_run
               set finished = array(select x from unnest(finished) x where not (x = any($1))),
                   last_finished = case when last_finished = any($1) then null else last_finished end,
                   partial_workspace = case when partial_workspace = any($1) then null else partial_workspace end,
                   partial_people = case when partial_workspace = any($1) then ''{}''::uuid[] else partial_people end'
      using targets;
  end if;
  delete from public.workspaces where id = any(targets);
  -- Nothing of them may stay in any table that carries a workspace; otherwise nothing is deleted.
  for t in
    select format('%I.%I', c.table_schema, c.table_name) tbl
    from information_schema.columns c
    join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
    where c.column_name = 'workspace_id' and c.table_schema in ('public', 'app_private')
  loop
    execute format('select count(*) from %s where workspace_id = any($1)', t.tbl) into n using targets;
    if n > 0 then
      raise exception 'LEFT_BEHIND: % still holds % rows of a deleted workspace, so nothing was deleted', t.tbl, n;
    end if;
  end loop;
  select count(*) into n from vault.secrets where name = any(select 'workspace-ai-' || x from unnest(targets) x);
  if n > 0 then raise exception 'LEFT_BEHIND: an AI key of a deleted workspace is still in Vault, so nothing was deleted'; end if;
  return jsonb_build_object('workspaces', holds, 'peopleLeftWithNoWorkspace', alone, 'deletedAt', now());
end $$;

create function app_private.delete_workspace(target uuid, confirm_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  ws_name text; org uuid; org_name text; done jsonb; left_in_org int;
begin
  select w.name, w.organization_id, o.name into ws_name, org, org_name
  from public.workspaces w join public.organizations o on o.id = w.organization_id where w.id = target;
  if ws_name is null then raise exception 'NOT_FOUND: no workspace has the id %', target; end if;
  if btrim(coalesce(confirm_name, '')) <> ws_name then
    raise exception 'NAME_MISMATCH: the workspace with this id is named "%" (organization "%"); nothing was deleted', ws_name, org_name;
  end if;
  done := app_private.delete_workspaces(array[target]);
  select count(*) into left_in_org from public.workspaces where organization_id = org;
  return jsonb_build_object('deleted', 'workspace', 'id', target, 'name', ws_name, 'organization', org_name,
    'workspacesLeftInOrganization', left_in_org) || done;
end $$;

create function app_private.delete_organization(target uuid, confirm_name text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  org_name text; ids uuid[]; done jsonb;
begin
  select name into org_name from public.organizations where id = target;
  if org_name is null then raise exception 'NOT_FOUND: no organization has the id %', target; end if;
  if btrim(coalesce(confirm_name, '')) <> org_name then
    raise exception 'NAME_MISMATCH: the organization with this id is named "%"; nothing was deleted', org_name;
  end if;
  select coalesce(array_agg(id), '{}') into ids from public.workspaces where organization_id = target;
  done := app_private.delete_workspaces(ids);
  delete from public.organizations where id = target;
  return jsonb_build_object('deleted', 'organization', 'id', target, 'name', org_name, 'workspaceCount', cardinality(ids)) || done;
end $$;

-- postgres only (the owner in the SQL editor). New functions already start closed to everyone but postgres
-- (app_private_execute); this says so for these four.
revoke all on function app_private.workspace_holds(uuid) from public, anon, authenticated, service_role;
revoke all on function app_private.delete_workspaces(uuid[]) from public, anon, authenticated, service_role;
revoke all on function app_private.delete_workspace(uuid, text) from public, anon, authenticated, service_role;
revoke all on function app_private.delete_organization(uuid, text) from public, anon, authenticated, service_role;
