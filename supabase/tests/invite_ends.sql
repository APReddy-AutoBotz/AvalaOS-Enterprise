-- An invitation ends 14 days after it was sent (migration invite_ends). Run inside one transaction; ends by raising
-- ALL_TESTS_PASSED.
do $test$
declare
  ana uuid := gen_random_uuid();   -- admin of both workspaces
  bea uuid := gen_random_uuid();   -- signs up in time, confirms too late
  cal uuid := gen_random_uuid();   -- has an account and an ended invitation, then is added by hand
  ws uuid; ws2 uuid; r jsonb; n int; passed int := 0; msg text;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (ana, 'ana-' || ana || '@example.test', now(), now()), (cal, 'cal@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Made-up Ending Co', 'Made-up finance') ->> 'workspaceId')::uuid;
  ws2 := (public.create_organization('Made-up Second Co', 'Made-up payroll') ->> 'workspaceId')::uuid;
  perform public.invite_member(ws, 'late@example.test', 'editor');
  perform public.invite_member(ws, 'intime@example.test', 'viewer');
  perform public.invite_member(ws, 'bea@example.test', 'editor', 'developer', true);
  perform public.invite_member(ws, 'two@example.test', 'viewer');
  perform public.invite_member(ws2, 'two@example.test', 'editor');
  execute 'reset role';

  -- 1. Ended: the address cannot make an account, in the same words as one nobody invited; the admin still sees it.
  update public.workspace_invites set created_at = now() - interval '14 days' where email = 'late@example.test';
  begin
    insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'late@example.test', now());
    raise exception 'FAILED 1a: an ended invitation made an account';
  exception when sqlstate 'P0001' then get stacked diagnostics msg = message_text; end;
  if msg <> 'Sign-up is by invitation. Ask a workspace admin to invite this email address.' then raise exception 'FAILED 1b: %', msg; end if;
  select count(*) into n from public.workspace_invites where workspace_id = ws and email = 'late@example.test';
  if n <> 1 then raise exception 'FAILED 1c: the ended invitation left the admin''s list'; end if;
  passed := passed + 1;

  -- 2. A minute before its end it still works.
  update public.workspace_invites set created_at = now() - interval '14 days' + interval '1 minute' where email = 'intime@example.test';
  insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'InTime@example.test', now());
  select count(*) into n from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = ws and lower(u.email) = 'intime@example.test' and m.role = 'viewer';
  if n <> 1 then raise exception 'FAILED 2: an invitation in its last minute was refused'; end if;
  passed := passed + 1;

  -- 3. Signed up in time, confirmed too late: joins nothing, and the invitation waits for the admin.
  insert into auth.users (id, email) values (bea, 'bea@example.test');
  update public.workspace_invites set created_at = now() - interval '15 days' where email = 'bea@example.test';
  update auth.users set email_confirmed_at = now() where id = bea;
  select count(*) into n from public.workspace_members where user_id = bea;
  if n <> 0 then raise exception 'FAILED 3a: an ended invitation was taken up'; end if;
  select count(*) into n from public.workspace_invites where email = 'bea@example.test';
  if n <> 1 then raise exception 'FAILED 3b: the ended invitation went'; end if;
  passed := passed + 1;

  -- 4. The admin sends it again: she has an account, so she joins at once, as she was invited, once.
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.invite_send_admit(ws, 'bea@example.test', 3, 20);
  execute 'reset role';
  if not (r ->> 'ok')::boolean then raise exception 'FAILED 4a: %', r; end if;
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = bea and role = 'editor' and job = 'developer' and can_approve;
  if n <> 1 then raise exception 'FAILED 4b: sent again, she did not join as invited'; end if;
  select count(*) into n from public.workspace_invites where email = 'bea@example.test';
  if n <> 0 then raise exception 'FAILED 4c: her invitation stayed'; end if;
  select count(*) into n from public.workspace_audit where workspace_id = ws and subject_user = bea and kind = 'joined';
  if n <> 1 then raise exception 'FAILED 4d: joined recorded % times', n; end if;
  passed := passed + 1;

  -- 5. Sent again to someone with no account: 14 more days, and they can sign up. A refused email starts nothing again.
  execute 'set local role authenticated';
  r := public.invite_send_admit(ws, ' Late@Example.test', 1, 20);
  execute 'reset role';
  select count(*) into n from public.workspace_invites where email = 'late@example.test' and created_at = now();
  if n <> 1 then raise exception 'FAILED 5a: sending again did not start the 14 days again'; end if;
  update public.workspace_invites set created_at = now() - interval '20 days' where email = 'late@example.test';
  execute 'set local role authenticated';
  r := public.invite_send_admit(ws, 'late@example.test', 1, 20);
  execute 'reset role';
  select count(*) into n from public.workspace_invites where email = 'late@example.test' and created_at < now() - interval '19 days';
  if (r ->> 'ok')::boolean or n <> 1 then raise exception 'FAILED 5b: a refused email changed the invitation (%)', r; end if;
  -- Adding the address again on People starts them again too, as before.
  execute 'set local role authenticated';
  perform public.invite_member(ws, 'late@example.test', 'viewer');
  execute 'reset role';
  insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'late@example.test', now());
  select count(*) into n from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = ws and u.email = 'late@example.test' and m.role = 'viewer';
  if n <> 1 then raise exception 'FAILED 5c: invited again, they did not join'; end if;
  passed := passed + 1;

  -- 6. Two workspaces, one invitation ended: joins the other only.
  update public.workspace_invites set created_at = now() - interval '30 days' where email = 'two@example.test' and workspace_id = ws;
  insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'two@example.test', now());
  select count(*) into n from public.workspace_members m join auth.users u on u.id = m.user_id where u.email = 'two@example.test' and m.workspace_id = ws2;
  if n <> 1 then raise exception 'FAILED 6a: did not join by the open invitation'; end if;
  select count(*) into n from public.workspace_members m join auth.users u on u.id = m.user_id where u.email = 'two@example.test' and m.workspace_id = ws;
  if n <> 0 then raise exception 'FAILED 6b: joined by the ended one'; end if;
  passed := passed + 1;

  -- 7. Someone added by hand has no ended invitation left behind in that workspace; another workspace's stays.
  insert into public.workspace_invites (workspace_id, email, role, invited_by, created_at) values
    (ws, 'cal@example.test', 'viewer', ana, now() - interval '40 days'), (ws2, 'cal@example.test', 'viewer', ana, now() - interval '40 days');
  execute 'set local role authenticated';
  r := public.invite_member(ws, 'cal@example.test', 'viewer');
  execute 'reset role';
  if r ->> 'state' <> 'member' then raise exception 'FAILED 7a: %', r; end if;
  select count(*) into n from public.workspace_invites where email = 'cal@example.test' and workspace_id = ws;
  if n <> 0 then raise exception 'FAILED 7b: a member still has an invitation waiting'; end if;
  select count(*) into n from public.workspace_invites where email = 'cal@example.test' and workspace_id = ws2;
  if n <> 1 then raise exception 'FAILED 7c: another workspace''s invitation went'; end if;
  passed := passed + 1;

  -- 8. Who may call what is unchanged, and the new helpers are closed.
  if has_function_privilege('anon', 'public.invite_send_admit(uuid, text, int, int)', 'execute')
     or not has_function_privilege('authenticated', 'public.invite_send_admit(uuid, text, int, int)', 'execute')
     or has_function_privilege('authenticated', 'app_private.claim_invites(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'app_private.invite_open(timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'app_private.member_has_no_invite()', 'execute') then
    raise exception 'FAILED 8: who may call the invitation functions changed';
  end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
