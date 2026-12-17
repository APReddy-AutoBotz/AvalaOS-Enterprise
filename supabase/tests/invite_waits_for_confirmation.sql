-- Inviting an address whose account is not yet confirmed waits for the confirmation (migration
-- invite_waits_for_confirmation). Run inside one transaction; ends by raising ALL_TESTS_PASSED.
do $test$
declare
  ana uuid := gen_random_uuid();   -- admin
  una uuid := gen_random_uuid();   -- has an account, her address not confirmed
  cal uuid := gen_random_uuid();   -- has an account, his address confirmed
  ws uuid; r jsonb; n int; passed int := 0; msg text;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (ana, 'ana-' || ana || '@example.test', now(), now()), (cal, 'cal-' || cal || '@example.test', now(), now());
  insert into auth.users (id, email, invited_at) values (una, 'Una-' || una || '@Example.test', now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Made-up Confirm Co', 'Made-up finance') ->> 'workspaceId')::uuid;

  -- 1. Not confirmed: an open invitation, no membership, and the trail says invited.
  r := public.invite_member(ws, 'una-' || una || '@example.test', 'editor', 'developer', true);
  execute 'reset role';
  if r ->> 'state' <> 'invited' then raise exception 'FAILED 1a: an account not confirmed was answered %', r; end if;
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = una;
  if n <> 0 then raise exception 'FAILED 1b: an account not confirmed is in the workspace'; end if;
  select count(*) into n from public.workspace_invites where workspace_id = ws and email = 'una-' || una || '@example.test' and role = 'editor' and job = 'developer' and can_approve;
  if n <> 1 then raise exception 'FAILED 1c: no open invitation with the role asked for'; end if;
  select count(*) into n from public.workspace_audit where workspace_id = ws and subject_label like 'una-%' and kind = 'invited';
  if n <> 1 then raise exception 'FAILED 1d: the trail does not say invited'; end if;
  passed := passed + 1;

  -- 2. Nothing of the workspace is readable until then.
  perform set_config('request.jwt.claims', json_build_object('sub', una, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.workspaces where id = ws;
  execute 'reset role';
  if n <> 0 then raise exception 'FAILED 2: an account not confirmed reads the workspace'; end if;
  passed := passed + 1;

  -- 3. Confirmed: she joins as invited, once, and the invitation goes.
  update auth.users set email_confirmed_at = now() where id = una;
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = una and role = 'editor' and job = 'developer' and can_approve;
  if n <> 1 then raise exception 'FAILED 3a: not joined, or not as invited, once confirmed'; end if;
  select count(*) into n from public.workspace_invites where workspace_id = ws;
  if n <> 0 then raise exception 'FAILED 3b: the invitation stayed'; end if;
  select count(*) into n from public.workspace_audit where workspace_id = ws and subject_user = una and kind = 'joined';
  if n <> 1 then raise exception 'FAILED 3c: joined recorded % times', n; end if;
  passed := passed + 1;

  -- 4. A confirmed account still joins at once.
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.invite_member(ws, 'cal-' || cal || '@example.test', 'viewer');
  execute 'reset role';
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = cal and role = 'viewer';
  if r ->> 'state' <> 'member' or n <> 1 then raise exception 'FAILED 4: a confirmed account did not join at once: %', r; end if;
  passed := passed + 1;

  -- 5. Someone already in is refused, confirmed or not: a member from before this rule is not invited a second time.
  update auth.users set email_confirmed_at = null where id = una;
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.invite_member(ws, 'una-' || una || '@example.test', 'viewer');
    raise exception 'FAILED 5a: invited someone already in the workspace';
  exception when unique_violation then get stacked diagnostics msg = message_text; end;
  execute 'reset role';
  if msg not like 'CONFLICT:%already in this workspace' then raise exception 'FAILED 5b: %', msg; end if;
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = una;
  if n <> 1 then raise exception 'FAILED 5c: a member was moved out'; end if;
  passed := passed + 1;

  -- 6. Only an admin invites, as before.
  perform set_config('request.jwt.claims', json_build_object('sub', cal, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.invite_member(ws, 'someone@example.test', 'viewer');
    raise exception 'FAILED 6a: a viewer invited someone';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
  if has_function_privilege('anon', 'public.invite_member(uuid, text, text, text, boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.invite_member(uuid, text, text, text, boolean)', 'execute') then
    raise exception 'FAILED 6b: who may call invite_member changed';
  end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
