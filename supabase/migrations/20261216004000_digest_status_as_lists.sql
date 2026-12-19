-- The weekday email's status of a process as My work and the Processes page give it (overnight plan of 16 December
-- 2026, third chat, block 3). The lists read version_states: with a kept version, a process has changes waiting for
-- approval when its working draft has edits, or when a person saved a change since that version (a section edit,
-- a choice of approach, a tester's edit; the change record, draft_changes). The email's input counted only the
-- working draft's edits, so after a section edit My work told the approver "Changes since the approved revision
-- are waiting for approval" and the weekday email did not. A process with no kept version is unchanged (the
-- subquery finds no version, so the comparison is null and the line does not apply).
--
-- Both reads change, as migration digest_by_workspace asks (its test compares them row for row): the whole read
-- needs_digest_input() and the per-workspace needs_digest_input_for(). Nothing else in them changes. Their rights
-- are unchanged (create or replace keeps them; restated below).
--
-- To undo: put back the two functions as migrations digest_counts_and_comments and digest_by_workspace wrote them.
-- Test: supabase/tests/digest_matches_lists.sql.

create or replace function public.needs_digest_input() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  -- Everyone who belongs to a workspace gets settings (on by default, with their own token).
  insert into public.notification_settings (user_id)
  select distinct m.user_id from public.workspace_members m
  on conflict (user_id) do nothing;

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
      join public.notification_settings s on s.user_id = m.user_id), '[]'::jsonb),
    'processes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspaceId', p.workspace_id, 'id', p.id, 'name', p.name,
        'analystId', p.analyst_id, 'architectId', p.architect_id, 'approverId', p.approver_id,
        'status', case
          when ap.id is not null and wk.id is not null and wk.edit_seq > 0 then 'changed'
          -- A person's change since the latest kept version (a section edit, a choice, a tester's edit, …), as
          -- version_states counts it: the process page offers Approve and My work names it to the approver.
          when ap.id is not null and exists (select 1 from public.draft_changes d
            where d.process_id = p.id and d.origin = 'person'
              and d.id > (select v.change_mark from public.approved_versions v where v.process_id = p.id order by v.number desc limit 1)) then 'changed'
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
      where p.archived_at is null), '[]'::jsonb),
    'seen', coalesce((
      select jsonb_agg(jsonb_build_object('userId', d.user_id, 'workspaceId', d.workspace_id, 'keys', to_jsonb(d.seen_keys)))
      from app_private.needs_digest_state d), '[]'::jsonb),
    -- Open board items whose current owner was set by someone else: the latest of the item's creation
    -- and the change that gave it this owner, from the history. Self-assigned work is not emailed.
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
      where i.owner_id is not null and i.status <> 'done' and e.actor_id is not null and e.actor_id <> i.owner_id), '[]'::jsonb),
    -- Open review comments on document sections of processes still in use, oldest first. Who wrote them by
    -- name only; the email leaves out each person's own and those already in an earlier email.
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspaceId', c.workspace_id, 'processId', c.process_id, 'id', c.id, 'docType', c.doc_type,
        'sectionKey', c.section_key, 'sectionTitle', c.section_title, 'authorId', c.author_id,
        'author', coalesce(pr.display_name, ''), 'createdAt', c.created_at) order by c.created_at)
      from public.document_comments c
      join public.processes p on p.id = c.process_id and p.archived_at is null
      left join public.profiles pr on pr.id = c.author_id
      where c.resolved_at is null), '[]'::jsonb)
  );
end $$;

create or replace function public.needs_digest_input_for(target_workspace uuid) returns jsonb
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
          -- A person's change since the latest kept version (a section edit, a choice, a tester's edit, …), as
          -- version_states counts it: the process page offers Approve and My work names it to the approver.
          when ap.id is not null and exists (select 1 from public.draft_changes d
            where d.process_id = p.id and d.origin = 'person'
              and d.id > (select v.change_mark from public.approved_versions v where v.process_id = p.id order by v.number desc limit 1)) then 'changed'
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

revoke all on function public.needs_digest_input() from public, anon, authenticated;
revoke all on function public.needs_digest_input_for(uuid) from public, anon, authenticated;
grant execute on function public.needs_digest_input() to service_role;
grant execute on function public.needs_digest_input_for(uuid) to service_role;
