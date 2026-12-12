-- Behaviour checks for keeping Discovery answers and notes away from the AI (migration keep_from_ai). Run after the
-- migration, in the same transaction for a trial. Rolls back; success ends with the error
-- "ALL_TESTS_PASSED (3 groups)"; any other error names the failed check. Not run yet: the migration awaits the
-- owner's decision.

do $test$
declare
  admin_u uuid := gen_random_uuid();
  editor_u uuid := gen_random_uuid();
  ws uuid; n int; passed int := 0; v boolean;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (admin_u, 'a-' || admin_u || '@example.test', now(), now()), (editor_u, 'e-' || editor_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Keep from AI test', 'AP') ->> 'workspaceId')::uuid;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, editor_u, 'editor', false);

  -- 1. Off by default: a settings row written without it reads as off.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.workspace_settings (workspace_id, assessment) values (ws, '{}');
  select keep_from_ai into strict v from public.workspace_settings where workspace_id = ws;
  if v then raise exception 'FAILED 1: a new row keeps notes from the AI'; end if;
  passed := passed + 1;

  -- 2. An admin switches it on.
  update public.workspace_settings set keep_from_ai = true, updated_at = now() where workspace_id = ws;
  select count(*) into n from public.workspace_settings where workspace_id = ws and keep_from_ai;
  if n <> 1 then raise exception 'FAILED 2: an admin could not switch it on'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 3. An editor reads it but cannot switch it off.
  perform set_config('request.jwt.claims', json_build_object('sub', editor_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.workspace_settings where workspace_id = ws and keep_from_ai;
  if n <> 1 then raise exception 'FAILED 3a: an editor cannot read it'; end if;
  update public.workspace_settings set keep_from_ai = false, updated_by = editor_u where workspace_id = ws;
  execute 'reset role';
  select count(*) into n from public.workspace_settings where workspace_id = ws and keep_from_ai;
  if n <> 1 then raise exception 'FAILED 3b: an editor switched it off'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
