-- Behaviour checks for two-step sign-in required by an organization (migration two_step_required). A session's
-- level is the `aal` claim: "aal1" after the password, "aal2" after the code. Rolls back: success ends with the
-- error "ALL_TESTS_PASSED (9 groups)"; any other error names the failed check. All names are made up.

create function pg_temp.as_user(u uuid, level text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', level)::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.as_user(uuid, text) to authenticated;

-- Every table of public that carries a workspace, and how many of its rows of one workspace this session sees.
create function pg_temp.visible(target uuid) returns table (tbl text, n bigint) language plpgsql as $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'workspace_id' and x.table_type = 'BASE TABLE' order by 1 loop
    tbl := t;
    execute format('select count(*) from public.%I where workspace_id = $1', t) into n using target;
    return next;
  end loop;
end $$;
grant execute on function pg_temp.visible(uuid) to authenticated;

do $test$
declare
  owner_u uuid := gen_random_uuid(); member_u uuid := gen_random_uuid(); other_u uuid := gen_random_uuid();
  org_req uuid; org_free uuid; ws_req uuid; ws_req2 uuid; ws_free uuid; p_req uuid; p_free uuid; proj_req uuid; item_req uuid;
  n bigint; t text; j jsonb; label text; passed int := 0;
  seen record;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (owner_u, 'owner-' || owner_u || '@example.test', now(), now()),
    (member_u, 'member-' || member_u || '@example.test', now(), now()),
    (other_u, 'other-' || other_u || '@example.test', now(), now());
  -- Rows record who made them from the session, as they do for a signed-in person.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  update public.profiles set display_name = 'Made-up member' where id = member_u;
  update public.profiles set display_name = 'Made-up other' where id = other_u;
  insert into public.organizations (name, created_by) values ('Made-up requiring', owner_u) returning id into org_req;
  insert into public.organizations (name, created_by) values ('Made-up free', owner_u) returning id into org_free;
  insert into public.workspaces (organization_id, name, created_by) values (org_req, 'R1', owner_u) returning id into ws_req;
  insert into public.workspaces (organization_id, name, created_by) values (org_req, 'R2', owner_u) returning id into ws_req2;
  insert into public.workspaces (organization_id, name, created_by) values (org_free, 'F1', owner_u) returning id into ws_free;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values
    (ws_req, owner_u, 'admin', true), (ws_req2, owner_u, 'admin', true), (ws_free, owner_u, 'admin', true),
    (ws_req, member_u, 'editor', false), (ws_free, member_u, 'editor', false), (ws_req, other_u, 'viewer', false);
  insert into public.processes (workspace_id, name) values (ws_req, 'Made-up invoices') returning id into p_req;
  insert into public.processes (workspace_id, name) values (ws_free, 'Made-up orders') returning id into p_free;
  insert into public.process_sources (workspace_id, process_id, source_key, title, file_name, format, kind, segments, byte_size, created_by)
    values (ws_req, p_req, 'S1', 'Made-up notes', 'notes.txt', 'txt', 'notes', '[{"id":"P1","text":"made up"}]', 10, member_u);
  insert into public.requirements (workspace_id, process_id, code, requirement_type, statement, origin, sort_order)
    values (ws_req, p_req, 'FR-001', 'functional', 'Made-up requirement', 'user', 1);
  insert into public.delivery_projects (workspace_id, name) values (ws_req, 'Made-up board') returning id into proj_req;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title) values (ws_req, proj_req, 'story', 'Made-up item') returning id into item_req;
  insert into public.workspace_settings (workspace_id, assessment, updated_by) values (ws_req, '{}', owner_u);
  update public.organizations set two_step_required = true where id = org_req;

  -- 1. Every table that carries a workspace has the restrictive rule, and so do workspaces and organizations, so
  --    a table added later without it fails here.
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'workspace_id' and x.table_type = 'BASE TABLE'
           union select unnest(array['workspaces', 'organizations']) loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'two_step_level' and permissive = 'RESTRICTIVE') then
      raise exception 'FAILED 1: % has no two-step rule', t;
    end if;
  end loop;
  passed := passed + 1;

  -- 2. A session without the code reads nothing of a requiring organization: no row of any table, nor the
  --    workspace, the organization or a fellow member's name.
  perform pg_temp.as_user(member_u, 'aal1');
  for seen in select * from pg_temp.visible(ws_req) loop
    if seen.n <> 0 then raise exception 'FAILED 2a: % shows % rows of the requiring workspace at aal1', seen.tbl, seen.n; end if;
  end loop;
  select count(*) into n from public.workspaces where id = ws_req;
  if n <> 0 then raise exception 'FAILED 2b: the requiring workspace is listed at aal1'; end if;
  select count(*) into n from public.organizations where id = org_req;
  if n <> 0 then raise exception 'FAILED 2c: the requiring organization is listed at aal1'; end if;
  select count(*) into n from public.profiles where id = other_u;
  if n <> 0 then raise exception 'FAILED 2d: a fellow member''s name is readable at aal1'; end if;
  -- What the server functions read with the caller's own token to decide membership finds nothing.
  select count(*) into n from public.workspace_members where workspace_id = ws_req and user_id = member_u;
  if n <> 0 then raise exception 'FAILED 2e: journey-ai''s and journey-extract''s membership read finds the member at aal1'; end if;
  passed := passed + 1;

  -- 3. ... and writes nothing: no insert, no update, no delete, and no function that acts with the owner's rights.
  begin insert into public.processes (workspace_id, name) values (ws_req, 'Made-up new');
    raise exception 'FAILED 3a: a process was added at aal1'; exception when insufficient_privilege then null; end;
  update public.processes set name = 'Changed' where id = p_req;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAILED 3b: a process was changed at aal1'; end if;
  delete from public.delivery_work_items where id = item_req;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAILED 3c: a work item was deleted at aal1'; end if;
  begin perform public.model_start_draft(p_req);
    raise exception 'FAILED 3d: a draft was started at aal1'; exception when others then
      if sqlerrm like 'FAILED%' then raise; end if; end;
  begin perform public.list_people(ws_req);
    raise exception 'FAILED 3e: the people were listed at aal1'; exception when others then
      if sqlerrm like 'FAILED%' then raise; end if; end;
  perform pg_temp.as_user(owner_u, 'aal1');
  begin perform public.invite_member(ws_req, 'new-person@example.test', 'viewer', null, false);
    raise exception 'FAILED 3f: an invitation was sent at aal1'; exception when others then
      if sqlerrm like 'FAILED%' then raise; end if; end;
  begin perform public.create_workspace(org_req, 'R3');
    raise exception 'FAILED 3g: a workspace was added to the requiring organization at aal1'; exception when insufficient_privilege then null; end;
  passed := passed + 1;

  -- 4. With the code given, everything is as today: reads, writes and the functions.
  perform pg_temp.as_user(member_u, 'aal2');
  select v.n into n from pg_temp.visible(ws_req) v where v.tbl = 'processes';
  if n <> 1 then raise exception 'FAILED 4a: the process is not readable at aal2'; end if;
  select count(*) into n from public.workspace_members where workspace_id = ws_req and user_id = member_u;
  if n <> 1 then raise exception 'FAILED 4b: the membership read finds nothing at aal2'; end if;
  insert into public.processes (workspace_id, name) values (ws_req, 'Made-up second');
  j := public.model_start_draft(p_req);
  if j is null then raise exception 'FAILED 4c: no draft at aal2'; end if;
  perform pg_temp.as_user(owner_u, 'aal2');
  perform public.create_workspace(org_req, 'R3');
  select count(*) into n from public.profiles where id = other_u;
  if n <> 1 then raise exception 'FAILED 4d: a fellow member''s name is not readable at aal2'; end if;
  passed := passed + 1;

  -- 5. Any other organization is as today at aal1, also for a person who is in both.
  perform pg_temp.as_user(member_u, 'aal1');
  select v.n into n from pg_temp.visible(ws_free) v where v.tbl = 'processes';
  if n <> 1 then raise exception 'FAILED 5a: the free organization''s process is hidden at aal1'; end if;
  insert into public.processes (workspace_id, name) values (ws_free, 'Made-up third');
  j := public.model_start_draft(p_free);
  select count(*) into n from public.workspaces where id = ws_free;
  if n <> 1 then raise exception 'FAILED 5b: the free workspace is not listed at aal1'; end if;
  -- A session with no level at all (an older token) counts as aal1.
  perform set_config('request.jwt.claims', json_build_object('sub', member_u, 'role', 'authenticated')::text, true);
  select v.n into n from pg_temp.visible(ws_req) v where v.tbl = 'processes';
  if n <> 0 then raise exception 'FAILED 5c: a session with no level reads the requiring workspace'; end if;
  passed := passed + 1;

  -- 6. Only the owner switches it, and only after giving the code; each switch is in the audit trail of every
  --    workspace of the organization.
  perform pg_temp.as_user(member_u, 'aal2');
  begin perform public.set_two_step_required(org_free, true);
    raise exception 'FAILED 6a: a member who is not the owner switched it'; exception when insufficient_privilege then null; end;
  perform pg_temp.as_user(owner_u, 'aal1');
  begin perform public.set_two_step_required(org_free, true);
    raise exception 'FAILED 6b: the owner switched it on without the code'; exception when insufficient_privilege then null; end;
  begin perform public.set_two_step_required(org_req, false);
    raise exception 'FAILED 6c: the owner switched it off without the code'; exception when insufficient_privilege then null; end;
  perform pg_temp.as_user(owner_u, 'aal2');
  j := public.set_two_step_required(org_free, true);
  if not (j ->> 'changed')::boolean then raise exception 'FAILED 6d: switching on changed nothing'; end if;
  j := public.set_two_step_required(org_free, true);
  if (j ->> 'changed')::boolean then raise exception 'FAILED 6e: switching on twice changed it twice'; end if;
  execute 'reset role';
  select count(*) into n from public.workspace_audit where workspace_id = ws_free and kind = 'two_step_required' and actor = owner_u;
  if n <> 1 then raise exception 'FAILED 6f: % audit rows for switching on, not 1', n; end if;
  select count(*) into n from public.organizations where id = org_free and two_step_required and two_step_set_by = owner_u and two_step_set_at is not null;
  if n <> 1 then raise exception 'FAILED 6g: who and when are not recorded'; end if;
  perform pg_temp.as_user(owner_u, 'aal2');
  j := public.set_two_step_required(org_free, false);
  execute 'reset role';
  select count(*) into n from public.workspace_audit where workspace_id = ws_free and kind = 'two_step_not_required';
  if n <> 1 then raise exception 'FAILED 6h: switching off is not in the audit trail'; end if;
  passed := passed + 1;

  -- 7. What the screens read first works at aal1: the level, and each organization with whether it requires it.
  perform pg_temp.as_user(member_u, 'aal1');
  j := public.two_step_status();
  if j ->> 'level' <> 'aal1' then raise exception 'FAILED 7a: level %', j ->> 'level'; end if;
  if jsonb_array_length(j -> 'organizations') <> 2 then raise exception 'FAILED 7b: % organizations, not 2', jsonb_array_length(j -> 'organizations'); end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'organizations') o where o ->> 'id' = org_req::text and (o ->> 'required')::boolean and not (o ->> 'owner')::boolean) then
    raise exception 'FAILED 7c: the requiring organization is not named as requiring'; end if;
  perform pg_temp.as_user(owner_u, 'aal1');
  j := public.two_step_status();
  if not exists (select 1 from jsonb_array_elements(j -> 'organizations') o where o ->> 'id' = org_req::text and (o ->> 'owner')::boolean) then
    raise exception 'FAILED 7d: the owner is not told they own it'; end if;
  passed := passed + 1;

  -- 8. An admin who has given their own code may remove another member's apps; it is recorded with the name.
  perform pg_temp.as_user(member_u, 'aal2');
  begin perform public.two_step_removal_allowed(ws_req, other_u);
    raise exception 'FAILED 8a: an editor may remove another person''s apps'; exception when insufficient_privilege then null; end;
  perform pg_temp.as_user(owner_u, 'aal1');
  begin perform public.two_step_removal_allowed(ws_free, member_u);
    raise exception 'FAILED 8b: an admin without the code may remove another person''s apps'; exception when insufficient_privilege then null; end;
  perform pg_temp.as_user(owner_u, 'aal2');
  begin perform public.two_step_removal_allowed(ws_req, owner_u);
    raise exception 'FAILED 8c: an admin removed their own here'; exception when invalid_parameter_value then null; end;
  begin perform public.two_step_removal_allowed(ws_req2, member_u);
    raise exception 'FAILED 8d: the apps of a person outside the workspace'; exception when no_data_found then null; end;
  label := public.two_step_removal_allowed(ws_req, other_u);
  if label <> 'Made-up other' then raise exception 'FAILED 8e: label %', label; end if;
  perform public.record_two_step_removed(ws_req, other_u, 1);
  execute 'reset role';
  select count(*) into n from public.workspace_audit where workspace_id = ws_req and kind = 'two_step_removed'
     and actor = owner_u and subject_user = other_u and subject_label = 'Made-up other' and detail = '1 authenticator app';
  if n <> 1 then raise exception 'FAILED 8f: the removal is not in the audit trail as it should be'; end if;
  passed := passed + 1;

  -- 9. The server functions' own key (the service role) passes every check, as before.
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  if not app_private.session_level_ok(ws_req) or not app_private.organization_level_ok(org_req) then
    raise exception 'FAILED 9: the service role is refused'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
