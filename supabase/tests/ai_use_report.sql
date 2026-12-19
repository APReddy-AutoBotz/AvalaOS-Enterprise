-- Behaviour checks for the AI use report (migration ai_use_report): an admin reads up to 24 months of the workspace's
-- AI use, summed by month, person, task, key and model, and the readings of the sources by month and process; nobody
-- else does; another workspace's use never shows; no email address is returned. Rolls back; success ends with the error
-- "ALL_TESTS_PASSED (7 groups)"; any other error names the failed check. Made-up people and organizations only.

do $test$
declare
  admin_u uuid := gen_random_uuid();
  editor_u uuid := gen_random_uuid();
  viewer_u uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  ws uuid; other_ws uuid; proc uuid; other_proc uuid; r jsonb; passed int := 0; ok boolean; n int;
  this_month timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  last_month timestamptz := (date_trunc('month', now() at time zone 'UTC') - interval '1 month') at time zone 'UTC';
  long_ago timestamptz := (date_trunc('month', now() at time zone 'UTC') - interval '30 months') at time zone 'UTC';
  hash text := encode(sha256('made-up'::bytea), 'hex');
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at, raw_user_meta_data) values
    (admin_u, 'a-' || admin_u || '@example.test', now(), now(), '{"full_name": "Asha Made-up"}'),
    (editor_u, 'e-' || editor_u || '@example.test', now(), now(), '{"full_name": "Ravi Made-up"}'),
    (viewer_u, 'v-' || viewer_u || '@example.test', now(), now(), '{"full_name": "Vera Made-up"}'),
    (outsider, 'x-' || outsider || '@example.test', now(), now(), '{"full_name": "Xavier Made-up"}');
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('AI use made-up company', 'Made-up workspace') ->> 'workspaceId')::uuid;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  other_ws := (public.create_organization('Another made-up company', 'Another workspace') ->> 'workspaceId')::uuid;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, editor_u, 'editor', false), (ws, viewer_u, 'viewer', false);
  insert into public.processes (workspace_id, name) values (ws, 'Made-up invoice process') returning id into proc;
  insert into public.processes (workspace_id, name) values (other_ws, 'Another process') returning id into other_proc;

  insert into public.ai_usage (workspace_id, user_id, task, model, provider, status, input_tokens, output_tokens, key_source, created_at) values
    (ws, admin_u, 'askProcess', 'gpt-5.5', 'openai', 'ok', 1000, 200, 'platform', this_month + interval '1 hour'),
    (ws, admin_u, 'askProcess', 'gpt-5.5', 'openai', 'ok', 500, 100, 'platform', this_month + interval '2 hours'),
    (ws, admin_u, 'askProcess', 'gpt-5.5', 'openai', 'provider_error', 300, 0, 'platform', this_month + interval '3 hours'),
    (ws, editor_u, 'source_steps', 'gpt-5.5', 'openai', 'ok', 4000, 800, 'platform', this_month + interval '4 hours'),
    (ws, editor_u, 'answerFromNotes', 'claude-made-up', 'anthropic', 'ok', 700, 70, 'workspace', last_month + interval '5 days'),
    (ws, null, 'health', 'gpt-5.5', 'openai', 'ok', 10, 1, 'platform', last_month + interval '6 days'),
    (ws, admin_u, 'askWorkspace', 'gpt-5.5', 'openai', 'ok', 999, 99, 'platform', long_ago),
    (other_ws, outsider, 'askProcess', 'gpt-5.5', 'openai', 'ok', 77777, 7777, 'platform', this_month + interval '1 hour');
  insert into public.extraction_runs (kind, workspace_id, process_id, created_by, token_hash, status, input_tokens, output_tokens, created_at, updated_at) values
    ('process', ws, proc, editor_u, hash, 'done', 4000, 800, this_month + interval '4 hours', this_month + interval '4 hours'),
    ('process', ws, proc, editor_u, hash, 'failed', 1200, 0, last_month + interval '2 days', last_month + interval '2 days'),
    ('process', other_ws, other_proc, outsider, hash, 'done', 55555, 5555, this_month + interval '1 hour', this_month + interval '1 hour');

  -- 1. The admin reads this month and last month, summed by month, person, task, key and model.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.ai_use_report(ws, (last_month at time zone 'UTC')::date);
  execute 'reset role';
  if r ->> 'from' <> to_char(last_month at time zone 'UTC', 'YYYY-MM') then raise exception 'FAILED 1a: from is %', r ->> 'from'; end if;
  if jsonb_array_length(r -> 'use') <> 4 then raise exception 'FAILED 1b: % use rows, not 4: %', jsonb_array_length(r -> 'use'), r -> 'use'; end if;
  select count(*) into n from jsonb_array_elements(r -> 'use') e
    where e ->> 'task' = 'askProcess' and (e ->> 'userId')::uuid = admin_u and (e ->> 'calls')::int = 3 and (e ->> 'failed')::int = 1
      and (e ->> 'inputTokens')::int = 1800 and (e ->> 'outputTokens')::int = 300 and e ->> 'keySource' = 'platform';
  if n <> 1 then raise exception 'FAILED 1c: the admin''s three questions are not one row of 3, 1 failed, 1800 in, 300 out: %', r -> 'use'; end if;
  select count(*) into n from jsonb_array_elements(r -> 'use') e
    where e ->> 'task' = 'answerFromNotes' and e ->> 'keySource' = 'workspace' and e ->> 'provider' = 'anthropic' and e ->> 'month' = to_char(last_month at time zone 'UTC', 'YYYY-MM');
  if n <> 1 then raise exception 'FAILED 1d: last month''s own-key row is missing'; end if;
  select count(*) into n from jsonb_array_elements(r -> 'use') e where e ->> 'task' = 'health' and e -> 'userId' = 'null'::jsonb;
  if n <> 1 then raise exception 'FAILED 1e: a request tied to nobody is missing'; end if;
  passed := passed + 1;

  -- 2. The readings by month and process, with the process's name.
  if jsonb_array_length(r -> 'readings') <> 2 then raise exception 'FAILED 2a: % reading rows, not 2: %', jsonb_array_length(r -> 'readings'), r -> 'readings'; end if;
  select count(*) into n from jsonb_array_elements(r -> 'readings') e
    where e ->> 'process' = 'Made-up invoice process' and (e ->> 'processId')::uuid = proc
      and ((e ->> 'month' = to_char(this_month at time zone 'UTC', 'YYYY-MM') and (e ->> 'inputTokens')::int = 4000 and (e ->> 'failed')::int = 0)
        or (e ->> 'month' = to_char(last_month at time zone 'UTC', 'YYYY-MM') and (e ->> 'inputTokens')::int = 1200 and (e ->> 'failed')::int = 1));
  if n <> 2 then raise exception 'FAILED 2b: the readings by process are wrong: %', r -> 'readings'; end if;
  passed := passed + 1;

  -- 3. Another workspace's use and readings never show; nor does use from before the first month asked.
  if r::text like '%77777%' or r::text like '%55555%' or r::text like '%Another process%' then raise exception 'FAILED 3a: another workspace shows'; end if;
  if r::text like '%999%' then raise exception 'FAILED 3b: use from before the first month shows'; end if;
  passed := passed + 1;

  -- 4. At most 24 months: a first month further back is brought forward; a missing one means this month.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.ai_use_report(ws, (long_ago at time zone 'UTC')::date);
  if r ->> 'from' <> to_char(date_trunc('month', now() at time zone 'UTC') - interval '23 months', 'YYYY-MM') then raise exception 'FAILED 4a: from is %', r ->> 'from'; end if;
  if r::text like '%999%' then raise exception 'FAILED 4b: use from 30 months ago shows'; end if;
  r := public.ai_use_report(ws, null);
  execute 'reset role';
  if r ->> 'from' <> to_char(now() at time zone 'UTC', 'YYYY-MM') or jsonb_array_length(r -> 'use') <> 2 then raise exception 'FAILED 4c: no first month is not this month: %', r; end if;
  passed := passed + 1;

  -- 5. An editor, a viewer and someone from another workspace are refused.
  foreach admin_u in array array[editor_u, viewer_u, outsider] loop
    perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    ok := false;
    begin perform public.ai_use_report(ws, null); exception when insufficient_privilege then ok := true; end;
    execute 'reset role';
    if not ok then raise exception 'FAILED 5: % read the report', admin_u; end if;
  end loop;
  passed := passed + 1;

  -- 6. Visitors cannot call it; signed-in people can (and are then refused unless admin).
  if has_function_privilege('anon', 'public.ai_use_report(uuid, date)', 'execute') then raise exception 'FAILED 6a: a visitor can call it'; end if;
  if not has_function_privilege('authenticated', 'public.ai_use_report(uuid, date)', 'execute') then raise exception 'FAILED 6b: a signed-in person cannot call it'; end if;
  if (select prosecdef from pg_proc where oid = 'public.ai_use_report(uuid, date)'::regprocedure) then raise exception 'FAILED 6c: it runs with the owner''s rights'; end if;
  passed := passed + 1;

  -- 7. No email address anywhere in what it returns.
  if r::text like '%@%' then raise exception 'FAILED 7: an email address is returned'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
