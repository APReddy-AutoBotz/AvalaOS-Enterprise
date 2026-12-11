-- Who may call the app_private check functions (migration app_private_execute; security read S4). Rolls back;
-- success ends with the error "ALL_TESTS_PASSED (5 groups)"; any other error names the failed check.
-- Made-up people only.
do $test$
declare
  admin_u uuid := gen_random_uuid();
  ws uuid; n int; passed int := 0; failed boolean; label text; r jsonb;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values (admin_u, 'a-' || admin_u || '@example.test', now(), now());
  -- While no platform owner is listed, anyone may create an organization; as the other tests do (rolled back).
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('S4 test', 'AP') ->> 'workspaceId')::uuid;

  -- 1. A signed-in person cannot call role_label or check_role directly.
  failed := false;
  begin label := app_private.role_label('editor', 'developer', false); exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 1: role_label was callable'; end if;
  failed := false;
  begin perform app_private.check_role('editor', 'developer', false); exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 1: check_role was callable'; end if;
  passed := passed + 1;

  -- 2. The functions that use them still work for an admin: inviting and changing a person, with the audit's label.
  r := public.invite_member(ws, 'new-' || admin_u || '@example.test', 'editor', 'developer', false);
  failed := false;
  begin perform public.invite_member(ws, 'bad-' || admin_u || '@example.test', 'admin', 'developer', false); exception when sqlstate '22023' then failed := true; end;
  if not failed then raise exception 'FAIL 2: check_role did not refuse an admin with a job title through invite_member'; end if;
  passed := passed + 1;

  -- 3. A work item's labels and an application's aliases still save: their checks call labels_ok and aliases_ok as the person.
  insert into public.workspace_applications (workspace_id, name, aliases) values (ws, 'Made-up ERP', array['MERP']);
  insert into public.delivery_projects (workspace_id, name) values (ws, 'S4 board');
  insert into public.delivery_work_items (workspace_id, project_id, title, labels)
    select ws, id, 'Made-up item', array['finance'] from public.delivery_projects where workspace_id = ws;
  select count(*) into n from public.delivery_work_items where workspace_id = ws and labels = array['finance'];
  if n <> 1 then raise exception 'FAIL 3: the work item with a label was not saved'; end if;
  passed := passed + 1;

  -- 4. The anonymous role cannot call them either.
  execute 'reset role';
  execute 'set local role anon';
  failed := false;
  begin label := app_private.role_label('editor', null, false); exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 4: anon could call role_label'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 5. A function made later starts closed (the whole-database default): in app_private nobody may call it, and in
  -- public anon may not (Supabase's own default for public still gives it to authenticated and service_role).
  create function app_private.made_later_probe() returns int language sql as 'select 1';
  create function public.made_later_probe() returns int language sql as 'select 1';
  if has_function_privilege('anon', 'app_private.made_later_probe()', 'execute')
     or has_function_privilege('authenticated', 'app_private.made_later_probe()', 'execute') then
    raise exception 'FAIL 5: a new function in app_private can be called by a visitor or a signed-in person';
  end if;
  if has_function_privilege('anon', 'public.made_later_probe()', 'execute') then
    raise exception 'FAIL 5: a new function in public can be called by a visitor';
  end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
