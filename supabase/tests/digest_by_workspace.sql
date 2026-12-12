-- Behaviour checks for the weekday email read one workspace at a time (migration digest_by_workspace). Rolls back:
-- success ends with the error "ALL_TESTS_PASSED (3 groups)"; any other error names the failed check. All names
-- are made up.

do $test$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  org1 uuid; org2 uuid; ws1 uuid; ws2 uuid; ws_empty uuid;
  p1 uuid; p2 uuid; p_old uuid; p3 uuid; proj uuid;
  k text; whole jsonb; parts jsonb; n int; passed int := 0;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (a, 'a-' || a || '@example.test', now(), now()), (b, 'b-' || b || '@example.test', now(), now()), (c, 'c-' || c || '@example.test', now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  update public.profiles set display_name = 'Made-up A' where id = a;
  update public.profiles set display_name = 'Made-up B' where id = b;
  insert into public.organizations (name, created_by) values ('Made-up one', a) returning id into org1;
  insert into public.organizations (name, created_by) values ('Made-up two', a) returning id into org2;
  insert into public.workspaces (organization_id, name, created_by) values (org1, 'W1', a) returning id into ws1;
  insert into public.workspaces (organization_id, name, created_by) values (org2, 'W2', a) returning id into ws2;
  insert into public.workspaces (organization_id, name, created_by) values (org2, 'No members', a) returning id into ws_empty;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values
    (ws1, a, 'admin', true), (ws1, b, 'editor', false), (ws2, a, 'admin', true), (ws2, c, 'viewer', false);
  insert into public.processes (workspace_id, name, analyst_id) values (ws1, 'Made-up invoices', b) returning id into p1;
  insert into public.processes (workspace_id, name) values (ws2, 'Made-up orders') returning id into p2;
  insert into public.processes (workspace_id, name, archived_at) values (ws1, 'Made-up old', now()) returning id into p_old;
  insert into public.processes (workspace_id, name) values (ws_empty, 'Made-up unattended') returning id into p3;
  perform public.model_start_draft(p1);
  perform public.model_start_draft(p2);
  insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, author_id, body) values
    (ws1, p1, 'pdd', 's1', 'Made-up section', a, 'Made-up comment'),
    (ws2, p2, 'brd', 's2', 'Made-up section', a, 'Made-up comment'),
    (ws1, p_old, 'pdd', 's3', 'Made-up section', a, 'On an archived process');
  insert into public.delivery_projects (workspace_id, name) values (ws1, 'Made-up board') returning id into proj;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, owner_id) values (ws1, proj, 'story', 'Made-up item for B', b);
  insert into app_private.needs_digest_state (user_id, workspace_id, seen_keys) values (b, ws1, array['q:made-up']), (c, ws2, array['c:made-up']);
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

  -- 1. Only the service role may call the two new functions, as for needs_digest_input().
  if has_function_privilege('authenticated', 'public.needs_digest_workspaces()', 'execute')
     or has_function_privilege('anon', 'public.needs_digest_workspaces()', 'execute')
     or has_function_privilege('authenticated', 'public.needs_digest_input_for(uuid)', 'execute')
     or has_function_privilege('anon', 'public.needs_digest_input_for(uuid)', 'execute') then
    raise exception 'FAILED 1a: a signed-in person or a visitor can call them'; end if;
  if not has_function_privilege('service_role', 'public.needs_digest_workspaces()', 'execute')
     or not has_function_privilege('service_role', 'public.needs_digest_input_for(uuid)', 'execute') then
    raise exception 'FAILED 1b: the service role cannot call them'; end if;
  passed := passed + 1;

  -- 2. The list makes everyone's email settings, as the whole read does, and names every workspace.
  delete from public.notification_settings where user_id in (a, b, c);
  parts := public.needs_digest_workspaces();
  select count(*) into n from public.notification_settings where user_id in (a, b, c);
  if n <> 3 then raise exception 'FAILED 2a: % email settings made, not 3', n; end if;
  if not (parts @> to_jsonb(array[ws1, ws2, ws_empty]::text[])) then raise exception 'FAILED 2b: a workspace is missing from %', parts; end if;
  passed := passed + 1;

  -- 3. The workspaces' reads together hold exactly the whole read's rows, key by key (as sets: the whole read's
  --    order across workspaces is not one journey-notify relies on).
  whole := public.needs_digest_input();
  select jsonb_object_agg(key, rows) into parts from (
    select x.key, jsonb_agg(x.row order by x.row::text) as rows
      from jsonb_array_elements_text(public.needs_digest_workspaces()) w,
           lateral jsonb_each(public.needs_digest_input_for(w::uuid)) e,
           lateral (select e.key, r as row from jsonb_array_elements(e.value) r) x
     group by x.key) y;
  foreach k in array array['people', 'processes', 'seen', 'assigned', 'comments'] loop
    if coalesce((select jsonb_agg(r order by r::text) from jsonb_array_elements(whole -> k) r), '[]'::jsonb)
       is distinct from coalesce(parts -> k, '[]'::jsonb) then
      raise exception 'FAILED 3: "%" differs: whole % rows, by workspace % rows', k, jsonb_array_length(whole -> k), jsonb_array_length(coalesce(parts -> k, '[]'::jsonb));
    end if;
  end loop;
  -- The made-up rows are there to be compared: 4 people, 3 processes in use, 2 seen, 1 assigned, 2 open comments.
  if jsonb_array_length(whole -> 'people') < 4 or jsonb_array_length(whole -> 'processes') < 3 or jsonb_array_length(whole -> 'seen') < 2
     or jsonb_array_length(whole -> 'assigned') < 1 or jsonb_array_length(whole -> 'comments') < 2 then
    raise exception 'FAILED 3b: the made-up rows are not all there: %', (select jsonb_object_agg(key, jsonb_array_length(value)) from jsonb_each(whole));
  end if;
  -- And one workspace's read holds nothing of another's.
  parts := public.needs_digest_input_for(ws1);
  if exists (select 1 from jsonb_each(parts) e, jsonb_array_elements(e.value) r where r ->> 'workspaceId' <> ws1::text) then
    raise exception 'FAILED 3c: workspace 1''s read holds another workspace''s row'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
