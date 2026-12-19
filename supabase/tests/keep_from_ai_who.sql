-- Behaviour checks for who switched "keep away from the AI" on or off, and when (migration keep_from_ai_who, after
-- keep_from_ai). Run after both migrations, in the same transaction for a trial. Rolls back; success ends with the
-- error "ALL_TESTS_PASSED (6 groups)"; any other error names the failed check. Made-up people and an organization of
-- its own; nothing real is touched.

do $test$
declare
  admin_u uuid := gen_random_uuid();
  other_admin uuid := gen_random_uuid();
  editor_u uuid := gen_random_uuid();
  ws uuid; n int; passed int := 0; by_u uuid; at_t timestamptz; at_before timestamptz;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (admin_u, 'a-' || admin_u || '@example.test', now(), now()),
    (other_admin, 'o-' || other_admin || '@example.test', now(), now()),
    (editor_u, 'e-' || editor_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Keep from AI who test', 'AP') ->> 'workspaceId')::uuid;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values
    (ws, other_admin, 'admin', false), (ws, editor_u, 'editor', false);

  -- 1. A row written with the setting off names nobody; an admin switching it on is named, with the time.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.workspace_settings (workspace_id, assessment, keep_from_ai_by, keep_from_ai_at) values (ws, '{}', editor_u, '2000-01-01');
  select keep_from_ai_by, keep_from_ai_at into strict by_u, at_t from public.workspace_settings where workspace_id = ws;
  if by_u is not null or at_t is not null then raise exception 'FAILED 1a: a row with the setting off names someone (%, %)', by_u, at_t; end if;
  update public.workspace_settings set keep_from_ai = true, updated_by = admin_u, updated_at = now() where workspace_id = ws;
  select keep_from_ai_by, keep_from_ai_at into strict by_u, at_t from public.workspace_settings where workspace_id = ws;
  if by_u is distinct from admin_u or at_t is null then raise exception 'FAILED 1b: switching on did not name the admin (%, %)', by_u, at_t; end if;
  at_before := at_t;
  passed := passed + 1;

  -- 2. A browser cannot write who or when: an update naming someone else, with the setting unchanged, keeps them.
  update public.workspace_settings set keep_from_ai_by = editor_u, keep_from_ai_at = '2000-01-01', updated_by = admin_u where workspace_id = ws;
  select keep_from_ai_by, keep_from_ai_at into strict by_u, at_t from public.workspace_settings where workspace_id = ws;
  if by_u is distinct from admin_u or at_t is distinct from at_before then raise exception 'FAILED 2: who or when was written by hand (%, %)', by_u, at_t; end if;
  update public.workspace_settings set keep_from_ai_by = null, keep_from_ai_at = null, updated_by = admin_u where workspace_id = ws;
  select keep_from_ai_by, keep_from_ai_at into strict by_u, at_t from public.workspace_settings where workspace_id = ws;
  if by_u is distinct from admin_u or at_t is distinct from at_before then raise exception 'FAILED 2b: who or when was cleared by hand (%, %)', by_u, at_t; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 3. Another admin saving the assessment settings leaves who switched it, and when, as they were.
  perform set_config('request.jwt.claims', json_build_object('sub', other_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.workspace_settings set assessment = '{"fteHours": 1600}', updated_by = other_admin, updated_at = now() where workspace_id = ws;
  select keep_from_ai_by, keep_from_ai_at into strict by_u, at_t from public.workspace_settings where workspace_id = ws;
  if by_u is distinct from admin_u or at_t is distinct from at_before then raise exception 'FAILED 3: saving other settings changed who switched it (%, %)', by_u, at_t; end if;
  passed := passed + 1;

  -- 4. That admin switching it off is named.
  update public.workspace_settings set keep_from_ai = false, updated_by = other_admin, updated_at = now() where workspace_id = ws;
  select keep_from_ai_by into strict by_u from public.workspace_settings where workspace_id = ws;
  if by_u is distinct from other_admin then raise exception 'FAILED 4: switching off did not name the admin (%)', by_u; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 5. An editor cannot switch it, and so is never named; nobody signed in can call the trigger's function.
  perform set_config('request.jwt.claims', json_build_object('sub', editor_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.workspace_settings set keep_from_ai = true, updated_by = editor_u where workspace_id = ws;
  execute 'reset role';
  select count(*) into n from public.workspace_settings where workspace_id = ws and (keep_from_ai or keep_from_ai_by = editor_u);
  if n <> 0 then raise exception 'FAILED 5a: an editor switched it'; end if;
  if has_function_privilege('authenticated', 'app_private.stamp_keep_from_ai()', 'execute')
     or has_function_privilege('anon', 'app_private.stamp_keep_from_ai()', 'execute') then
    raise exception 'FAILED 5b: a signed-in person or a visitor may call the trigger''s function';
  end if;
  passed := passed + 1;

  -- 6. Deleting the account of the person named clears who, and nothing else.
  delete from public.workspace_members where user_id = other_admin;
  delete from auth.users where id = other_admin;
  select count(*) into n from public.workspace_settings where workspace_id = ws and keep_from_ai_by is null and keep_from_ai_at is not null and not keep_from_ai;
  if n <> 1 then raise exception 'FAILED 6: deleting the account did not clear who alone'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
