-- The weekday email goes on where it stopped (long day of 12 to 13 December 2026, first chat, block 3; on #440's
-- digest_by_workspace). NOT APPLIED: it waits for a rolled-back trial with supabase/tests/digest_resume.sql, then
-- the owner's yes. It needs digest_by_workspace applied first: journey-notify asks for these two functions only
-- when it reads one workspace at a time.
--
-- With digest_by_workspace, a run that runs out of time stops, records what it did, and the next run starts again
-- at the first workspace. Each run then spends its time on the same first workspaces, and with one run a morning
-- the last ones are never reached. So one row now says where the runs are:
--   last_finished     the last workspace a run finished, in the order of needs_digest_workspaces() (by id). The next
--                     run starts after it, and goes round to the first after the last, so every workspace takes its
--                     turn, morning after morning.
--   day, finished     the workspaces finished on that day (UTC, which holds the schedule's India morning). A second run
--                     the same morning skips them, so no workspace is read twice in a morning.
--   partial_workspace the workspace a run stopped inside, and the people in it it had done. The next run the same
--   partial_people    morning starts there and skips those people, so nobody gets two emails in a morning.
-- A new day starts with nothing finished and nothing partial; last_finished stays, so the turn goes on.
--
-- Service role only (journey-notify's own key), as the other needs_digest_* functions. New functions start closed
-- (app_private_execute); the revoke is said again here.

create table app_private.needs_digest_run (
  id boolean primary key default true check (id),
  day date not null,
  last_finished uuid,
  finished uuid[] not null default '{}',
  partial_workspace uuid,
  partial_people uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table app_private.needs_digest_run enable row level security;
revoke all on app_private.needs_digest_run from public, anon, authenticated;

-- Where the runs are, as of today: on a new day nothing is finished or partial yet, and the turn goes on after
-- last_finished. Nothing stored yet: start at the first workspace.
create function public.needs_digest_run_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object(
      'lastFinished', r.last_finished,
      'finished', case when r.day = (now() at time zone 'utc')::date then to_jsonb(r.finished) else '[]'::jsonb end,
      'partial', case when r.day = (now() at time zone 'utc')::date and r.partial_workspace is not null
        then jsonb_build_object('workspace', r.partial_workspace, 'people', to_jsonb(r.partial_people)) end)
    from app_private.needs_digest_run r),
    jsonb_build_object('lastFinished', null, 'finished', '[]'::jsonb, 'partial', null));
$$;

-- After each workspace a run reads: finished (workspace_done), or stopped inside it with these people done. People
-- done in an earlier run the same morning are kept with them. It answers with the state after the note: never
-- nothing, which PostgREST would send as no body at all.
create function public.needs_digest_run_note(target_workspace uuid, workspace_done boolean, people uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  insert into app_private.needs_digest_run (id, day) values (true, today) on conflict (id) do nothing;
  -- A new day: nothing finished or partial yet.
  update app_private.needs_digest_run set day = today, finished = '{}', partial_workspace = null, partial_people = '{}'
  where id and day <> today;
  if workspace_done then
    update app_private.needs_digest_run set
      last_finished = target_workspace,
      finished = (select array_agg(distinct w) from unnest(finished || target_workspace) w),
      partial_workspace = null, partial_people = '{}', updated_at = now()
    where id;
  else
    update app_private.needs_digest_run set
      partial_workspace = target_workspace,
      partial_people = (select coalesce(array_agg(distinct p), '{}') from unnest(
        case when partial_workspace = target_workspace then partial_people else '{}' end || coalesce(people, '{}')) p),
      updated_at = now()
    where id;
  end if;
  return public.needs_digest_run_state();
end $$;

revoke all on function public.needs_digest_run_state() from public, anon, authenticated;
revoke all on function public.needs_digest_run_note(uuid, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.needs_digest_run_state() to service_role;
grant execute on function public.needs_digest_run_note(uuid, boolean, uuid[]) to service_role;
