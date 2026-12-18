-- The AI use report, for an admin (the first chat's night of 12 to 13 December 2026, task 3 of
-- claude/review-and-night-plan-2-13-dec.md; kept open for the owner). Settings → AI shows this month's use to every
-- member, read row by row from ai_usage (domain/ai/usage.ts). An admin's report covers up to 24 months, so it is
-- summed here instead of being read a row at a time: one row per month, person, task, key and model, with requests,
-- those that did not complete, and tokens in and out; and the readings of the sources, which are the only AI work the
-- records tie to a process (extraction_runs), by month and process. Nothing new is recorded and nothing is changed.
--
-- It runs with the caller's own rights, so the tables' rules apply as for any read, and it refuses anyone who is not
-- an admin of the workspace. People are returned by their id; the page names them from the members' list, never by an
-- email address. Without this migration the page falls back to this month, read as today (journey/store).

create function public.ai_use_report(target_workspace uuid, from_month date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  this_month date := date_trunc('month', now() at time zone 'UTC')::date;
  first_month date := greatest(date_trunc('month', coalesce(from_month, this_month))::date, (this_month - interval '23 months')::date);
  since timestamptz := first_month::timestamp at time zone 'UTC';
begin
  if not app_private.is_workspace_admin(target_workspace) then
    raise exception 'FORBIDDEN: only an admin can read the AI use report' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'from', to_char(first_month, 'YYYY-MM'),
    'use', coalesce((
      select jsonb_agg(jsonb_build_object('month', u.month, 'userId', u.user_id, 'task', u.task, 'keySource', u.key_source,
        'model', u.model, 'provider', u.provider, 'calls', u.calls, 'failed', u.failed, 'inputTokens', u.input_tokens,
        'outputTokens', u.output_tokens) order by u.month, u.task, u.user_id)
      from (
        select to_char(date_trunc('month', a.created_at at time zone 'UTC'), 'YYYY-MM') as month, a.user_id, a.task, a.key_source,
          a.model, a.provider, count(*) as calls, count(*) filter (where a.status <> 'ok') as failed,
          sum(a.input_tokens) as input_tokens, sum(a.output_tokens) as output_tokens
        from public.ai_usage a
        where a.workspace_id = target_workspace and a.created_at >= since
        group by 1, 2, 3, 4, 5, 6
      ) u), '[]'::jsonb),
    'readings', coalesce((
      select jsonb_agg(jsonb_build_object('month', r.month, 'processId', r.process_id, 'process', r.name, 'runs', r.runs,
        'failed', r.failed, 'inputTokens', r.input_tokens, 'outputTokens', r.output_tokens) order by r.month, r.name)
      from (
        select to_char(date_trunc('month', e.created_at at time zone 'UTC'), 'YYYY-MM') as month, e.process_id, p.name,
          count(*) as runs, count(*) filter (where e.status = 'failed') as failed,
          sum(e.input_tokens) as input_tokens, sum(e.output_tokens) as output_tokens
        from public.extraction_runs e
        join public.processes p on p.id = e.process_id
        where e.kind = 'process' and e.workspace_id = target_workspace and e.created_at >= since
        group by 1, 2, 3
      ) r), '[]'::jsonb));
end $$;

revoke all on function public.ai_use_report(uuid, date) from public, anon;
grant execute on function public.ai_use_report(uuid, date) to authenticated;
