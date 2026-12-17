-- Signing in and invitations, as whole journeys (first chat, night of 15 to 16 December 2026): an invitation
-- accepted, used twice, opened by another address, cancelled, and old; a first sign-in; a person removed while signed
-- in; a person in two workspaces. Each journey runs as the people in it would: the admin through the functions the
-- screens call, the person through what Supabase's sign-up writes, then as that person (the session's claims).
-- Rolls back; success ends with "ALL_TESTS_PASSED (9 groups)". The browser's side is tests/e2e/sign-in-journeys.spec.ts.
do $test$
declare
  admin_u uuid := gen_random_uuid();
  ws uuid; ws2 uuid; p uuid; n int; r jsonb; passed int := 0;
  sfx text := replace(gen_random_uuid()::text, '-', '');
  joiner_u uuid := gen_random_uuid(); joiner text := 'joiner-' || sfx || '@example.test';
  other_u uuid := gen_random_uuid(); invited text := 'invited-' || sfx || '@example.test'; other text := 'other-' || sfx || '@example.test';
  old_u uuid := gen_random_uuid(); old text := 'old-' || sfx || '@example.test';
  first_u uuid := gen_random_uuid(); firsty text := 'first-' || sfx || '@example.test';
  gone_u uuid := gen_random_uuid(); gone text := 'gone-' || sfx || '@example.test';
  two_u uuid := gen_random_uuid(); two text := 'two-' || sfx || '@example.test';
  cancelled text := 'cancelled-' || sfx || '@example.test';
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values (admin_u, 'admin-' || sfx || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Journeys', 'AP') ->> 'workspaceId')::uuid;
  ws2 := (public.create_organization('Journeys two', 'AP') ->> 'workspaceId')::uuid;

  -- 1. An invitation accepted: the admin invites a new address as an editor who can approve; the person signs up
  --    with it (address confirmed, as from Google or after the email's link); they are in, as invited, once.
  r := public.invite_member(ws, upper(joiner), 'editor', 'business_analyst', true);
  if r ->> 'state' <> 'invited' then raise exception 'FAILED 1a: %', r; end if;
  execute 'reset role';
  insert into auth.users (id, email, aud, role, email_confirmed_at) values (joiner_u, joiner, 'authenticated', 'authenticated', now());
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = joiner_u and role = 'editor' and job = 'business_analyst' and can_approve;
  if n <> 1 then raise exception 'FAILED 1b: not joined as invited'; end if;
  select count(*) into n from public.workspace_invites where workspace_id = ws and email = joiner;
  if n <> 0 then raise exception 'FAILED 1c: the invitation is still open'; end if;
  select count(*) into n from public.workspace_audit where workspace_id = ws and kind in ('invited', 'joined') and subject_label = joiner;
  if n <> 2 then raise exception 'FAILED 1d: the trail has % of "invited" and "joined"', n; end if;
  -- As the person: the workspace is theirs to read, and its people too.
  perform set_config('request.jwt.claims', json_build_object('sub', joiner_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.workspaces where id = ws;
  if n <> 1 then raise exception 'FAILED 1e: the person cannot see the workspace'; end if;
  r := public.list_people(ws);
  if jsonb_array_length(r -> 'members') <> 2 then raise exception 'FAILED 1f: %', r; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 2. Used twice: confirming again adds nothing; inviting the same address again says they are in; nobody else
  --    can use the invitation, since an address nobody invited cannot make an account.
  update auth.users set email_confirmed_at = now() where id = joiner_u;
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = joiner_u;
  if n <> 1 then raise exception 'FAILED 2a: % memberships', n; end if;
  select count(*) into n from public.workspace_audit where workspace_id = ws and kind = 'joined' and subject_user = joiner_u;
  if n <> 1 then raise exception 'FAILED 2b: joined recorded % times', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.invite_member(ws, joiner, 'viewer', null, false);
    raise exception 'FAILED 2c: invited someone already in';
  exception when unique_violation then null; end;
  execute 'reset role';
  begin
    insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), 'second-' || sfx || '@example.test', 'authenticated', 'authenticated', now());
    raise exception 'FAILED 2d: an address nobody invited made an account';
  exception when sqlstate 'P0001' then null; end;
  passed := passed + 1;

  -- 3. Opened by another address: the invitation is for one address; a person who signs up with another is refused,
  --    and one who already has an account under another address gains nothing. The invitation stays open.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.invite_member(ws, invited, 'viewer', null, false);
  execute 'reset role';
  begin
    insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), 'not-' || invited, 'authenticated', 'authenticated', now());
    raise exception 'FAILED 3a: another address made an account';
  exception when sqlstate 'P0001' then null; end;
  insert into auth.users (id, email, invited_at, email_confirmed_at) values (other_u, other, now(), now());
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = other_u;
  if n <> 0 then raise exception 'FAILED 3b: another address joined'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', other_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.workspaces where id = ws;
  if n <> 0 then raise exception 'FAILED 3c: another address sees the workspace'; end if;
  execute 'reset role';
  select count(*) into n from public.workspace_invites where workspace_id = ws and email = invited;
  if n <> 1 then raise exception 'FAILED 3d: the invitation was used up'; end if;
  passed := passed + 1;

  -- 4. Cancelled: once the admin cancels, the address cannot make an account.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.invite_member(ws, cancelled, 'viewer', null, false);
  perform public.cancel_invite(ws, cancelled);
  execute 'reset role';
  begin
    insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), cancelled, 'authenticated', 'authenticated', now());
    raise exception 'FAILED 4: a cancelled invitation still let the address in';
  exception when sqlstate 'P0001' then null; end;
  passed := passed + 1;

  -- 5. An old invitation: nothing ends an invitation but its use or its cancelling. One sent 400 days ago is still
  --    taken up. This states today's rule; whether an invitation should end is the owner's choice (the first chat's
  --    report of 16 December 2026), not a fault.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.invite_member(ws, old, 'viewer', null, false);
  execute 'reset role';
  update public.workspace_invites set created_at = now() - interval '400 days' where workspace_id = ws and email = old;
  insert into auth.users (id, email, aud, role, email_confirmed_at) values (old_u, old, 'authenticated', 'authenticated', now());
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = old_u;
  if n <> 1 then raise exception 'FAILED 5: an invitation 400 days old was not taken up (the rule changed: update this test and the report)'; end if;
  passed := passed + 1;

  -- 6. A first sign-in: the account's name comes from the provider's full name, else from the address; with no
  --    invitation to a workspace (an account the dashboard invited), the person is in no workspace yet.
  insert into auth.users (id, email, invited_at, email_confirmed_at, raw_user_meta_data)
    values (first_u, firsty, now(), now(), jsonb_build_object('full_name', '  Asha Rao  '));
  select count(*) into n from public.profiles where id = first_u and display_name = 'Asha Rao';
  if n <> 1 then raise exception 'FAILED 6a: the name is not the provider''s'; end if;
  insert into auth.users (id, email, invited_at, email_confirmed_at) values (gen_random_uuid(), 'plain.name-' || sfx || '@example.test', now(), now());
  select count(*) into n from public.profiles p join auth.users u on u.id = p.id where u.email = 'plain.name-' || sfx || '@example.test' and p.display_name = 'plain.name-' || sfx;
  if n <> 1 then raise exception 'FAILED 6b: the name is not the address''s first part'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', first_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.workspace_members where user_id = first_u;
  if n <> 0 then raise exception 'FAILED 6c: a first sign-in is in a workspace'; end if;
  select count(*) into n from public.workspaces;
  if n <> 0 then raise exception 'FAILED 6d: a first sign-in sees % workspaces', n; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 7. Removed while signed in: the person reads and writes the workspace; the admin removes them; the same
  --    session, still signed in, reads nothing of it and writes nothing to it from the next request on.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.invite_member(ws, gone, 'editor', null, false);
  execute 'reset role';
  insert into auth.users (id, email, aud, role, email_confirmed_at) values (gone_u, gone, 'authenticated', 'authenticated', now());
  perform set_config('request.jwt.claims', json_build_object('sub', gone_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.processes (workspace_id, name) values (ws, 'Written before removal') returning id into p;
  select count(*) into n from public.processes where id = p;
  if n <> 1 then raise exception 'FAILED 7a: the editor cannot read what they wrote'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  perform public.remove_member(ws, gone_u);
  perform set_config('request.jwt.claims', json_build_object('sub', gone_u, 'role', 'authenticated')::text, true);
  select count(*) into n from public.processes where workspace_id = ws;
  if n <> 0 then raise exception 'FAILED 7b: a removed person still reads % processes', n; end if;
  select count(*) into n from public.workspaces where id = ws;
  if n <> 0 then raise exception 'FAILED 7c: a removed person still sees the workspace'; end if;
  begin
    insert into public.processes (workspace_id, name) values (ws, 'Written after removal');
    raise exception 'FAILED 7d: a removed person wrote a process';
  exception when insufficient_privilege then null; end;
  begin
    perform public.list_people(ws);
    raise exception 'FAILED 7e: a removed person listed the people';
  exception when sqlstate 'PT404' then null; end;
  execute 'reset role';
  -- What they wrote stays, with the workspace.
  select count(*) into n from public.processes where id = p;
  if n <> 1 then raise exception 'FAILED 7f: removing the person removed their work'; end if;
  passed := passed + 1;

  -- 8. A person in two workspaces: invited to both before they sign up, they join both at once; removed from one,
  --    they keep the other.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.invite_member(ws, two, 'viewer', null, false);
  perform public.invite_member(ws2, two, 'editor', null, false);
  execute 'reset role';
  insert into auth.users (id, email, aud, role, email_confirmed_at) values (two_u, two, 'authenticated', 'authenticated', now());
  select count(*) into n from public.workspace_members where user_id = two_u and ((workspace_id = ws and role = 'viewer') or (workspace_id = ws2 and role = 'editor'));
  if n <> 2 then raise exception 'FAILED 8a: joined % of two workspaces', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.remove_member(ws, two_u);
  perform set_config('request.jwt.claims', json_build_object('sub', two_u, 'role', 'authenticated')::text, true);
  select count(*) into n from public.workspaces where id in (ws, ws2);
  if n <> 1 then raise exception 'FAILED 8b: sees % workspaces after leaving one', n; end if;
  select count(*) into n from public.workspaces where id = ws2;
  if n <> 1 then raise exception 'FAILED 8c: lost the other workspace'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 9. An account whose address is not confirmed yet (invited to one workspace, waiting for its email's link):
  --    it joins nothing on its own. An admin of another workspace who invites the same address adds it at once.
  --    This states today's rule; it is safe while Supabase gives no session before the address is confirmed
  --    (the first chat's report of 16 December 2026 says why and what would change it), not a fault.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.invite_member(ws, 'waiting-' || sfx || '@example.test', 'viewer', null, false);
  execute 'reset role';
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'waiting-' || sfx || '@example.test', 'authenticated', 'authenticated');
  select count(*) into n from public.workspace_members m join auth.users u on u.id = m.user_id where u.email = 'waiting-' || sfx || '@example.test';
  if n <> 0 then raise exception 'FAILED 9a: an unconfirmed address joined'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.invite_member(ws2, 'waiting-' || sfx || '@example.test', 'viewer', null, false);
  execute 'reset role';
  if r ->> 'state' <> 'member' then raise exception 'FAILED 9b: the rule changed (%): update this test and the report', r; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
