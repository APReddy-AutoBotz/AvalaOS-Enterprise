-- Sending board items to Jira Cloud (overnight plan, round 2, item 11; plan claude/tracker-push-plan-10-dec.md).
-- **A file only: not trialled, not applied. It awaits the owner's decision**, as the switch in
-- domain/workitems/tracker.ts (TRACKER_PUSH.on = false) does. Nothing in the product reads these tables yet.
--
-- public.tracker_connections   one per workspace: Jira Cloud's site and project key, who set it and when. Members
--                              read it (the board shows where items go); only admins change it, and only through
--                              the server function that comes with the switch.
-- app_private.tracker_secrets  which Vault secret holds the service account's email and API token, as
--                              app_private.workspace_ai_keys does for AI keys. Nobody but the database owner and
--                              the service role reads it.
-- public.tracker_links         one row per item sent: the item, Jira's id and key, its address, the last status
--                              category read and when, who sent it and when. One row per item, so an item is
--                              never sent twice. Members read; editors write (as confirming items to the board is
--                              today); it goes with its item. The link carries the workspace, against the item's
--                              (id, workspace_id), so it cannot cross workspaces (the walls of 18 November 2026).

create table public.tracker_connections (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  tracker text not null default 'jira_cloud' check (tracker = 'jira_cloud'),
  site text not null check (site ~ '^https://[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$'),
  project_key text not null check (project_key ~ '^[A-Z][A-Z0-9_]{1,9}$'),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.tracker_connections enable row level security;
create policy tracker_connections_select on public.tracker_connections for select to authenticated
  using (app_private.is_workspace_member(workspace_id));
-- No insert, update or delete policy: the connection is set by a security-definer function with the switch.
revoke insert, update, delete, truncate on public.tracker_connections from anon, authenticated;
create index tracker_connections_updated_by_idx on public.tracker_connections (updated_by);

create table app_private.tracker_secrets (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  secret_id uuid not null
);
alter table app_private.tracker_secrets enable row level security;
revoke all on app_private.tracker_secrets from public, anon, authenticated;

create table public.tracker_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  work_item_id uuid not null,
  tracker text not null default 'jira_cloud' check (tracker = 'jira_cloud'),
  external_id text not null check (external_id ~ '^[0-9]{1,18}$'),
  external_key text not null check (external_key ~ '^[A-Z][A-Z0-9_]{1,9}-[0-9]{1,9}$'),
  url text not null check (url ~ '^https://[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net/browse/[A-Z][A-Z0-9_]{1,9}-[0-9]{1,9}$'),
  category text check (category in ('new', 'indeterminate', 'done')),
  read_at timestamptz,
  sent_by uuid references auth.users (id) on delete set null,
  sent_at timestamptz not null default now(),
  unique (work_item_id),
  unique (workspace_id, tracker, external_key),
  foreign key (work_item_id, workspace_id) references public.delivery_work_items (id, workspace_id) on delete cascade
);
alter table public.tracker_links enable row level security;
create policy tracker_links_select on public.tracker_links for select to authenticated
  using (app_private.is_workspace_member(workspace_id));
create policy tracker_links_insert on public.tracker_links for insert to authenticated
  with check (app_private.can_edit_workspace(workspace_id) and sent_by = (select auth.uid()));
create policy tracker_links_update on public.tracker_links for update to authenticated
  using (app_private.can_edit_workspace(workspace_id)) with check (app_private.can_edit_workspace(workspace_id));
-- No delete policy: a link goes only with its item.
revoke truncate on public.tracker_links from anon, authenticated;
create index tracker_links_workspace_idx on public.tracker_links (workspace_id);
create index tracker_links_sent_by_idx on public.tracker_links (sent_by);
