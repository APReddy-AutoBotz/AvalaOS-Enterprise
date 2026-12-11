-- A workspace's AI key leaves Vault when its row goes (migration workspace_key_leaves_vault). Rolls back; success
-- ends with the error "ALL_TESTS_PASSED (4 groups)"; any other error names the failed check.
do $test$
declare
  admin_u uuid := gen_random_uuid();
  org uuid; ws1 uuid; ws2 uuid; ws3 uuid; n int; passed int := 0;
  key1 text := 'made-up-key-one-' || replace(gen_random_uuid()::text, '-', '');
  key2 text := 'made-up-key-two-' || replace(gen_random_uuid()::text, '-', '');
  key3 text := 'made-up-key-three-' || replace(gen_random_uuid()::text, '-', '');
  other_secret uuid;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (admin_u, 'a-' || admin_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws1 := (public.create_organization('Key test', 'KT') ->> 'workspaceId')::uuid;
  execute 'reset role';
  select organization_id into org from public.workspaces where id = ws1;
  insert into public.workspaces (id, organization_id, name) values (gen_random_uuid(), org, 'Second') returning id into ws2;
  insert into public.workspaces (id, organization_id, name) values (gen_random_uuid(), org, 'Third') returning id into ws3;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws2, admin_u, 'admin', false), (ws3, admin_u, 'admin', false);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_workspace_ai(ws1, 'openai', 'gpt-5.5', null, key1);
  perform public.set_workspace_ai(ws2, 'openai', 'gpt-5.5', null, key2);
  perform public.set_workspace_ai(ws3, 'openai', 'gpt-5.5', null, key3);
  execute 'reset role';
  -- A secret that is not a workspace's key, which must stay.
  other_secret := vault.create_secret('made-up-other-secret', 'not-a-workspace-key', 'kept', null);
  select count(*) into n from vault.decrypted_secrets where decrypted_secret in (key1, key2, key3);
  if n <> 3 then raise exception 'FAILED 0: the three keys are not in the vault (%)', n; end if;

  -- 1. Deleting a workspace takes its key out of Vault, and nothing else.
  delete from public.workspaces where id = ws2;
  select count(*) into n from vault.decrypted_secrets where decrypted_secret = key2;
  if n <> 0 then raise exception 'FAILED 1a: the deleted workspace''s key is still in the vault'; end if;
  select count(*) into n from vault.decrypted_secrets where decrypted_secret in (key1, key3);
  if n <> 2 then raise exception 'FAILED 1b: another workspace''s key went too'; end if;
  passed := passed + 1;

  -- 2. clear_workspace_ai still removes the key, as before.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.clear_workspace_ai(ws3);
  execute 'reset role';
  select count(*) into n from vault.decrypted_secrets where decrypted_secret = key3;
  if n <> 0 then raise exception 'FAILED 2: a cleared key is still in the vault'; end if;
  passed := passed + 1;

  -- 3. Deleting the organization takes the last workspace's key with it; a secret that is not a key stays.
  delete from public.organizations where id = org;
  select count(*) into n from vault.decrypted_secrets where decrypted_secret in (key1, key2, key3);
  if n <> 0 then raise exception 'FAILED 3a: a key outlived its organization'; end if;
  select count(*) into n from vault.secrets where id = other_secret;
  if n <> 1 then raise exception 'FAILED 3b: a secret that is not a workspace key went'; end if;
  passed := passed + 1;

  -- 4. No signed-in person or visitor may call the trigger's function.
  if has_function_privilege('authenticated', 'app_private.forget_workspace_key()', 'execute')
     or has_function_privilege('anon', 'app_private.forget_workspace_key()', 'execute') then
    raise exception 'FAILED 4: the trigger function can be called';
  end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
