-- My work, Processes and the Portfolio in one read (migration process_list_facts; third chat, block 2 of 12 to 13
-- December 2026). Made-up processes of one workspace, read by its editor, its viewer and an outsider. Each part of the
-- function's row is checked against the statement the store sends for that read, written as PostgREST builds it (a
-- json_agg over the ordered select), and the Portfolio's first edits against model_history's own answer. Rolls back;
-- success ends with the error "ALL_TESTS_PASSED (6 groups)"; any other error names the failed check.

do $test$
declare
  e_u uuid := gen_random_uuid();
  v_u uuid := gen_random_uuid();
  o_u uuid := gen_random_uuid();
  ws uuid; ws2 uuid;
  pa uuid; pb uuid; pc uuid; pd uuid; pe uuid; px uuid;
  ra1 uuid := gen_random_uuid(); ra2 uuid := gen_random_uuid(); ra3 uuid := gen_random_uuid();
  rb1 uuid := gen_random_uuid(); rd1 uuid := gen_random_uuid();
  t0 timestamptz := timestamptz '2026-12-01 09:00:00+00';
  as_e text; as_v text; as_o text;
  got jsonb; want jsonb; f jsonb; n int; passed int := 0;
  rec record; cur uuid; latest uuid; hist jsonb;
  kinds text[] := array['typical', 'read', 'user'];
  k text;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (e_u, 'e-' || e_u || '@example.test', now(), now()), (v_u, 'v-' || v_u || '@example.test', now(), now()), (o_u, 'o-' || o_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  as_e := json_build_object('sub', e_u, 'role', 'authenticated')::text;
  as_v := json_build_object('sub', v_u, 'role', 'authenticated')::text;
  as_o := json_build_object('sub', o_u, 'role', 'authenticated')::text;
  perform set_config('request.jwt.claims', as_e, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('List facts test', 'Made up') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws, 'A: made-up invoices, three revisions') returning id into pa;
  insert into public.processes (workspace_id, name) values (ws, 'B: made-up payroll, approved only') returning id into pb;
  insert into public.processes (workspace_id, name) values (ws, 'C: made-up onboarding, nothing yet') returning id into pc;
  insert into public.processes (workspace_id, name) values (ws, 'D: made-up claims, superseded only') returning id into pd;
  insert into public.processes (workspace_id, name) values (ws, 'E: made-up archived process') returning id into pe;
  execute 'reset role';
  -- An outsider's own workspace, with a process the editor must never see.
  perform set_config('request.jwt.claims', as_o, true);
  execute 'set local role authenticated';
  ws2 := (public.create_organization('Another made-up organization', 'Made up') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws2, 'X: someone else''s process') returning id into px;
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, v_u, 'viewer', false);
  update public.processes set archived_at = now() where id = pe;

  -- A: superseded 1, approved 2, working 3; B: approved 1 alone; D: superseded 1 alone (a model, but neither current).
  insert into public.process_model_revisions (id, workspace_id, process_id, rev_no, state, model, model_hash, edit_seq, created_by, created_at, updated_at, approved_by, approved_at) values
    (ra1, ws, pa, 1, 'superseded', '{"meta":{"name":"A1"},"steps":[]}', 'h1', 3, e_u, t0, t0 + interval '1 hour', e_u, t0 + interval '1 hour'),
    (ra2, ws, pa, 2, 'approved', '{"meta":{"name":"A2"},"steps":[]}', 'h2', 5, e_u, t0 + interval '2 hours', t0 + interval '3 hours', e_u, t0 + interval '3 hours'),
    (rb1, ws, pb, 1, 'approved', '{"meta":{"name":"B1"},"steps":[]}', 'hb', 1, e_u, t0, t0 + interval '30 minutes', e_u, t0 + interval '30 minutes'),
    (rd1, ws, pd, 1, 'superseded', '{"meta":{"name":"D1"},"steps":[]}', 'hd', 2, e_u, t0, t0 + interval '10 minutes', e_u, t0 + interval '10 minutes');
  insert into public.process_model_revisions (id, workspace_id, process_id, rev_no, state, model, edit_seq, based_on, created_by, created_at, updated_at) values
    (ra3, ws, pa, 3, 'working', '{"meta":{"name":"A3"},"steps":[{"id":"s-1"}]}', 9, ra2, e_u, t0 + interval '4 hours', t0 + interval '5 hours 12.345678 seconds');
  -- A's history: two typical starts at the same moment (the higher number is the one History lists first, so the one
  -- kept), a reading, edits by a person before and after, and one by the system that no kind counts.
  insert into public.process_model_edits (workspace_id, process_id, revision_id, seq, patch, origin, summary, actor, created_at) values
    (ws, pa, ra1, 1, '[]', 'user', 'Made-up first edit by a person', e_u, t0 + interval '5 minutes'),
    (ws, pa, ra1, 2, '[]', 'user', 'Started from a typical AP invoice process', e_u, t0 + interval '10 minutes'),
    (ws, pa, ra1, 3, '[]', 'user', 'Started from a typical AP invoice process, again', e_u, t0 + interval '10 minutes'),
    (ws, pa, ra2, 1, '[]', 'extraction', 'Made-up reading of the sources', e_u, t0 + interval '2 hours 5 minutes'),
    (ws, pa, ra3, 1, '[]', 'diagram', 'Made-up diagram, later', e_u, t0 + interval '4 hours 5 minutes'),
    (ws, pa, ra3, 2, '[]', 'system', 'Made-up system change', e_u, t0 + interval '4 hours 6 minutes'),
    (ws, pa, ra3, 3, '[]', 'user', 'Made-up later edit by a person', e_u, t0 + interval '4 hours 7 minutes');
  insert into public.process_model_edits (workspace_id, process_id, revision_id, seq, patch, origin, summary, actor, created_at) values
    (ws, pb, rb1, 1, '[]', 'import', 'Made-up import', e_u, t0 + interval '1 minute');
  -- Proposals: one with no derivation key (left out), one edited (its state as stored), in an order unlike their keys'.
  insert into public.work_item_proposals (workspace_id, process_id, batch_id, item_type, title, derivation_key, state, sort_order) values
    (ws, pa, gen_random_uuid(), 'story', 'Made-up story 2', 'k-2', 'selected', 2),
    (ws, pa, gen_random_uuid(), 'story', 'Made-up story 1', 'k-1', 'edited', 1),
    (ws, pa, gen_random_uuid(), 'story', 'Made-up story, no key', null, 'proposed', 3),
    (ws, pa, gen_random_uuid(), 'epic', 'Made-up epic', 'k-0', 'rejected', 0);
  -- Two assessments of A: the later one's choices are the ones read.
  insert into public.assessments (workspace_id, process_id, model_revision_id, model_hash, rules_version, result, overrides, computed_by, updated_at) values
    (ws, pa, ra2, 'h2', '1', '{}', '[{"key":"old","value":1}]', e_u, t0 + interval '2 hours'),
    (ws, pa, ra3, 'h3', '1', '{}', '[{"key":"new","value":2}]', e_u, t0 + interval '6 hours');
  insert into public.process_source_looks (process_id, workspace_id, look, dismissed, version, updated_by) values
    (pa, ws, '{"sources":"made-up","questions":[]}', '["q-1"]', 4, e_u);
  insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, author_id, body, created_at, resolved_at, resolved_by) values
    (ws, pa, 'pdd', 's-2', 'Made-up section 2', e_u, 'Made-up second comment', t0 + interval '2 days', null, null),
    (ws, pa, 'brd', 's-1', 'Made-up section 1', v_u, 'Made-up first comment', t0 + interval '1 day', t0 + interval '3 days', e_u);
  insert into public.process_sources (workspace_id, process_id, source_key, title, file_name, format, kind, segments, inferred, warnings, byte_size, created_by, created_at) values
    (ws, pa, 'doc-2', 'Made-up SOP', 'sop.docx', 'docx', 'Word document', '[{"id":"doc-2:1","text":"Made up."}]', false, '[]', 10, e_u, t0 + interval '20 minutes'),
    (ws, pa, 'call-1', 'Made-up call', 'call.vtt', 'vtt', 'Meeting transcript', '[{"id":"call-1:1","text":"Made up."}]', false, '[]', 10, e_u, t0 + interval '1 minute');

  -- 1. Who may call it: signed-in people, never visitors.
  if not has_function_privilege('authenticated', 'public.process_list_facts(uuid, jsonb)', 'execute') then raise exception 'TEST FAIL 1a: signed-in people cannot call it'; end if;
  if has_function_privilege('anon', 'public.process_list_facts(uuid, jsonb)', 'execute') then raise exception 'TEST FAIL 1b: visitors can call it'; end if;
  passed := passed + 1;

  -- 2. One row a process of the workspace, the archived one left out as listProcesses leaves it out, in the order of
  -- the process's id; never a row of another workspace.
  perform set_config('request.jwt.claims', as_e, true);
  execute 'set local role authenticated';
  if (select array_agg(id) from public.process_list_facts(ws)) is distinct from (select array_agg(id order by id) from public.processes where workspace_id = ws and archived_at is null) then
    raise exception 'TEST FAIL 2a: the rows are %', (select array_agg(id) from public.process_list_facts(ws));
  end if;
  if exists (select 1 from public.process_list_facts(ws) where id = pe) then raise exception 'TEST FAIL 2b: the archived process is listed'; end if;
  if exists (select 1 from public.process_list_facts(ws2)) then raise exception 'TEST FAIL 2c: the editor reads another organization''s process'; end if;
  passed := passed + 1;

  -- 3. Every part, for every process, is what the store's own read gives, as PostgREST builds it.
  for rec in select id, facts from public.process_list_facts(ws) loop
    want := (select coalesce(json_agg(t), '[]')::jsonb from (select id, rev_no, state, edit_seq, model_hash, based_on, created_at, updated_at, approved_at, approved_by from public.process_model_revisions where process_id = rec.id order by rev_no desc) t);
    if rec.facts -> 'revisions' is distinct from want then raise exception 'TEST FAIL 3a (%): revisions % against %', rec.id, rec.facts -> 'revisions', want; end if;
    -- The current revision as the lists choose it: the first working one in that order, else the first approved one.
    cur := null; latest := null;
    for f in select jsonb_array_elements(want) loop
      if latest is null then latest := (f ->> 'id')::uuid; end if;
      if cur is null and f ->> 'state' = 'working' then cur := (f ->> 'id')::uuid; end if;
    end loop;
    if cur is null then select (x.f2 ->> 'id')::uuid into cur from jsonb_array_elements(want) x(f2) where x.f2 ->> 'state' = 'approved' limit 1; end if;
    want := (select model from public.process_model_revisions where id = cur);
    if rec.facts -> 'model' is distinct from coalesce(want, 'null'::jsonb) then raise exception 'TEST FAIL 3b (%): the current model', rec.id; end if;
    want := case when latest is distinct from cur then (select model from public.process_model_revisions where id = latest) end;
    if rec.facts -> 'latest_model' is distinct from coalesce(want, 'null'::jsonb) then raise exception 'TEST FAIL 3c (%): the latest model %', rec.id, rec.facts -> 'latest_model'; end if;
    -- Which revisions those are, and nothing left out when the browser holds nothing.
    if rec.facts -> 'model_revision' is distinct from coalesce(to_jsonb(cur), 'null'::jsonb)
       or rec.facts -> 'latest_revision' is distinct from coalesce(case when latest is distinct from cur then to_jsonb(latest) end, 'null'::jsonb) then
      raise exception 'TEST FAIL 3q (%): the revisions named % and %', rec.id, rec.facts -> 'model_revision', rec.facts -> 'latest_revision';
    end if;
    if rec.facts -> 'model_kept' <> 'false'::jsonb or rec.facts -> 'latest_kept' <> 'false'::jsonb then raise exception 'TEST FAIL 3r (%): a model left out unasked', rec.id; end if;
    want := (select coalesce(json_agg(t.state), '[]')::jsonb from (select derivation_key, state, sort_order from public.work_item_proposals where process_id = rec.id and derivation_key is not null order by sort_order) t);
    if rec.facts -> 'proposal_states' is distinct from want then raise exception 'TEST FAIL 3d (%): proposals % against %', rec.id, rec.facts -> 'proposal_states', want; end if;
    want := (select to_jsonb(t) from (select overrides from public.assessments where process_id = rec.id order by updated_at desc limit 1) t);
    if rec.facts -> 'assessment' is distinct from coalesce(want, 'null'::jsonb) then raise exception 'TEST FAIL 3e (%): the choices %', rec.id, rec.facts -> 'assessment'; end if;
    want := (select to_jsonb(t) from (select look, dismissed, version from public.process_source_looks where process_id = rec.id) t);
    if rec.facts -> 'look' is distinct from coalesce(want, 'null'::jsonb) then raise exception 'TEST FAIL 3f (%): the look', rec.id; end if;
    want := (select coalesce(json_agg(t), '[]')::jsonb from (select id, doc_type, section_key, section_title, author_id, body, created_at, edited_at, resolved_at, resolved_by from public.document_comments where process_id = rec.id order by created_at) t);
    if rec.facts -> 'comments' is distinct from want then raise exception 'TEST FAIL 3g (%): the comments', rec.id; end if;
    want := (select coalesce(json_agg(json_build_object('source_key', t.source_key, 'created_at', t.created_at)), '[]')::jsonb from (select source_key, created_at from public.process_sources where process_id = rec.id order by created_at) t);
    if rec.facts -> 'sources' is distinct from want then raise exception 'TEST FAIL 3h (%): the sources % against %', rec.id, rec.facts -> 'sources', want; end if;
  end loop;
  -- And what those reads hold here, so the comparisons above compared something.
  select facts into got from public.process_list_facts(ws) where id = pa;
  if got -> 'model' -> 'meta' ->> 'name' <> 'A3' or got -> 'latest_model' <> 'null'::jsonb then raise exception 'TEST FAIL 3i: A''s models %', got -> 'model'; end if;
  if got -> 'proposal_states' <> '["rejected","edited","selected"]'::jsonb then raise exception 'TEST FAIL 3j: A''s proposals %', got -> 'proposal_states'; end if;
  if got -> 'assessment' -> 'overrides' <> '[{"key":"new","value":2}]'::jsonb then raise exception 'TEST FAIL 3k: A''s choices %', got -> 'assessment'; end if;
  if jsonb_array_length(got -> 'comments') <> 2 or got -> 'comments' -> 0 ->> 'body' <> 'Made-up first comment' then raise exception 'TEST FAIL 3l: A''s comments'; end if;
  if got -> 'sources' -> 0 ->> 'source_key' <> 'call-1' then raise exception 'TEST FAIL 3m: A''s sources %', got -> 'sources'; end if;
  select facts into got from public.process_list_facts(ws) where id = pb;
  if got -> 'model' -> 'meta' ->> 'name' <> 'B1' or got -> 'latest_model' <> 'null'::jsonb or got -> 'look' <> 'null'::jsonb or got -> 'assessment' <> 'null'::jsonb then raise exception 'TEST FAIL 3n: B %', got; end if;
  select facts into got from public.process_list_facts(ws) where id = pc;
  if got -> 'model' <> 'null'::jsonb or got -> 'revisions' <> '[]'::jsonb or got -> 'first_edits' <> '[]'::jsonb then raise exception 'TEST FAIL 3o: C %', got; end if;
  select facts into got from public.process_list_facts(ws) where id = pd;
  if got -> 'model' <> 'null'::jsonb or got -> 'latest_model' -> 'meta' ->> 'name' <> 'D1' then raise exception 'TEST FAIL 3p: D %', got; end if;
  passed := passed + 1;

  -- 4. The Portfolio's first edits: for each kind, the edit effortOf finds in model_history's own answer (sorted by
  -- time, the order History lists them kept among edits at the same time).
  for rec in select id, facts from public.process_list_facts(ws) loop
    hist := public.model_history(rec.id) -> 'edits';
    want := '[]'::jsonb;
    foreach k in array kinds loop
      select jsonb_build_object('origin', e ->> 'origin', 'summary', e ->> 'summary', 'createdAt', e -> 'createdAt') into f
        from jsonb_array_elements(hist) with ordinality x(e, i)
       where case k when 'typical' then e ->> 'summary' like 'Started from a typical%'
                    when 'read' then e ->> 'origin' in ('extraction', 'import', 'diagram')
                    else e ->> 'origin' = 'user' end
       order by (e ->> 'createdAt')::timestamptz, i limit 1;
      if found then want := want || jsonb_build_array(f); end if;
    end loop;
    if rec.facts -> 'first_edits' is distinct from want then raise exception 'TEST FAIL 4a (%): first edits % against %', rec.id, rec.facts -> 'first_edits', want; end if;
  end loop;
  select facts -> 'first_edits' into got from public.process_list_facts(ws) where id = pa;
  if (select array_agg(e ->> 'summary' order by i) from jsonb_array_elements(got) with ordinality x(e, i)) <> array['Started from a typical AP invoice process, again', 'Made-up reading of the sources', 'Made-up first edit by a person'] then
    raise exception 'TEST FAIL 4b: A''s first edits %', got;
  end if;
  execute 'reset role';
  passed := passed + 1;

  -- 5. A viewer reads the same rows; an outsider reads none.
  perform set_config('request.jwt.claims', as_v, true);
  execute 'set local role authenticated';
  select count(*) into n from public.process_list_facts(ws);
  if n <> 4 then raise exception 'TEST FAIL 5a: the viewer reads % rows', n; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', as_o, true);
  execute 'set local role authenticated';
  select count(*) into n from public.process_list_facts(ws);
  if n <> 0 then raise exception 'TEST FAIL 5b: an outsider reads % rows', n; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 6. Asked in pages, as the store asks it (ordered by id, a range at a time), every row comes once.
  perform set_config('request.jwt.claims', as_e, true);
  execute 'set local role authenticated';
  if (select array_agg(id) from (select id from public.process_list_facts(ws) order by id offset 0 limit 2) a) || (select array_agg(id) from (select id from public.process_list_facts(ws) order by id offset 2 limit 2) b)
     is distinct from (select array_agg(id order by id) from public.process_list_facts(ws)) then raise exception 'TEST FAIL 6: pages missed or repeated a row'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 7. Models kept in the browser by their hash: a model is left out only when the browser names its revision with the
  -- same hash; with another hash, with no hash on the revision, or with nothing held, it is sent; nothing else changes.
  perform set_config('request.jwt.claims', as_e, true);
  execute 'set local role authenticated';
  -- B's approved model held with its hash: left out, and said so.
  select facts into got from public.process_list_facts(ws, jsonb_build_object(rb1, 'hb')) where id = pb;
  if got -> 'model' <> 'null'::jsonb or got -> 'model_kept' <> 'true'::jsonb or got ->> 'model_revision' <> rb1::text then raise exception 'TEST FAIL 7a: B held %', got; end if;
  -- Held with another hash (the model changed since): sent.
  select facts into got from public.process_list_facts(ws, jsonb_build_object(rb1, 'h-old')) where id = pb;
  if got -> 'model' -> 'meta' ->> 'name' is distinct from 'B1' or got -> 'model_kept' <> 'false'::jsonb then raise exception 'TEST FAIL 7b: B held with another hash %', got; end if;
  -- A's working draft has no hash: sent whatever the browser says, as is A's latest (the same revision).
  select facts into got from public.process_list_facts(ws, jsonb_build_object(ra3, 'h3', ra2, 'h2')) where id = pa;
  if got -> 'model' -> 'meta' ->> 'name' is distinct from 'A3' or got -> 'model_kept' <> 'false'::jsonb then raise exception 'TEST FAIL 7c: A''s draft with no hash %', got; end if;
  select facts into got from public.process_list_facts(ws, jsonb_build_object(ra3, null)) where id = pa;
  if got -> 'model' -> 'meta' ->> 'name' is distinct from 'A3' then raise exception 'TEST FAIL 7d: A''s draft held as null %', got; end if;
  -- D's latest model, the Portfolio's, held with its hash: left out, and said so; with no current model.
  select facts into got from public.process_list_facts(ws, jsonb_build_object(rd1, 'hd')) where id = pd;
  if got -> 'latest_model' <> 'null'::jsonb or got -> 'latest_kept' <> 'true'::jsonb or got ->> 'latest_revision' <> rd1::text or got -> 'model_revision' <> 'null'::jsonb then raise exception 'TEST FAIL 7e: D held %', got; end if;
  -- Held for another process's revision: nothing changes for this one.
  select facts into got from public.process_list_facts(ws, jsonb_build_object(rd1, 'hb')) where id = pb;
  if got -> 'model' -> 'meta' ->> 'name' is distinct from 'B1' then raise exception 'TEST FAIL 7f: B left out for another''s hash %', got; end if;
  -- Every hash held at once: every row is the same as with nothing held, but for the models left out; and null holds nothing.
  f := (select jsonb_object_agg(r.id, r.model_hash) from public.process_model_revisions r where r.workspace_id = ws and r.model_hash is not null);
  for rec in select a.id, a.facts as held, b.facts as plain from public.process_list_facts(ws, f) a join public.process_list_facts(ws) b using (id) loop
    if rec.held - 'model' - 'latest_model' - 'model_kept' - 'latest_kept' is distinct from rec.plain - 'model' - 'latest_model' - 'model_kept' - 'latest_kept' then
      raise exception 'TEST FAIL 7g (%): more than the models changed', rec.id;
    end if;
    if (rec.held -> 'model' = 'null'::jsonb) <> (rec.held -> 'model_kept' = 'true'::jsonb or rec.plain -> 'model' = 'null'::jsonb) then raise exception 'TEST FAIL 7h (%): model_kept says otherwise', rec.id; end if;
  end loop;
  if (select count(*) from public.process_list_facts(ws, f) where facts -> 'model_kept' = 'true'::jsonb or facts -> 'latest_kept' = 'true'::jsonb) <> 2 then raise exception 'TEST FAIL 7i: B and D are not the two left out'; end if;
  if (select jsonb_agg(facts order by id) from public.process_list_facts(ws, null)) is distinct from (select jsonb_agg(facts order by id) from public.process_list_facts(ws)) then raise exception 'TEST FAIL 7j: null holds something'; end if;
  execute 'reset role';
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
