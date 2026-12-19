-- Sending board items to Jira (migration tracker_links; NOT TRIALLED, NOT APPLIED: it awaits the owner's decision).
-- Rolls back; success ends with the error "ALL_TESTS_PASSED (5 groups)"; any other error names the failed check.
do $test$
declare
  a_u uuid := gen_random_uuid();
  v_u uuid := gen_random_uuid();
  ws uuid; ws2 uuid; proj uuid; proj2 uuid; it uuid; it2 uuid; passed int := 0; failed boolean;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (a_u, 'a-' || a_u || '@example.test', now(), now()), (v_u, 'v-' || v_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Tracker test', 'Board') ->> 'workspaceId')::uuid;
  ws2 := (public.create_organization('Tracker test 2', 'Board 2') ->> 'workspaceId')::uuid;
  insert into public.delivery_projects (workspace_id, name) values (ws, 'Website') returning id into proj;
  insert into public.delivery_projects (workspace_id, name) values (ws2, 'Other') returning id into proj2;
  insert into public.delivery_work_items (workspace_id, project_id, title) values (ws, proj, 'Pay by card') returning id into it;
  insert into public.delivery_work_items (workspace_id, project_id, title) values (ws2, proj2, 'Elsewhere') returning id into it2;

  -- 1. An editor (here the admin) records a link for an item of the workspace.
  insert into public.tracker_links (workspace_id, work_item_id, external_id, external_key, url, sent_by)
    values (ws, it, '10001', 'PROC-1', 'https://acme.atlassian.net/browse/PROC-1', a_u);
  passed := passed + 1;

  -- 2. The same item cannot be sent twice.
  failed := false;
  begin
    insert into public.tracker_links (workspace_id, work_item_id, external_id, external_key, url, sent_by)
      values (ws, it, '10002', 'PROC-2', 'https://acme.atlassian.net/browse/PROC-2', a_u);
  exception when unique_violation then failed := true; end;
  if not failed then raise exception 'FAIL 2: an item was linked twice'; end if;
  passed := passed + 1;

  -- 3. A link cannot point across workspaces.
  failed := false;
  begin
    insert into public.tracker_links (workspace_id, work_item_id, external_id, external_key, url, sent_by)
      values (ws, it2, '10003', 'PROC-3', 'https://acme.atlassian.net/browse/PROC-3', a_u);
  exception when foreign_key_violation then failed := true; end;
  if not failed then raise exception 'FAIL 3: a link crossed workspaces'; end if;
  passed := passed + 1;

  -- 4. Nobody signed in writes a connection directly, an admin included.
  failed := false;
  begin
    insert into public.tracker_connections (workspace_id, site, project_key) values (ws, 'https://acme.atlassian.net', 'PROC');
  exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 4: a connection was written directly'; end if;
  passed := passed + 1;

  -- 5. Someone who is not a member sees no link and may write none.
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.tracker_links) then raise exception 'FAIL 5: a non-member read a link'; end if;
  failed := false;
  begin
    insert into public.tracker_links (workspace_id, work_item_id, external_id, external_key, url, sent_by)
      values (ws, it, '10004', 'PROC-4', 'https://acme.atlassian.net/browse/PROC-4', v_u);
  exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 5: a non-member wrote a link'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
