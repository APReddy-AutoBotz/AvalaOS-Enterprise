-- The weekday email, one workspace at a time (round 3, block 1 of claude/review-round-2-and-round-3-12-dec.md;
-- finding 2 of the load check, #431). NOT APPLIED: it waits for a rolled-back trial with
-- supabase/tests/digest_by_workspace.sql, then the owner's yes.
--
-- needs_digest_input() returns everything the run needs in one answer: every person, process (with its whole
-- model), comment and board item of every organization. On the load check's made-up organization (300 processes)
-- that one answer is 26 MB, which journey-notify holds as text and as parsed objects, against a function's 256 MB.
-- So:
--   needs_digest_workspaces()        makes everyone's email settings, as needs_digest_input() does first, and lists
--                                    every workspace, in order of its id;
--   needs_digest_input_for(workspace) the same keys and the same rows as needs_digest_input(), for one workspace.
-- journey-notify reads one workspace, sends its emails, records them, then reads the next. needs_digest_input()
-- is left exactly as it is: the journey-notify deployed today calls it, and so does the new one while these two
-- functions are not there.
--
-- Like needs_digest_input(), both are for the service role only (journey-notify's own key). Functions are created
-- closed (app_private_execute); the revoke from public is said again here, as the rule asks.

create function public.needs_digest_workspaces() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  -- Everyone who belongs to a workspace gets settings (on by default, with their own token), as in
  -- needs_digest_input(), so the per-workspace reads that follow find every person.
  insert into public.notification_settings (user_id)
  select distinct m.user_id from public.workspace_members m
  on conflict (user_id) do nothing;

  -- Every workspace, members or not, so the per-workspace reads hold exactly the rows of the whole read.
  return coalesce((select jsonb_agg(w.id order by w.id) from public.workspaces w), '[]'::jsonb);
end $$;

-- Each part is needs_digest_input()'s own query (migration digest_counts_and_comments) with one more condition:
-- the row's workspace. Keep the two in step: a change to one is a change to both, and the database test compares
-- them row for row.
create function public.needs_digest_input_for(target_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspaceId', w.id, 'workspace', w.name, 'organization', coalesce(o.name, ''),
        'userId', m.user_id, 'email', coalesce(u.email, ''), 'name', coalesce(pr.display_name, ''),
        'access', m.role, 'job', m.job, 'canApprove', m.can_approve,
        'emailOn', s.needs_email, 'token', s.unsubscribe_token))
      from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      left join public.organizations o on o.id = w.organization_id
      join auth.users u on u.id = m.user_id
      left join public.profiles pr on pr.id = m.user_id
      join public.notification_settings s on s.user_id = m.user_id
      where m.workspace_id = target_workspace), '[]'::jsonb),
    'processes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspaceId', p.workspace_id, 'id', p.id, 'name', p.name,
        'analystId', p.analyst_id, 'architectId', p.architect_id, 'approverId', p.approver_id,
        'status', case
          when ap.id is not null and wk.id is not null and wk.edit_seq > 0 then 'changed'
          when ap.id is not null then 'approved'
          when wk.id is not null or exists (select 1 from public.process_model_revisions r where r.process_id = p.id) then 'draft'
          else 'none' end,
        'openQuestions', coalesce(jsonb_array_length(jsonb_path_query_array(coalesce(wk.model, ap.model), '$.openQuestions[*] ? (@.status == "open")')), 0),
        'proposalsWaiting', (select count(*) from public.work_item_proposals x
          where x.process_id = p.id and x.derivation_key is not null and x.state in ('proposed', 'selected', 'edited')),
        'model', coalesce(wk.model, ap.model),
        'look', lk.look,
        'dismissed', coalesce(lk.dismissed, '[]'::jsonb)))
      from public.processes p
      left join lateral (select r.id, r.model, r.edit_seq from public.process_model_revisions r
        where r.process_id = p.id and r.state = 'working' order by r.rev_no desc limit 1) wk on true
      left join lateral (select r.id, r.model from public.process_model_revisions r
        where r.process_id = p.id and r.state = 'approved' order by r.rev_no desc limit 1) ap on true
      left join public.process_source_looks lk on lk.process_id = p.id
      where p.archived_at is null and p.workspace_id = target_workspace), '[]'::jsonb),
    'seen', coalesce((
      select jsonb_agg(jsonb_build_object('userId', d.user_id, 'workspaceId', d.workspace_id, 'keys', to_jsonb(d.seen_keys)))
      from app_private.needs_digest_state d
      where d.workspace_id = target_workspace), '[]'::jsonb),
    'assigned', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspaceId', i.workspace_id, 'ownerId', i.owner_id, 'id', i.id, 'title', i.title, 'type', i.item_type,
        'projectId', i.project_id, 'project', pj.name, 'assignedBy', coalesce(pr.display_name, ''), 'assignedAt', e.created_at))
      from public.delivery_work_items i
      join public.delivery_projects pj on pj.id = i.project_id and pj.archived_at is null
      join lateral (select ev.actor_id, ev.created_at from public.delivery_work_item_events ev
        where ev.work_item_id = i.id and (ev.kind = 'created' or (ev.field = 'owner' and ev.new_value = i.owner_id::text))
        order by ev.id desc limit 1) e on true
      left join public.profiles pr on pr.id = e.actor_id
      where i.owner_id is not null and i.status <> 'done' and e.actor_id is not null and e.actor_id <> i.owner_id
        and i.workspace_id = target_workspace), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspaceId', c.workspace_id, 'processId', c.process_id, 'id', c.id, 'docType', c.doc_type,
        'sectionKey', c.section_key, 'sectionTitle', c.section_title, 'authorId', c.author_id,
        'author', coalesce(pr.display_name, ''), 'createdAt', c.created_at) order by c.created_at)
      from public.document_comments c
      join public.processes p on p.id = c.process_id and p.archived_at is null
      left join public.profiles pr on pr.id = c.author_id
      where c.resolved_at is null and c.workspace_id = target_workspace), '[]'::jsonb)
  );
end $$;

revoke all on function public.needs_digest_workspaces() from public, anon, authenticated;
revoke all on function public.needs_digest_input_for(uuid) from public, anon, authenticated;
grant execute on function public.needs_digest_workspaces() to service_role;
grant execute on function public.needs_digest_input_for(uuid) to service_role;
