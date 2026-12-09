-- "Someone else is running a call on this process" (readiness plan `claude/ba-assistant-readiness-plan-6-dec.md`,
-- item 1.4; overnight plan, round 2, item 10). WRITTEN AS A FILE ONLY: not trialled, not applied. It awaits the
-- owner's decision, because it puts a call's existence on the server for the first time (who started a call on
-- which process, when, and for how long it is planned), where until now nothing of a call was on the server before
-- Save. It holds no notes, no questions, no answers and no names: the name shown comes from `profiles` as today.
-- Before applying: a rolled-back trial with `supabase/tests/running_calls.sql`, reported to the owner, and his yes.
--
-- One row per person per process. `call_started` writes or replaces the caller's own row (an editor or admin of the
-- process's workspace), stamped by the database, and removes every row of the process past its time; `call_finished`
-- removes the caller's own row (at Save and at Discard). A row past its call's length plus one hour is not read
-- (the select rule), so a call left unfinished stops saying "running" on its own. Members read; nobody writes the
-- table directly; a row goes with its process, its workspace and its person.
--
-- Additive only: no existing table, function or rule changes, and the released site and server functions read
-- none of it. To undo: drop the two functions and the table.

create table public.running_calls (
  process_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  minutes integer not null check (minutes in (30, 45, 60)),
  until_at timestamptz not null,
  primary key (process_id, user_id),
  foreign key (process_id, workspace_id) references public.processes (id, workspace_id) on delete cascade
);
create index running_calls_workspace_id_idx on public.running_calls (workspace_id);
create index running_calls_user_id_idx on public.running_calls (user_id);

alter table public.running_calls enable row level security;
-- Members of the workspace read the calls still within their time; nobody writes the table directly.
create policy running_calls_select on public.running_calls for select to authenticated
  using (app_private.is_workspace_member(workspace_id) and until_at > now());
revoke all on public.running_calls from anon;
revoke insert, update, delete, truncate on public.running_calls from authenticated;

-- The caller's call has started on the process: their row written or replaced, stamped here, and the process's rows
-- past their time removed.
create function public.call_started(target_process uuid, target_workspace uuid, call_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '28000';
  end if;
  if call_minutes is null or call_minutes not in (30, 45, 60) then
    raise exception 'BAD_INPUT: a call is 30, 45 or 60 minutes long' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.processes p where p.id = target_process and p.workspace_id = target_workspace)
     or not app_private.can_edit_workspace(target_workspace) then
    raise exception 'FORBIDDEN: a call needs the editor or admin role in the process''s workspace' using errcode = '42501';
  end if;
  delete from public.running_calls r where r.process_id = target_process and r.until_at <= now();
  insert into public.running_calls (process_id, workspace_id, user_id, started_at, minutes, until_at)
  values (target_process, target_workspace, me, now(), call_minutes, now() + make_interval(mins => call_minutes + 60))
  on conflict (process_id, user_id) do update
    set workspace_id = excluded.workspace_id, started_at = excluded.started_at, minutes = excluded.minutes, until_at = excluded.until_at;
end $$;

-- The caller's own call on the process is saved or discarded: their row removed. Nobody removes another's.
create function public.call_finished(target_process uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '28000';
  end if;
  delete from public.running_calls r where r.process_id = target_process and r.user_id = me;
end $$;

revoke all on function public.call_started(uuid, uuid, integer) from public, anon;
revoke all on function public.call_finished(uuid) from public, anon;
grant execute on function public.call_started(uuid, uuid, integer) to authenticated;
grant execute on function public.call_finished(uuid) to authenticated;
