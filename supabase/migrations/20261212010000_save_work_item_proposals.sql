-- Several work items saved at once, all or nothing (night of 11 to 12 December 2026, block 2). Today the browser
-- saves a merge, a split or "Select all" as separate writes, one per work item: a save that meets someone else's change
-- halfway is refused, but the items written before it stay written (supabase/tests/two_saves_stamps.sql, group 8). This
-- function does the same writes in one statement: it locks every work item the save names, checks each stamp the
-- person read, and writes all of them or none. It runs with the caller's own rights, so the row rules decide as for any
-- write (members read; editors and admins write). Not applied until the owner's yes. The store calls it only from the
-- draft that follows this file (round 2 of 11 to 12 December 2026: saveProposals in journey/store/supabaseStore.ts),
-- which merges only after this is applied.
--
-- p_rows: the work items, each with the columns the store writes (derivation_key, item_type, parent_key, title,
-- description, acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order,
-- base_hash). p_read: for each work item the person read, its stamp as read, or null when it did not exist then.
-- Returns each work item's new stamp, by its key. Refuses with 409 (PT409, CHANGED_MEANWHILE) when a stamp read has
-- moved, or a work item read as new exists now.
create function public.save_work_item_proposals(p_process_id uuid, p_rows jsonb, p_read jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ws uuid;
  r jsonb;
  k text;
  t timestamptz;
  batch uuid := gen_random_uuid();
  stamps jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_typeof(coalesce(p_read, '{}'::jsonb)) <> 'object' then
    raise exception 'The work items must be a list and the stamps read an object.' using errcode = '22023';
  end if;
  select workspace_id into ws from public.processes where id = p_process_id;
  if ws is null then raise exception 'Process not found.' using errcode = 'PT404'; end if;

  -- Every work item the save names, locked in one order, so no other save can change one between the check and the write.
  perform 1 from public.work_item_proposals
    where process_id = p_process_id and derivation_key in (select x ->> 'derivation_key' from jsonb_array_elements(p_rows) x)
    order by derivation_key for update;
  for k in select jsonb_object_keys(coalesce(p_read, '{}'::jsonb)) loop
    t := null;
    select updated_at into t from public.work_item_proposals where process_id = p_process_id and derivation_key = k;
    if (p_read ->> k) is null then
      if t is not null then raise exception 'CHANGED_MEANWHILE' using errcode = 'PT409'; end if;
    elsif t is null or t <> (p_read ->> k)::timestamptz then
      raise exception 'CHANGED_MEANWHILE' using errcode = 'PT409';
    end if;
  end loop;

  for r in select x from jsonb_array_elements(p_rows) x loop
    k := r ->> 'derivation_key';
    if k is null then raise exception 'A work item has no key.' using errcode = '22023'; end if;
    update public.work_item_proposals set
      item_type = r ->> 'item_type', parent_key = r ->> 'parent_key', title = r ->> 'title', description = coalesce(r ->> 'description', ''),
      acceptance_criteria = coalesce(r -> 'acceptance_criteria', '[]'::jsonb),
      step_ids = array(select jsonb_array_elements_text(coalesce(r -> 'step_ids', '[]'::jsonb))),
      requirement_codes = array(select jsonb_array_elements_text(coalesce(r -> 'requirement_codes', '[]'::jsonb))),
      state = r ->> 'state', rejected_reason = r ->> 'rejected_reason', user_edited = coalesce((r ->> 'user_edited')::boolean, false),
      sort_order = coalesce((r ->> 'sort_order')::integer, 0), base_hash = r ->> 'base_hash'
    where process_id = p_process_id and derivation_key = k
    returning updated_at into t;
    if not found then
      begin
        insert into public.work_item_proposals (workspace_id, process_id, batch_id, derivation_key, item_type, parent_key, title, description,
            acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order, base_hash)
          values (ws, p_process_id, batch, k, r ->> 'item_type', r ->> 'parent_key', r ->> 'title', coalesce(r ->> 'description', ''),
            coalesce(r -> 'acceptance_criteria', '[]'::jsonb),
            array(select jsonb_array_elements_text(coalesce(r -> 'step_ids', '[]'::jsonb))),
            array(select jsonb_array_elements_text(coalesce(r -> 'requirement_codes', '[]'::jsonb))),
            r ->> 'state', r ->> 'rejected_reason', coalesce((r ->> 'user_edited')::boolean, false), coalesce((r ->> 'sort_order')::integer, 0), r ->> 'base_hash')
          returning updated_at into t;
      exception when unique_violation then
        raise exception 'CHANGED_MEANWHILE' using errcode = 'PT409';
      end;
    end if;
    stamps := stamps || jsonb_build_object(k, t);
  end loop;
  return stamps;
end $$;

-- Signed-in people call it (editors and admins write through it; the row rules refuse anyone else). Never visitors.
revoke all on function public.save_work_item_proposals(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_work_item_proposals(uuid, jsonb, jsonb) to authenticated;
