-- The weekday email reads a board's own columns (migration digest_reads_column_kinds, 19 December 2026): an item in a
-- team's done column ("Accepted by the business") is not listed as assigned work, one in its started column is, and a
-- board with the eight lists as before. Made-up names. Rolls back; success ends with the error
-- "ALL_TESTS_PASSED (3 groups)"; any other error names the failed check.
do $test$
declare
  ana uuid := gen_random_uuid();   -- admin, who assigns
  ben uuid := gen_random_uuid();   -- editor, who is assigned
  ws uuid; team_board uuid; plain uuid; accepted uuid; building uuid; plain_done uuid; plain_open uuid;
  team jsonb; listed jsonb; titles text[]; passed int := 0;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (ana, 'ana-' || ana || '@example.test', now(), now()), (ben, 'ben-' || ben || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Digest columns test', 'Made up') ->> 'workspaceId')::uuid;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, ben, 'editor', false);
  insert into public.delivery_projects (workspace_id, name, created_by) values (ws, 'Made-up invoices', ana) returning id into team_board;
  insert into public.delivery_projects (workspace_id, name, created_by) values (ws, 'Made-up payroll', ana) returning id into plain;
  team := '[{"key":"todo","label":"Ready to build","kind":"todo"},{"key":"in_progress","label":"Building","kind":"working"},{"key":"accepted","label":"Accepted by the business","kind":"done"},{"key":"in_review","label":"In review","kind":"working","retired":true},{"key":"testing","label":"Testing","kind":"working","retired":true},{"key":"ready_for_release","label":"Ready for release","kind":"working","retired":true},{"key":"done","label":"Done","kind":"done","retired":true},{"key":"blocked","label":"Blocked","kind":"held","retired":true},{"key":"on_hold","label":"On hold","kind":"held","retired":true}]'::jsonb;

  -- Ana sets the team's columns and assigns four items to Ben: two on each board.
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.delivery_projects set board_columns = team where id = team_board;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, owner_id) values (ws, team_board, 'story', 'Made-up accepted', ben) returning id into accepted;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, owner_id) values (ws, team_board, 'story', 'Made-up building', ben) returning id into building;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, owner_id) values (ws, plain, 'story', 'Made-up done', ben) returning id into plain_done;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, owner_id) values (ws, plain, 'story', 'Made-up open', ben) returning id into plain_open;
  update public.delivery_work_items set status = 'accepted' where id = accepted;
  update public.delivery_work_items set status = 'in_progress' where id = building;
  update public.delivery_work_items set status = 'done' where id = plain_done;
  update public.delivery_work_items set status = 'testing' where id = plain_open;
  execute 'reset role';

  -- 1. The workspace's email input: the team's done column is finished; its started column, and the eight's open work, are listed.
  listed := public.needs_digest_input_for(ws) -> 'assigned';
  select array_agg(x ->> 'title' order by x ->> 'title') into titles from jsonb_array_elements(listed) x where (x ->> 'ownerId')::uuid = ben;
  if titles is distinct from array['Made-up building', 'Made-up open'] then raise exception 'TEST FAIL 1: assigned work listed as %', titles; end if;
  passed := passed + 1;

  -- 2. The input read all at once says the same.
  listed := public.needs_digest_input() -> 'assigned';
  select array_agg(x ->> 'title' order by x ->> 'title') into titles from jsonb_array_elements(listed) x where (x ->> 'ownerId')::uuid = ben;
  if titles is distinct from array['Made-up building', 'Made-up open'] then raise exception 'TEST FAIL 2: assigned work listed as %', titles; end if;
  passed := passed + 1;

  -- 3. Signed-in people still cannot call them.
  if has_function_privilege('authenticated', 'public.needs_digest_input_for(uuid)', 'execute') or has_function_privilege('anon', 'public.needs_digest_input()', 'execute') then raise exception 'TEST FAIL 3: callable by people'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
