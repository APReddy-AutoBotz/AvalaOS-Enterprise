-- The limit on invitation emails (migration invite_send_limit; trialled rolled back and applied on 10 December 2026, recorded as 20261210020152). Rolls back; success ends with
-- the error "ALL_TESTS_PASSED (5 groups)"; any other error names the failed check.
do $test$
declare
  a_u uuid := gen_random_uuid();
  b_u uuid := gen_random_uuid();
  ws uuid; r jsonb; n int; passed int := 0; failed boolean;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (a_u, 'a-' || a_u || '@example.test', now(), now()), (b_u, 'b-' || b_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Invite limit test', 'AP') ->> 'workspaceId')::uuid;

  -- 1. An admin may send three to one address in a day; the fourth is refused for the address.
  for i in 1..3 loop
    r := public.invite_send_admit(ws, ' Person@Example.test ', 3, 20);
    if not (r ->> 'ok')::boolean then raise exception 'FAIL 1: send % refused', i; end if;
  end loop;
  r := public.invite_send_admit(ws, 'person@example.test', 3, 20);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'address' then raise exception 'FAIL 1: the fourth was %', r; end if;
  passed := passed + 1;

  -- 2. Another address still goes, until the workspace's hour is full.
  for i in 1..17 loop
    r := public.invite_send_admit(ws, 'other' || i || '@example.test', 3, 20);
    if not (r ->> 'ok')::boolean then raise exception 'FAIL 2: send % refused', i; end if;
  end loop;
  r := public.invite_send_admit(ws, 'late@example.test', 3, 20);
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'workspace' then raise exception 'FAIL 2: the 21st was %', r; end if;
  passed := passed + 1;

  -- 3. Someone who is not an admin of the workspace cannot ask.
  perform set_config('request.jwt.claims', json_build_object('sub', b_u, 'role', 'authenticated')::text, true);
  failed := false;
  begin perform public.invite_send_admit(ws, 'x@example.test', 3, 20); exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 3: a non-member was answered'; end if;
  passed := passed + 1;

  -- 4. No signed-in person can read or write the table.
  failed := false;
  begin select count(*) into n from app_private.invite_sends; exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 4: the table was readable'; end if;
  passed := passed + 1;

  -- 5. An anonymous caller cannot call the function.
  execute 'reset role';
  execute 'set local role anon';
  failed := false;
  begin perform public.invite_send_admit(ws, 'x@example.test', 3, 20); exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL 5: anon could call it'; end if;
  passed := passed + 1;

  execute 'reset role';
  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
