-- The team's own status columns (migration board_columns; third chat, block 3 of the review of 12 December 2026).
-- Made-up boards of one workspace, set by its editor, tried by its viewer. Rolls back; success ends with the error
-- "ALL_TESTS_PASSED (7 groups)"; any other error names the failed check.
do $test$
declare
  ana uuid := gen_random_uuid();   -- admin
  ben uuid := gen_random_uuid();   -- editor
  cara uuid := gen_random_uuid();  -- viewer
  ws uuid; proj uuid; plain uuid; a uuid; b uuid; c uuid; d uuid; s1 uuid; s2 uuid;
  team jsonb; n int; ok boolean; v text; passed int := 0;
  as_ana text; as_ben text; as_cara text;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (ana, 'ana-' || ana || '@example.test', now(), now()), (ben, 'ben-' || ben || '@example.test', now(), now()),
    (cara, 'cara-' || cara || '@example.test', now(), now());
  delete from app_private.platform_owners;
  as_ana := json_build_object('sub', ana, 'role', 'authenticated')::text;
  as_ben := json_build_object('sub', ben, 'role', 'authenticated')::text;
  as_cara := json_build_object('sub', cara, 'role', 'authenticated')::text;
  perform set_config('request.jwt.claims', as_ana, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Columns test', 'Made up') ->> 'workspaceId')::uuid;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, ben, 'editor', false), (ws, cara, 'viewer', false);
  insert into public.delivery_projects (workspace_id, name, created_by) values (ws, 'Made-up invoices', ana) returning id into proj;
  insert into public.delivery_projects (workspace_id, name, created_by) values (ws, 'Made-up payroll', ana) returning id into plain;
  -- The made-up team's columns, set from the eight: their own names, the business's acceptance as done, a vendor wait
  -- held apart; "To do" not shown, the rest of the eight kept, retired.
  team := '[{"key":"ready","label":"Ready to build","kind":"todo"},{"key":"in_progress","label":"Building","kind":"working"},{"key":"testing","label":"UAT","kind":"working"},{"key":"accepted","label":"Accepted by the business","kind":"done"},{"key":"vendor","label":"Waiting for the vendor","kind":"held"},{"key":"todo","label":"To do","kind":"todo","retired":true},{"key":"in_review","label":"In review","kind":"working","retired":true},{"key":"ready_for_release","label":"Ready for release","kind":"working","retired":true},{"key":"done","label":"Done","kind":"done","retired":true},{"key":"blocked","label":"Blocked","kind":"held","retired":true},{"key":"on_hold","label":"On hold","kind":"held","retired":true}]'::jsonb;

  -- 1. Who may call the rules: signed-in people (a CHECK constraint and close_sprint call them), never visitors.
  if not has_function_privilege('authenticated', 'app_private.board_columns_ok(jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'app_private.status_kind(uuid, text)', 'execute') then raise exception 'TEST FAIL 1a: signed-in people cannot call the rules'; end if;
  if has_function_privilege('anon', 'app_private.board_columns_ok(jsonb)', 'execute') or has_function_privilege('anon', 'app_private.status_kind(uuid, text)', 'execute') then raise exception 'TEST FAIL 1b: visitors can'; end if;
  passed := passed + 1;

  -- 2. A board with no columns of its own has the eight, as today: each status is taken, anything else is refused.
  perform set_config('request.jwt.claims', as_ben, true);
  execute 'set local role authenticated';
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title) values (ws, plain, 'story', 'Made-up story') returning id into a;
  foreach v in array array['in_progress', 'in_review', 'testing', 'ready_for_release', 'done', 'blocked', 'on_hold', 'todo'] loop
    update public.delivery_work_items set status = v where id = a;
  end loop;
  ok := false;
  begin update public.delivery_work_items set status = 'accepted' where id = a; exception when check_violation then ok := true; end;
  if not ok then raise exception 'TEST FAIL 2a: a status the eight do not hold was taken'; end if;
  if app_private.status_kind(plain, 'done') <> 'done' or app_private.status_kind(plain, 'blocked') <> 'held' or app_private.status_kind(plain, 'nope') is not null then raise exception 'TEST FAIL 2b: the eight''s kinds'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 3. Setting a board's columns: an editor sets the team's; a viewer cannot; every malformed shape is refused.
  perform set_config('request.jwt.claims', as_cara, true);
  execute 'set local role authenticated';
  update public.delivery_projects set board_columns = team where id = proj;
  execute 'reset role';
  if (select board_columns from public.delivery_projects where id = proj) is not null then raise exception 'TEST FAIL 3a: a viewer set the columns'; end if;
  perform set_config('request.jwt.claims', as_ben, true);
  execute 'set local role authenticated';
  update public.delivery_projects set board_columns = team where id = proj;
  if (select board_columns from public.delivery_projects where id = proj) is distinct from team then raise exception 'TEST FAIL 3b: the editor could not set them'; end if;
  foreach v in array array[
    '[{"key":"a","label":"A","kind":"todo"}]',                                                         -- one column
    '[{"key":"a","label":"A","kind":"done"},{"key":"b","label":"B","kind":"todo"}]',                     -- the first is not "not started"
    '[{"key":"a","label":"A","kind":"todo"},{"key":"b","label":"B","kind":"working"}]',                  -- nothing done
    '[{"key":"a","label":"A","kind":"todo"},{"key":"b","label":" a","kind":"done"}]',                     -- a name not tidied
    '[{"key":"a","label":"A","kind":"todo"},{"key":"b","label":"a","kind":"done"}]',                      -- the same name twice
    '[{"key":"a","label":"A","kind":"todo"},{"key":"a","label":"B","kind":"done"}]',                      -- the same key twice
    '[{"key":"A","label":"A","kind":"todo"},{"key":"b","label":"B","kind":"done"}]',                      -- a key not written by Avala OS
    '[{"key":"a","label":"A","kind":"todo"},{"key":"b","label":"B","kind":"finished"}]',                  -- a kind it does not know
    '[{"key":"a","label":"A","kind":"todo"},{"key":"b","label":"","kind":"done"}]',                       -- no name
    '[{"key":"a","label":"A","kind":"todo"},{"key":"b","label":"B","kind":"done","retired":"yes"}]',      -- retired not a yes or no
    '{"key":"a"}'                                                                                         -- not a list
  ] loop
    -- The shape alone is refused (on a board of the eight the trigger would refuse it first, for its missing keys).
    if app_private.board_columns_ok(v::jsonb) then raise exception 'TEST FAIL 3c: the shape is taken: %', v; end if;
    ok := false;
    begin update public.delivery_projects set board_columns = v::jsonb where id = plain; exception when check_violation or sqlstate '22023' then ok := true; end;
    if not ok then raise exception 'TEST FAIL 3c: taken: %', v; end if;
  end loop;
  -- Thirteen shown is too many; twelve shown with retired ones is not.
  if app_private.board_columns_ok((select jsonb_agg(jsonb_build_object('key', 'c' || i, 'label', 'C' || i, 'kind', case when i = 1 then 'todo' else 'done' end)) from generate_series(1, 13) i)) then
    raise exception 'TEST FAIL 3d: thirteen columns shown';
  end if;
  if app_private.board_columns_ok((select jsonb_agg(jsonb_build_object('key', 'c' || i, 'label', 'C' || i, 'kind', case when i = 1 then 'todo' else 'done' end, 'retired', i > 2)) from generate_series(1, 31) i)) then
    raise exception 'TEST FAIL 3f: thirty-one kept';
  end if;
  -- And the team's own, and the eight, pass.
  if not app_private.board_columns_ok(team) or not app_private.board_columns_ok(app_private.default_board_columns()) then raise exception 'TEST FAIL 3g: the team''s or the eight refused'; end if;
  if not app_private.board_columns_ok((select jsonb_agg(jsonb_build_object('key', 'c' || i, 'label', 'C' || i, 'kind', case when i = 1 then 'todo' else 'done' end, 'retired', i > 12)) from generate_series(1, 20) i)) then
    raise exception 'TEST FAIL 3e: twelve shown and eight retired refused';
  end if;
  execute 'reset role';
  passed := passed + 1;

  -- 4. On the team's board: an item takes a column the board shows, never a retired or unknown one; a new item written
  -- with the default goes to the first column.
  perform set_config('request.jwt.claims', as_ben, true);
  execute 'set local role authenticated';
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title) values (ws, proj, 'story', 'Made-up new work') returning id into b;
  if (select status from public.delivery_work_items where id = b) <> 'ready' then raise exception 'TEST FAIL 4a: new work went to %', (select status from public.delivery_work_items where id = b); end if;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, status) values (ws, proj, 'story', 'Made-up accepted', 'accepted') returning id into c;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, status) values (ws, proj, 'story', 'Made-up in UAT', 'testing') returning id into d;
  foreach v in array array['done', 'in_review', 'nope'] loop
    ok := false;
    begin update public.delivery_work_items set status = v where id = b; exception when check_violation then ok := true; end;
    if not ok then raise exception 'TEST FAIL 4b: % taken on the team''s board', v; end if;
    ok := false;
    begin insert into public.delivery_work_items (workspace_id, project_id, item_type, title, status) values (ws, proj, 'task', 'Made-up', v); exception when check_violation then ok := true; end;
    if not ok then raise exception 'TEST FAIL 4c: a new item in %', v; end if;
  end loop;
  -- The history names the status by its key, as before.
  update public.delivery_work_items set status = 'vendor' where id = b;
  if not exists (select 1 from public.delivery_work_item_events where work_item_id = b and field = 'status' and old_value = 'ready' and new_value = 'vendor') then raise exception 'TEST FAIL 4d: the history'; end if;
  -- An item moved to a board that does not show its column is refused.
  ok := false;
  begin update public.delivery_work_items set project_id = plain where id = c; exception when check_violation then ok := true; end;
  if not ok then raise exception 'TEST FAIL 4e: moved to a board without its column'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 5. A column is retired, never removed; one that holds work is not retired until the work moves.
  perform set_config('request.jwt.claims', as_ben, true);
  execute 'set local role authenticated';
  ok := false;
  begin update public.delivery_projects set board_columns = (select jsonb_agg(e) from jsonb_array_elements(team) e where e ->> 'key' <> 'in_review') where id = proj;
  exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'TEST FAIL 5a: a column was removed'; end if;
  ok := false;
  begin update public.delivery_projects set board_columns = (select jsonb_agg(case when e ->> 'key' = 'vendor' then e || '{"retired":true}' else e end) from jsonb_array_elements(team) e) where id = proj;
  exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'TEST FAIL 5b: a column holding work was retired'; end if;
  update public.delivery_work_items set status = 'in_progress' where id = b;
  update public.delivery_projects set board_columns = (select jsonb_agg(case when e ->> 'key' = 'vendor' then e || '{"retired":true}' else e end) from jsonb_array_elements(team) e) where id = proj;
  if app_private.status_kind(proj, 'vendor') <> 'held' then raise exception 'TEST FAIL 5c: a retired column''s kind is kept'; end if;
  -- Back to the eight (null): the team's own keys are not among them, so that is refused while work is in them.
  ok := false;
  begin update public.delivery_projects set board_columns = null where id = proj; exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'TEST FAIL 5d: the team''s columns dropped'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 6. Completing a sprint: what is not done on its board moves; what is of a done kind stays, whatever its name.
  perform set_config('request.jwt.claims', as_ben, true);
  execute 'set local role authenticated';
  insert into public.delivery_sprints (workspace_id, project_id, name, state) values (ws, proj, 'Made-up sprint 1', 'active') returning id into s1;
  insert into public.delivery_sprints (workspace_id, project_id, name, state) values (ws, proj, 'Made-up sprint 2', 'planned') returning id into s2;
  update public.delivery_work_items set sprint_id = s1 where id in (b, c, d);
  n := public.close_sprint(s1, s2);
  if n <> 2 then raise exception 'TEST FAIL 6a: % moved', n; end if;
  if (select sprint_id from public.delivery_work_items where id = c) <> s1 then raise exception 'TEST FAIL 6b: accepted work moved'; end if;
  if (select count(*) from public.delivery_work_items where id in (b, d) and sprint_id = s2) <> 2 then raise exception 'TEST FAIL 6c: open work stayed'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 7. A board with the eight completes a sprint as before.
  perform set_config('request.jwt.claims', as_ben, true);
  execute 'set local role authenticated';
  insert into public.delivery_sprints (workspace_id, project_id, name, state) values (ws, plain, 'Made-up payroll sprint', 'active') returning id into s1;
  update public.delivery_work_items set status = 'done', sprint_id = s1 where id = a;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, status, sprint_id) values (ws, plain, 'task', 'Made-up open', 'testing', s1);
  if public.close_sprint(s1, null) <> 1 then raise exception 'TEST FAIL 7a: the eight''s sprint'; end if;
  if (select sprint_id from public.delivery_work_items where id = a) <> s1 then raise exception 'TEST FAIL 7b: done work moved'; end if;
  execute 'reset role';
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
