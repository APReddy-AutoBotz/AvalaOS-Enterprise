-- Several work items saved at once, all or nothing (migration save_work_item_proposals; night of 11 to 12 December
-- 2026, block 2). Two made-up editors and a viewer of one workspace. Rolls back; success ends with the error
-- "ALL_TESTS_PASSED (6 groups)"; any other error names the failed check.

do $test$
declare
  a_u uuid := gen_random_uuid();
  b_u uuid := gen_random_uuid();
  v_u uuid := gen_random_uuid();
  ws uuid; p uuid;
  t0 timestamptz := now() - interval '1 minute';
  t1 timestamptz;
  as_a text; as_b text; as_v text;
  got jsonb; passed int := 0; n int;
  row1 jsonb := '{"derivation_key":"k-1","item_type":"story","parent_key":null,"title":"Made-up story one, saved","description":"","acceptance_criteria":["Made up."],"step_ids":["s-1"],"requirement_codes":["FR-001"],"state":"selected","rejected_reason":null,"user_edited":true,"sort_order":1,"base_hash":null}';
  row2 jsonb := '{"derivation_key":"k-2","item_type":"story","parent_key":null,"title":"Made-up story two, saved","description":"","acceptance_criteria":[],"step_ids":[],"requirement_codes":[],"state":"rejected","rejected_reason":"Merged","user_edited":true,"sort_order":2,"base_hash":null}';
  row3 jsonb := '{"derivation_key":"k-3","item_type":"story","parent_key":null,"title":"Made-up merged story","description":"","acceptance_criteria":[],"step_ids":[],"requirement_codes":[],"state":"selected","rejected_reason":null,"user_edited":true,"sort_order":3,"base_hash":null}';
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (a_u, 'a-' || a_u || '@example.test', now(), now()), (b_u, 'b-' || b_u || '@example.test', now(), now()), (v_u, 'v-' || v_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  as_a := json_build_object('sub', a_u, 'role', 'authenticated')::text;
  as_b := json_build_object('sub', b_u, 'role', 'authenticated')::text;
  as_v := json_build_object('sub', v_u, 'role', 'authenticated')::text;
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Work items test', 'Made up') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws, 'Made-up invoices') returning id into p;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, b_u, 'editor', false), (ws, v_u, 'viewer', false);
  insert into public.work_item_proposals (workspace_id, process_id, batch_id, item_type, title, derivation_key, sort_order, updated_at) values
    (ws, p, gen_random_uuid(), 'story', 'Made-up story one, as read', 'k-1', 1, t0),
    (ws, p, gen_random_uuid(), 'story', 'Made-up story two, as read', 'k-2', 2, t0);

  -- 1. Who may call it: signed-in people, not visitors.
  if not has_function_privilege('authenticated', 'public.save_work_item_proposals(uuid, jsonb, jsonb)', 'execute') then raise exception 'TEST FAIL 1a: signed-in people cannot call it'; end if;
  if has_function_privilege('anon', 'public.save_work_item_proposals(uuid, jsonb, jsonb)', 'execute') then raise exception 'TEST FAIL 1b: visitors can call it'; end if;
  passed := passed + 1;

  -- 2. Met halfway: B read k-1 and k-2 at t0; A changes k-2; B's merge (k-1, k-2 and the new k-3) is refused whole.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  update public.work_item_proposals set title = 'A''s story two' where process_id = p and derivation_key = 'k-2';
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  begin
    perform public.save_work_item_proposals(p, jsonb_build_array(row1, row2, row3), jsonb_build_object('k-1', t0, 'k-2', t0, 'k-3', null));
    raise exception 'TEST FAIL 2a: a save that met a change was kept';
  exception when sqlstate 'PT409' then null;
  end;
  select count(*) into n from public.work_item_proposals where process_id = p and (title like '%saved' or derivation_key = 'k-3');
  if n <> 0 then raise exception 'TEST FAIL 2b: % work items of the refused save were written', n; end if;
  if (select title from public.work_item_proposals where process_id = p and derivation_key = 'k-1') <> 'Made-up story one, as read' then raise exception 'TEST FAIL 2c: k-1 changed'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 3. With the stamps as they are now, the same save is written whole; the new item gets the save's batch; each
  -- work item's new stamp comes back by its key.
  select updated_at into t1 from public.work_item_proposals where process_id = p and derivation_key = 'k-2';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  got := public.save_work_item_proposals(p, jsonb_build_array(row1, row2, row3), jsonb_build_object('k-1', t0, 'k-2', t1, 'k-3', null));
  if (select array_agg(k order by k) from jsonb_object_keys(got) k) <> array['k-1', 'k-2', 'k-3'] then raise exception 'TEST FAIL 3a: stamps for %', got; end if;
  select count(*) into n from public.work_item_proposals where process_id = p and (title like '%saved' or derivation_key = 'k-3');
  if n <> 3 then raise exception 'TEST FAIL 3b: % of 3 written', n; end if;
  if (select step_ids from public.work_item_proposals where process_id = p and derivation_key = 'k-1') <> array['s-1'] then raise exception 'TEST FAIL 3c: the lists were not written'; end if;
  if (select state from public.work_item_proposals where process_id = p and derivation_key = 'k-2') <> 'rejected' then raise exception 'TEST FAIL 3d: the state was not written'; end if;
  if (select workspace_id from public.work_item_proposals where process_id = p and derivation_key = 'k-3') <> ws then raise exception 'TEST FAIL 3e: the new item is not in the process''s workspace'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 4. A new item saved first by both: the second, which read it as not there, is refused.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  begin
    perform public.save_work_item_proposals(p, jsonb_build_array(row3), jsonb_build_object('k-3', null));
    raise exception 'TEST FAIL 4: a work item read as new was written over';
  exception when sqlstate 'PT409' then null;
  end;
  execute 'reset role';
  passed := passed + 1;

  -- 5. A viewer is refused by the row rules, and nothing is written.
  perform set_config('request.jwt.claims', as_v, true);
  execute 'set local role authenticated';
  begin
    perform public.save_work_item_proposals(p, jsonb_build_array(row1 || '{"derivation_key":"k-9","title":"Made up by a viewer"}'), '{}');
    raise exception 'TEST FAIL 5a: a viewer''s save was kept';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if exists (select 1 from public.work_item_proposals where derivation_key = 'k-9') then raise exception 'TEST FAIL 5b: written'; end if;
  passed := passed + 1;

  -- 6. A process nobody can see, and a malformed call.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  begin
    perform public.save_work_item_proposals(gen_random_uuid(), jsonb_build_array(row1), '{}');
    raise exception 'TEST FAIL 6a: an unknown process was accepted';
  exception when sqlstate 'PT404' then null;
  end;
  begin
    perform public.save_work_item_proposals(p, '{}'::jsonb, '{}');
    raise exception 'TEST FAIL 6b: rows that are not a list were accepted';
  exception when sqlstate '22023' then null;
  end;
  execute 'reset role';
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
