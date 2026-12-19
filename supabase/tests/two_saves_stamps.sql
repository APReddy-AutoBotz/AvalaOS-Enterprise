-- Two people saving at once (#394), proven on a database (night of 11 to 12 December 2026, block 2). Each statement
-- marked "as the store sends" is what journey/store/supabaseStore.ts sends for that save: the same table, the same
-- columns written, the same conditions (domain/docs/twoSaves.test.ts holds the two equal). Two made-up editors of one
-- workspace: both read, the first saves, the second saves with the stamp it read and writes nothing; a first save of a
-- new row by both, where the second is refused by the unique key; a removal with an old stamp. The rows are made as if
-- saved a minute ago, since the database stamps with now(), which is the same for every statement of one transaction
-- (and this test is one transaction, to roll back). Rolls back; success ends with the error
-- "ALL_TESTS_PASSED (8 groups)"; any other error names the failed check.

do $test$
declare
  a_u uuid := gen_random_uuid();
  b_u uuid := gen_random_uuid();
  ws uuid; p uuid; p2 uuid; r1 uuid; r2 uuid; k1 uuid; k2 uuid;
  t0 timestamptz := now() - interval '1 minute';
  t_a timestamptz; t_b timestamptz;
  n int; passed int := 0; s text;
  as_a text; as_b text;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (a_u, 'a-' || a_u || '@example.test', now(), now()), (b_u, 'b-' || b_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  as_a := json_build_object('sub', a_u, 'role', 'authenticated')::text;
  as_b := json_build_object('sub', b_u, 'role', 'authenticated')::text;
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Two saves test', 'Made up') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws, 'Made-up invoices') returning id into p;
  insert into public.processes (workspace_id, name) values (ws, 'Made-up refunds') returning id into p2;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, b_u, 'editor', false);
  insert into public.process_model_revisions (workspace_id, process_id, rev_no, created_by) values (ws, p, 1, a_u) returning id into r1;
  -- One working draft per process: the new revision's decisions are another process's (the same rule for both).
  insert into public.process_model_revisions (workspace_id, process_id, rev_no, created_by) values (ws, p2, 1, a_u) returning id into r2;
  -- Saved a minute ago: a section's edit, the decisions of revision 1, two work items.
  insert into public.document_edits (workspace_id, process_id, doc_type, section_key, html, base_hash, updated_by, updated_at)
    values (ws, p, 'pdd', 's-1', '<p>Made up, as read.</p>', 'h0', a_u, t0);
  insert into public.assessments (workspace_id, process_id, model_revision_id, model_hash, rules_version, result, overrides, is_stale, updated_at)
    values (ws, p, r1, 'm0', 'v1', '{}', '[]', false, t0);
  insert into public.work_item_proposals (workspace_id, process_id, batch_id, item_type, title, derivation_key, sort_order, updated_at)
    values (ws, p, gen_random_uuid(), 'story', 'Made-up story one, as read', 'k-1', 1, t0) returning id into k1;
  insert into public.work_item_proposals (workspace_id, process_id, batch_id, item_type, title, derivation_key, sort_order, updated_at)
    values (ws, p, gen_random_uuid(), 'story', 'Made-up story two, as read', 'k-2', 2, t0) returning id into k2;

  -- 1. Documents: both read the edit at t0; A saves; B saves with t0 and writes nothing.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  t_a := now();
  -- as the store sends: document_edits update
  update public.document_edits set workspace_id = ws, process_id = p, doc_type = 'pdd', section_key = 's-1', html = '<p>A''s version.</p>', base_hash = 'h0', updated_by = a_u, updated_at = t_a
    where process_id = p and doc_type = 'pdd' and section_key = 's-1' and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'TEST FAIL 1a: A''s save wrote % rows', n; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  t_b := now() + interval '1 second';
  update public.document_edits set workspace_id = ws, process_id = p, doc_type = 'pdd', section_key = 's-1', html = '<p>B''s version.</p>', base_hash = 'h0', updated_by = b_u, updated_at = t_b
    where process_id = p and doc_type = 'pdd' and section_key = 's-1' and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TEST FAIL 1b: B''s save with the old stamp wrote % rows', n; end if;
  select html into s from public.document_edits where process_id = p and section_key = 's-1';
  if s <> '<p>A''s version.</p>' then raise exception 'TEST FAIL 1c: the edit is now %', s; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 2. Documents: a removal with the old stamp removes nothing; with the stamp now held, it removes.
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  -- as the store sends: document_edits delete
  delete from public.document_edits where process_id = p and doc_type = 'pdd' and section_key = 's-1' and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TEST FAIL 2a: a removal with the old stamp removed % rows', n; end if;
  delete from public.document_edits where process_id = p and doc_type = 'pdd' and section_key = 's-1' and updated_at = t_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'TEST FAIL 2b: a removal with the stamp now held removed % rows', n; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 3. Documents: no edit when both read; A's first save is kept, B's is refused by the unique key.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  -- as the store sends: document_edits insert
  insert into public.document_edits (workspace_id, process_id, doc_type, section_key, html, base_hash, updated_by, updated_at)
    values (ws, p, 'pdd', 's-2', '<p>A first.</p>', 'h0', a_u, now());
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  begin
    insert into public.document_edits (workspace_id, process_id, doc_type, section_key, html, base_hash, updated_by, updated_at)
      values (ws, p, 'pdd', 's-2', '<p>B second.</p>', 'h0', b_u, now());
    raise exception 'TEST FAIL 3: B''s first save of the same section was kept';
  exception when unique_violation then null; -- the store's takenMeanwhile: "Someone else changed this first."
  end;
  execute 'reset role';
  passed := passed + 1;

  -- 4. Flows and the Assessment stage: both read revision 1's decisions at t0; A saves; B's save writes nothing,
  -- and B's own check before it (the latest row and its stamp) already sees the change.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  -- as the store sends: assessments update
  update public.assessments set workspace_id = ws, process_id = p, model_revision_id = r1, model_hash = 'm0', rules_version = 'v1', result = '{"by":"A"}', overrides = '[{"kind":"map","shape":"simple"}]', is_stale = false
    where model_revision_id = r1 and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'TEST FAIL 4a: A''s save wrote % rows', n; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  -- as the store sends: assessments latest
  select model_revision_id || '@' || updated_at into s from public.assessments where process_id = p order by updated_at desc limit 1;
  if s = r1 || '@' || t0 then raise exception 'TEST FAIL 4b: the latest stamp did not move (the database stamps with now())'; end if;
  update public.assessments set workspace_id = ws, process_id = p, model_revision_id = r1, model_hash = 'm0', rules_version = 'v1', result = '{"by":"B"}', overrides = '[]', is_stale = false
    where model_revision_id = r1 and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TEST FAIL 4c: B''s save with the old stamp wrote % rows', n; end if;
  if (select result ->> 'by' from public.assessments where model_revision_id = r1) <> 'A' then raise exception 'TEST FAIL 4d: B''s decisions were written'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 5. The decisions of a new revision: A's first save is kept, B's is refused by the unique key on the revision.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  -- as the store sends: assessments insert
  insert into public.assessments (workspace_id, process_id, model_revision_id, model_hash, rules_version, result, overrides, is_stale)
    values (ws, p2, r2, 'm1', 'v1', '{"by":"A"}', '[]', false);
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  begin
    insert into public.assessments (workspace_id, process_id, model_revision_id, model_hash, rules_version, result, overrides, is_stale)
      values (ws, p2, r2, 'm1', 'v1', '{"by":"B"}', '[]', false);
    raise exception 'TEST FAIL 5: B''s first decisions on the same revision were kept';
  exception when unique_violation then null;
  end;
  execute 'reset role';
  passed := passed + 1;

  -- 6. Work items: both read k-1 at t0; A saves; B's save writes nothing.
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  -- as the store sends: work_item_proposals update
  update public.work_item_proposals set workspace_id = ws, process_id = p, derivation_key = 'k-1', item_type = 'story', parent_key = null, title = 'A''s story one', description = '',
      acceptance_criteria = '[]', step_ids = '{}', requirement_codes = '{}', state = 'proposed', rejected_reason = null, user_edited = true, sort_order = 1, base_hash = null, id = k1, batch_id = batch_id
    where id = k1 and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'TEST FAIL 6a: A''s save wrote % rows', n; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  update public.work_item_proposals set workspace_id = ws, process_id = p, derivation_key = 'k-1', item_type = 'story', parent_key = null, title = 'B''s story one', description = '',
      acceptance_criteria = '[]', step_ids = '{}', requirement_codes = '{}', state = 'proposed', rejected_reason = null, user_edited = true, sort_order = 1, base_hash = null, id = k1, batch_id = batch_id
    where id = k1 and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TEST FAIL 6b: B''s save with the old stamp wrote % rows', n; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 7. Work items: a new item saved first by both; B's is refused by the unique key on (process, derivation key).
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  -- as the store sends: work_item_proposals insert
  insert into public.work_item_proposals (workspace_id, process_id, derivation_key, item_type, parent_key, title, description, acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order, base_hash, batch_id)
    values (ws, p, 'k-3', 'task', null, 'A''s new task', '', '[]', '{}', '{}', 'selected', null, true, 3, null, gen_random_uuid());
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  begin
    insert into public.work_item_proposals (workspace_id, process_id, derivation_key, item_type, parent_key, title, description, acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order, base_hash, batch_id)
      values (ws, p, 'k-3', 'task', null, 'B''s new task', '', '[]', '{}', '{}', 'selected', null, true, 3, null, gen_random_uuid());
    raise exception 'TEST FAIL 7: B''s first save of the same new item was kept';
  exception when unique_violation then null;
  end;
  execute 'reset role';
  passed := passed + 1;

  -- 8. Several work items at once, met halfway (what a person can meet today): B read k-1 and k-2 (k-1 at the stamp
  -- A's save gave it, k-2 at t0) and its check before the save passed; then A saves k-2; B's save writes k-1, then
  -- finds k-2 changed and is refused. k-1 stays written: the store's updates are separate requests.
  select updated_at into t_a from public.work_item_proposals where id = k1;
  perform set_config('request.jwt.claims', as_a, true);
  execute 'set local role authenticated';
  update public.work_item_proposals set title = 'A''s story two' where id = k2 and updated_at = t0;
  execute 'reset role';
  perform set_config('request.jwt.claims', as_b, true);
  execute 'set local role authenticated';
  update public.work_item_proposals set title = 'B''s story one, in a save of two' where id = k1 and updated_at = t_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'TEST FAIL 8a: the first row of B''s save wrote % rows', n; end if;
  update public.work_item_proposals set title = 'B''s story two, in a save of two' where id = k2 and updated_at = t0;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TEST FAIL 8b: the second row of B''s save wrote % rows', n; end if;
  if (select title from public.work_item_proposals where id = k1) <> 'B''s story one, in a save of two' then
    raise exception 'TEST FAIL 8c: expected the first row to stay written, as the store does today';
  end if;
  execute 'reset role';
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
