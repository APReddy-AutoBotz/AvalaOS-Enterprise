-- Behaviour checks for "someone else is running a call" (migration running_calls; readiness plan 1.4). Rolls back:
-- success ends with the error "ALL_TESTS_PASSED (6 groups)"; any other error names the failed check. It creates its
-- own people, organisations and processes. NOT RUN: the migration is a file only and awaits the owner's decision;
-- run it in the rolled-back trial before applying, or against a database where the migration is applied.

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_owner() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
-- New functions start closed (app_private_execute, 11 December 2026), so the helpers are granted, as in the newer tests.
grant execute on function pg_temp.as_user(uuid), pg_temp.as_owner() to authenticated;

do $test$
declare
  admin_u uuid := gen_random_uuid();
  editor_u uuid := gen_random_uuid();
  viewer_u uuid := gen_random_uuid();
  outsider_u uuid := gen_random_uuid();
  ws uuid; ws2 uuid; p uuid; p2 uuid; n int; refused boolean;
  passed int := 0;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (admin_u, 'a-' || admin_u || '@example.test', now(), now()), (editor_u, 'e-' || editor_u || '@example.test', now(), now()),
    (viewer_u, 'v-' || viewer_u || '@example.test', now(), now()), (outsider_u, 'o-' || outsider_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform pg_temp.as_user(admin_u);
  ws := (public.create_organization('Running calls test', 'AP') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws, 'Invoices') returning id into p;
  perform pg_temp.as_user(outsider_u);
  ws2 := (public.create_organization('Other', 'X') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws2, 'Elsewhere') returning id into p2;
  perform pg_temp.as_owner();
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, editor_u, 'editor', false), (ws, viewer_u, 'viewer', false);

  -- 1. An editor's call starts: one row, stamped by the database, with no column for notes.
  perform pg_temp.as_user(editor_u);
  perform public.call_started(p, ws, 45);
  perform pg_temp.as_owner();
  select count(*) into n from public.running_calls where process_id = p and user_id = editor_u and minutes = 45
    and until_at = started_at + interval '105 minutes';
  if n <> 1 then raise exception 'FAILED 1a: the call was not noted with its length plus one hour'; end if;
  select count(*) into n from information_schema.columns where table_schema = 'public' and table_name = 'running_calls'
    and column_name not in ('process_id', 'workspace_id', 'user_id', 'started_at', 'minutes', 'until_at');
  if n <> 0 then raise exception 'FAILED 1b: the table holds more than who, where and when'; end if;
  passed := passed + 1;

  -- 2. Members read it, the viewer included; an outsider does not.
  perform pg_temp.as_user(viewer_u);
  select count(*) into n from public.running_calls where process_id = p;
  if n <> 1 then raise exception 'FAILED 2a: a member could not see the running call'; end if;
  perform pg_temp.as_user(outsider_u);
  select count(*) into n from public.running_calls where process_id = p;
  if n <> 0 then raise exception 'FAILED 2b: someone outside the workspace saw the running call'; end if;
  passed := passed + 1;

  -- 3. A viewer, an outsider, a process of another workspace and a length not offered are refused.
  perform pg_temp.as_user(viewer_u);
  refused := false; begin perform public.call_started(p, ws, 30); exception when others then refused := true; end;
  if not refused then raise exception 'FAILED 3a: a viewer noted a call'; end if;
  perform pg_temp.as_user(outsider_u);
  refused := false; begin perform public.call_started(p, ws, 30); exception when others then refused := true; end;
  if not refused then raise exception 'FAILED 3b: an outsider noted a call'; end if;
  perform pg_temp.as_user(admin_u);
  refused := false; begin perform public.call_started(p2, ws, 30); exception when others then refused := true; end;
  if not refused then raise exception 'FAILED 3c: a call was noted on a process of another workspace'; end if;
  refused := false; begin perform public.call_started(p, ws, 90); exception when others then refused := true; end;
  if not refused then raise exception 'FAILED 3d: a 90-minute call was noted'; end if;
  passed := passed + 1;

  -- 4. Nobody writes the table directly.
  perform pg_temp.as_user(editor_u);
  refused := false; begin insert into public.running_calls (process_id, workspace_id, user_id, minutes, until_at) values (p, ws, editor_u, 30, now() + interval '1 day'); exception when others then refused := true; end;
  if not refused then raise exception 'FAILED 4a: a row was written directly'; end if;
  refused := false; begin update public.running_calls set until_at = now() + interval '1 year' where process_id = p; exception when others then refused := true; end;
  if not refused then raise exception 'FAILED 4b: a row was changed directly'; end if;
  passed := passed + 1;

  -- 5. Each person removes only their own: the admin's call_finished leaves the editor's row.
  perform pg_temp.as_user(admin_u);
  perform public.call_started(p, ws, 30);
  perform public.call_finished(p);
  perform pg_temp.as_owner();
  select count(*) into n from public.running_calls where process_id = p;
  if n <> 1 then raise exception 'FAILED 5a: call_finished removed another person''s call or kept the caller''s'; end if;
  perform pg_temp.as_user(editor_u);
  perform public.call_finished(p);
  perform pg_temp.as_owner();
  select count(*) into n from public.running_calls where process_id = p;
  if n <> 0 then raise exception 'FAILED 5b: the editor''s own call was not removed'; end if;
  passed := passed + 1;

  -- 6. A call past its length plus one hour is not read, and the next start removes it.
  insert into public.running_calls (process_id, workspace_id, user_id, started_at, minutes, until_at)
    values (p, ws, admin_u, now() - interval '3 hours', 30, now() - interval '90 minutes');
  perform pg_temp.as_user(viewer_u);
  select count(*) into n from public.running_calls where process_id = p;
  if n <> 0 then raise exception 'FAILED 6a: a call past its time was read'; end if;
  perform pg_temp.as_user(editor_u);
  perform public.call_started(p, ws, 30);
  perform pg_temp.as_owner();
  select count(*) into n from public.running_calls where process_id = p and user_id = admin_u;
  if n <> 0 then raise exception 'FAILED 6b: a call past its time was not removed by the next start'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
