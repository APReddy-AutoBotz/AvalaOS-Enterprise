-- Behaviour checks for two-step sign-in required by an organization (migration 20261219020000_two_step_required, which
-- replaces #437's file and comes after company_sign_in). A session's level is the `aal` claim: "aal1" after the
-- password, "aal2" after the code. Groups 1 to 10 are #437's, with company sign-in's functions on group 10's lists;
-- group 11 is how the two walls meet. Rolls back: success ends with the error "ALL_TESTS_PASSED (11 groups)"; any
-- other error names the failed check. All names are made up.

create function pg_temp.as_user(u uuid, level text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', level)::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.as_user(uuid, text) to authenticated;
-- A session through a company's provider (company sign-in's `amr` entry), at a level.
create function pg_temp.as_company(u uuid, provider uuid, level text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', level,
    'amr', jsonb_build_array(jsonb_build_object('method', 'sso/saml', 'timestamp', 1, 'provider', provider)))::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.as_company(uuid, uuid, text) to authenticated;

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

-- Runs one call and says how it ended: 'ok' (then undone, so it changes nothing for the next), or its error code.
create function pg_temp.outcome(call text) returns text language plpgsql as $$
begin
  execute call;
  raise exception 'undone' using errcode = 'P0099';
exception
  when sqlstate 'P0099' then return 'ok';
  when others then return sqlstate;
end $$;
grant execute on function pg_temp.outcome(text) to authenticated;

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

  -- 10. Every function of public that a signed-in person can call with the owner's rights (it skips the row rules),
  --     read from the database's own catalogue, is either refused without the code, or on the short list of those
  --     safe without it, with its reason. A function added later that is on neither list fails here by name.
  --     "Refused without the code" is proven by the owner of the requiring organization, an admin and approver of
  --     its workspace: without the code the call fails; with the code it succeeds (and is undone) or fails for
  --     another reason, so the code was what stopped it.
  declare
    safe jsonb := jsonb_build_object(
      'two_step_status', 'what the screens read before the code is given: the session''s level and the person''s own organizations, names only',
      'company_sign_in_status', 'what the screens read before anything else: how this session signed in and the person''s own organizations, names and domains only',
      'take_company_invitations', 'acts only for an account made through the provider this session came through, on that account''s own address',
      'set_needs_email', 'the person''s own email setting; no workspace''s content',
      'can_create_organization', 'whether the person may create an organization; no workspace''s content',
      'create_organization', 'makes a new organization, which requires nothing until its owner switches it on; touches no existing workspace',
      'list_walkthrough_requests', 'the platform owner''s list of visitors'' requests from the homepage; no organization''s content',
      'delete_walkthrough_request', 'the platform owner''s, a visitor''s request; no organization''s content',
      'note_walkthrough_reply', 'the platform owner''s, a visitor''s request; no organization''s content',
      'set_walkthrough_request_status', 'the platform owner''s, a visitor''s request; no organization''s content');
    refused jsonb;
    rev uuid;
    fn text; call text; without_code text; with_code text;
  begin
    execute 'reset role';
    select id into rev from public.process_model_revisions where process_id = p_req and state = 'working' limit 1;
    insert into public.workspace_invites (workspace_id, email, role, invited_by) values (ws_req, 'invited-x@example.test', 'viewer', owner_u);
    refused := jsonb_build_object(
      'approve_version', format('select public.approve_version(%L, %L, 0, 0, 0, null, %L, %L, %L, %L, %L)', p_req, rev, '{}', '{}', '{}', '{}', '{}'),
      'cancel_invite', format('select public.cancel_invite(%L, %L)', ws_req, 'invited-x@example.test'),
      'change_member', format('select public.change_member(%L, %L, %L, null, false)', ws_req, other_u, 'editor'),
      'clear_workspace_ai', format('select public.clear_workspace_ai(%L)', ws_req),
      'confirm_proposals', format('select public.confirm_proposals(%L, %L, array[%L])', p_req, proj_req, 'made-up-key'),
      'create_workspace', format('select public.create_workspace(%L, %L)', org_req, 'R9'),
      'invite_member', format('select public.invite_member(%L, %L, %L, null, false)', ws_req, 'new-x@example.test', 'viewer'),
      'invite_send_admit', format('select public.invite_send_admit(%L, %L, 5, 20)', ws_req, 'invited-x@example.test'),
      'keep_version_as_reads_now', format('select public.keep_version_as_reads_now(%L, 1, 0, null, %L, %L, %L, %L, %L)', p_req, '{}', '{}', '{}', '{}', '{}'),
      'list_people', format('select public.list_people(%L)', ws_req),
      'model_save_patch', format('select public.model_save_patch(%L, 0, %L, %L, %L)', rev, '[{"op":"test","path":"/schemaVersion","value":2}]', 'user', 'Made-up edit'),
      'model_start_draft', format('select public.model_start_draft(%L)', p_req),
      'move_to_company_sign_in', format('select public.move_to_company_sign_in(%L, %L)', ws_req, other_u),
      'record_two_step_removed', format('select public.record_two_step_removed(%L, %L, 1)', ws_req, other_u),
      'remove_member', format('select public.remove_member(%L, %L)', ws_req, other_u),
      'set_organization_modules', format('select public.set_organization_modules(%L, array[%L])', org_req, 'assess'),
      'set_two_step_required', format('select public.set_two_step_required(%L, false)', org_req),
      'set_workspace_ai', format('select public.set_workspace_ai(%L, %L, %L, null, null)', ws_req, 'openai', 'made-up-model'),
      'two_step_removal_allowed', format('select public.two_step_removal_allowed(%L, %L)', ws_req, other_u),
      'workspace_audit_log', format('select public.workspace_audit_log(%L, 10)', ws_req));
    for fn in select p.proname from pg_proc p
               where p.pronamespace = 'public'::regnamespace and p.prosecdef
                 and has_function_privilege('authenticated', p.oid, 'execute') order by 1 loop
      if safe ? fn then continue; end if;
      if not refused ? fn then
        raise exception 'FAILED 10a: %() can be called by a signed-in person with the owner''s rights and is on neither list: refuse it without the code, or add it to the safe list with its reason', fn;
      end if;
      call := refused ->> fn;
      perform pg_temp.as_user(owner_u, 'aal1');
      without_code := pg_temp.outcome(call);
      perform pg_temp.as_user(owner_u, 'aal2');
      with_code := pg_temp.outcome(call);
      execute 'reset role';
      if without_code = 'ok' then raise exception 'FAILED 10b: %() goes on without the code', fn; end if;
      if with_code = without_code then
        raise exception 'FAILED 10c: %() fails the same way with the code (%), so the test does not show the code stopped it', fn, with_code;
      end if;
    end loop;
    -- Every name on the two lists is still a function, so neither list goes stale.
    for fn in select jsonb_object_keys(safe) union all select jsonb_object_keys(refused) loop
      if not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = fn and p.prosecdef) then
        raise exception 'FAILED 10d: % is listed but is no longer such a function', fn;
      end if;
    end loop;
  end;
  passed := passed + 1;

  -- 11. How the two walls meet (the plan's 5(a)). An organization that requires both company sign-in and two-step
  --     sign-in, whose owner confirmed their company asks for a second factor: a session through its provider counts
  --     as having given the code, at aal1; a password session does not reach it even with the code; without the
  --     confirmation the provider's session needs the code too; and the provider of one organization never counts as
  --     the code for another.
  declare
    acme uuid := gen_random_uuid();
    org_both uuid; ws_both uuid; p_both uuid;
  begin
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
    insert into public.organizations (name, created_by) values ('Made-up both', owner_u) returning id into org_both;
    insert into public.workspaces (organization_id, name, created_by) values (org_both, 'B1', owner_u) returning id into ws_both;
    insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws_both, owner_u, 'admin', true), (ws_both, member_u, 'editor', false);
    insert into public.processes (workspace_id, name) values (ws_both, 'Made-up both') returning id into p_both;
    update public.organizations set two_step_required = true where id = org_both;
    perform app_private.record_domain_check(org_both, 'both-made-up.test', 'avala-os-verification=eeeeeeeeeeeeeeee', 'Made-up builder');
    perform app_private.add_company_sign_in(org_both, acme, 'Made-up builder');
    perform app_private.set_company_sign_in_required(org_both, true);
    perform app_private.confirm_company_second_step(org_both, 'Made-up owner');

    perform pg_temp.as_company(member_u, acme, 'aal1');
    select count(*) into n from public.processes where workspace_id = ws_both;
    if n <> 1 or not app_private.can_edit_workspace(ws_both) then raise exception 'FAILED 11a: the provider''s session at aal1 does not reach it once the second factor is confirmed'; end if;
    -- The same provider is not the code for an organization that has no company sign-in.
    select count(*) into n from public.processes where workspace_id = ws_req;
    if n <> 0 then raise exception 'FAILED 11b: one organization''s provider counted as the code for another'; end if;
    perform pg_temp.as_user(member_u, 'aal2');
    select count(*) into n from public.processes where workspace_id = ws_both;
    if n <> 0 or app_private.can_edit_workspace(ws_both) then raise exception 'FAILED 11c: a password session with the code reaches an organization that requires company sign-in'; end if;
    perform pg_temp.as_company(member_u, acme, 'aal1');
    j := public.two_step_status();
    if not exists (select 1 from jsonb_array_elements(j -> 'organizations') o where o ->> 'id' = org_both::text and (o ->> 'codeCounted')::boolean) then
      raise exception 'FAILED 11d: two_step_status does not say the company sign-in counts as the code'; end if;
    -- The owner switches it from the provider's session at aal1, not from a password with the code.
    perform pg_temp.as_user(owner_u, 'aal2');
    begin perform public.set_two_step_required(org_both, false);
      raise exception 'FAILED 11e: the owner switched it from a password session'; exception when insufficient_privilege then null; end;
    perform pg_temp.as_company(owner_u, acme, 'aal1');
    j := public.set_two_step_required(org_both, true);
    if (j ->> 'changed')::boolean then raise exception 'FAILED 11f: %', j; end if;
    -- Without the owner's confirmation, the provider's session needs the code too.
    execute 'reset role';
    perform app_private.confirm_company_second_step(org_both, null);
    perform pg_temp.as_company(member_u, acme, 'aal1');
    select count(*) into n from public.processes where workspace_id = ws_both;
    if n <> 0 then raise exception 'FAILED 11g: the provider''s session at aal1 reaches it without the confirmation'; end if;
    perform pg_temp.as_company(member_u, acme, 'aal2');
    select count(*) into n from public.processes where workspace_id = ws_both;
    if n <> 1 then raise exception 'FAILED 11h: the provider''s session with the code does not reach it'; end if;
    execute 'reset role';
  end;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
