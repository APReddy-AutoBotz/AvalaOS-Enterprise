-- Behaviour checks for the row rules that read the person's workspaces once per statement (migration
-- rules_once_per_statement). Rolls back: success ends with the error "ALL_TESTS_PASSED (5 groups)"; any other error
-- names the failed check. All names are made up. Every other database test runs through the same rules too.

do $test$
declare
  p uuid := gen_random_uuid(); owner uuid := gen_random_uuid();
  org uuid; w1 uuid; w2 uuid; w3 uuid; w4 uuid; w uuid;
  n int; plan text; passed int := 0;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (p, 'p-' || p || '@example.test', now(), now()), (owner, 'o-' || owner || '@example.test', now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  insert into public.organizations (name, created_by) values ('Made-up rules', owner) returning id into org;
  insert into public.workspaces (organization_id, name, created_by) values (org, 'Admin here', owner) returning id into w1;
  insert into public.workspaces (organization_id, name, created_by) values (org, 'Editor here', owner) returning id into w2;
  insert into public.workspaces (organization_id, name, created_by) values (org, 'Viewer here', owner) returning id into w3;
  insert into public.workspaces (organization_id, name, created_by) values (org, 'Not a member', owner) returning id into w4;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values
    (w1, p, 'admin', true), (w2, p, 'editor', false), (w3, p, 'viewer', false),
    (w1, owner, 'admin', true), (w2, owner, 'admin', true), (w3, owner, 'admin', true), (w4, owner, 'admin', true);
  insert into public.processes (workspace_id, name) values (w1, 'Made-up 1'), (w2, 'Made-up 2'), (w3, 'Made-up 3'), (w4, 'Made-up 4');

  -- 1. No rule calls a membership helper once per row; the three lists are as the helpers: stable, the owner's rights,
  --    an empty search path, callable by signed-in people and the service role, not by visitors.
  if exists (select 1 from pg_policies where schemaname = 'public'
             and coalesce(qual, '') || coalesce(with_check, '') ~ 'app_private\.(is_workspace_member|can_edit_workspace|is_workspace_admin)\(') then
    raise exception 'FAILED 1a: a rule still calls a membership helper once per row'; end if;
  select count(*) into n from pg_proc f join pg_namespace s on s.oid = f.pronamespace
   where s.nspname = 'app_private' and f.proname in ('member_workspaces', 'edit_workspaces', 'admin_workspaces')
     and f.provolatile = 's' and f.prosecdef and f.proconfig = array['search_path=""']
     and has_function_privilege('authenticated', f.oid, 'execute') and has_function_privilege('service_role', f.oid, 'execute')
     and not has_function_privilege('anon', f.oid, 'execute');
  if n <> 3 then raise exception 'FAILED 1b: % of the 3 lists are made and granted as the helpers', n; end if;
  passed := passed + 1;

  -- 2. As the person, each list answers as its helper for every workspace: in it, or not.
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  foreach w in array array[w1, w2, w3, w4] loop
    if (w = any (app_private.member_workspaces())) is distinct from app_private.is_workspace_member(w)
       or (w = any (app_private.edit_workspaces())) is distinct from app_private.can_edit_workspace(w)
       or (w = any (app_private.admin_workspaces())) is distinct from app_private.is_workspace_admin(w) then
      raise exception 'FAILED 2: a list and its helper differ for workspace %', w; end if;
  end loop;
  passed := passed + 1;

  -- 3. Through the rules, signed in as the person: reads, writes for editors, writes for admins.
  execute 'set local role authenticated';
  select count(*) into n from public.processes where name like 'Made-up _';
  if n <> 3 then raise exception 'FAILED 3a: % processes seen, not the 3 of the person''s workspaces', n; end if;
  if exists (select 1 from public.processes where workspace_id = w4) then raise exception 'FAILED 3b: a process of a workspace the person is not in is seen'; end if;
  insert into public.processes (workspace_id, name) values (w2, 'Made-up by an editor');
  begin
    insert into public.processes (workspace_id, name) values (w3, 'Made-up by a viewer');
    raise exception 'FAILED 3c: a viewer added a process';
  exception when insufficient_privilege then null;
  end;
  insert into public.workspace_settings (workspace_id) values (w1);
  begin
    insert into public.workspace_settings (workspace_id) values (w2);
    raise exception 'FAILED 3d: an editor wrote an admin''s setting';
  exception when insufficient_privilege then null;
  end;
  passed := passed + 1;

  -- 4. Once per statement: the plan reads the person's workspaces in an InitPlan, not in each row's filter.
  execute 'explain (format json) select * from public.processes' into plan;
  if plan not like '%InitPlan%' then raise exception 'FAILED 4: the plan reads the workspaces per row: %', plan; end if;
  passed := passed + 1;

  -- 5. Someone in no workspace sees nothing, and the lists are empty, not missing.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  if app_private.member_workspaces() <> '{}' then raise exception 'FAILED 5a: a stranger''s list is not empty'; end if;
  execute 'set local role authenticated';
  select count(*) into n from public.processes;
  if n <> 0 then raise exception 'FAILED 5b: a stranger sees % processes', n; end if;
  execute 'reset role';
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
