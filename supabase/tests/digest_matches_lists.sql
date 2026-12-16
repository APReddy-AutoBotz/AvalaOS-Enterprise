-- The weekday email's input holds, for every process, what My work and the Processes page read for it (overnight
-- plan of 16 December 2026, third chat, block 3; migration digest_status_as_lists). Rolls back: success ends with
-- the error "ALL_TESTS_PASSED (4 groups)"; any other error names the failed check. All names are made up.
--
-- What the lists read, as journey/processFacts.ts reads it through the store:
--   status: none without a revision; with a kept version, "changed" when version_states says the process changed,
--           else "approved"; without one, revisionStatus (approved with a working draft that has edits: changed);
--   proposalsWaiting: proposals with a derivation key that are proposed or selected (the store reads "edited" as
--           proposed); openQuestions: the current model's open questions; comments: the open ones.
-- The needs worked out from these facts are the same function on both sides (domain/work/home.ts), proved in
-- domain/work/myWorkEmail.test.ts.

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_owner() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function pg_temp.approve_revision(target uuid, seq bigint) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'reset role';
  r := app_private.approve_revision(target, seq);
  execute 'set local role authenticated';
  return r;
end $$;
create function pg_temp.seen(target uuid) returns bigint language sql as $$
  select s.changes_seen from public.version_states((select workspace_id from public.processes where id = target), target) s
$$;
create function pg_temp.kept() returns jsonb language sql as $$
  select jsonb_build_object('format', 1, 'testPack', null, 'documents', jsonb_build_object('pdd', jsonb_build_object(
    'type', 'pdd', 'title', 'Process definition', 'subtitle', 'Made-up', 'control', '[]'::jsonb, 'openItems', '[]'::jsonb,
    'sections', jsonb_build_array(jsonb_build_object('id', 's-1', 'number', '1', 'title', 'Made-up section', 'level', 1, 'blocks', '[]'::jsonb)))))
$$;
create function pg_temp.prints() returns jsonb language sql as $$ select '{"pdd": [{"id": "s-1", "title": "Made-up section", "fp": "x"}]}'::jsonb $$;
create function pg_temp.look() returns jsonb language sql as $$
  select jsonb_build_object('organisation', 'Made-up', 'font', 'Calibri', 'accent', '002C4B', 'logo', null, 'template', null)
$$;
-- A draft with one step and one open question, saved by the person signed in; its revision.
create function pg_temp.drafted(p uuid) returns uuid language plpgsql as $$
declare rev uuid;
begin
  rev := (public.model_start_draft(p) ->> 'revisionId')::uuid;
  perform public.model_save_patch(rev, (select edit_seq from public.process_model_revisions where id = rev), jsonb_build_array(
    '{"op": "add", "path": "/steps/0", "value": {"id": "s-1", "name": "Made-up receive", "description": "", "roleIds": [], "systemIds": [], "taskType": "receive", "inputs": [], "outputs": [], "ruleIds": [], "exceptionIds": [], "status": "user-confirmed", "sources": []}}'::jsonb,
    '{"op": "add", "path": "/openQuestions/0", "value": {"id": "q-1", "question": "Made-up: who receives it?", "target": {"kind": "step", "id": "s-1"}, "status": "open", "sources": []}}'::jsonb), 'user', 'Made-up start');
  return rev;
end $$;
-- Version N of a process from its working draft, by the person signed in.
create function pg_temp.version(p uuid, n int) returns void language plpgsql as $$
declare rev uuid; seq bigint;
begin
  select id, edit_seq into rev, seq from public.process_model_revisions where process_id = p and state = 'working';
  perform public.approve_version(p, rev, seq, n - 1, pg_temp.seen(p), case when n = 1 then null else 'Made-up: a reason in words' end,
    pg_temp.kept(), pg_temp.prints(), pg_temp.look(), null, '{}');
end $$;
create function pg_temp.rename(p uuid) returns void language plpgsql as $$
declare rev uuid;
begin
  rev := (public.model_start_draft(p) ->> 'revisionId')::uuid;
  perform public.model_save_patch(rev, (select edit_seq from public.process_model_revisions where id = rev),
    '[{"op": "replace", "path": "/steps/0/name", "value": "Made-up receive, renamed"}]'::jsonb, 'user', 'Made-up rename');
end $$;
-- What the lists read for one process, as journey/processFacts.ts does.
create function pg_temp.listed(ws uuid, p uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'status', case
      when not exists (select 1 from public.process_model_revisions r where r.process_id = p) then 'none'
      when s.latest_number is not null then case when s.process_changed then 'changed' else 'approved' end
      when exists (select 1 from public.process_model_revisions r where r.process_id = p and r.state = 'approved')
       and exists (select 1 from public.process_model_revisions r where r.process_id = p and r.state = 'working' and r.edit_seq > 0) then 'changed'
      when exists (select 1 from public.process_model_revisions r where r.process_id = p and r.state = 'approved') then 'approved'
      else 'draft' end,
    'proposalsWaiting', (select count(*) from public.work_item_proposals x where x.process_id = p and x.derivation_key is not null
      and (case when x.state = 'edited' then 'proposed' else x.state end) in ('proposed', 'selected')),
    'openQuestions', coalesce((select jsonb_array_length(jsonb_path_query_array(r.model, '$.openQuestions[*] ? (@.status == "open")'))
      from public.process_model_revisions r where r.process_id = p order by (r.state = 'working') desc, (r.state = 'approved') desc, r.rev_no desc limit 1), 0))
  from public.version_states(ws, p) s
$$;
grant execute on function pg_temp.as_user(uuid), pg_temp.as_owner(), pg_temp.approve_revision(uuid, bigint), pg_temp.seen(uuid),
  pg_temp.kept(), pg_temp.prints(), pg_temp.look(), pg_temp.drafted(uuid), pg_temp.version(uuid, int), pg_temp.rename(uuid),
  pg_temp.listed(uuid, uuid) to authenticated;

do $test$
declare
  approver uuid := gen_random_uuid(); analyst uuid := gen_random_uuid(); architect uuid := gen_random_uuid(); viewer uuid := gen_random_uuid();
  ws uuid; p uuid; name text; rev uuid; seq bigint; whole jsonb; part jsonb; row_ jsonb; listed jsonb; passed int := 0;
  names text[] := array['none', 'draft', 'v1', 'v1 record edited', 'v1 draft started only', 'v1 section edited', 'v1 test case edited',
    'v1 follows only', 'approved before copies', 'approved before copies, section edited', 'v2', 'v2 section edited', 'archived'];
  ids jsonb := '{}';
  expected jsonb := '{"none": "none", "draft": "draft", "v1": "approved", "v1 record edited": "changed", "v1 draft started only": "approved",
    "v1 section edited": "changed", "v1 test case edited": "changed", "v1 follows only": "approved", "approved before copies": "approved",
    "approved before copies, section edited": "approved", "v2": "approved", "v2 section edited": "changed"}';
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (approver, 'a-' || approver || '@example.test', now(), now()), (analyst, 'b-' || analyst || '@example.test', now(), now()),
    (architect, 'c-' || architect || '@example.test', now(), now()), (viewer, 'd-' || viewer || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform pg_temp.as_user(approver);
  ws := (public.create_organization('Made-up lists', 'Made-up AP') ->> 'workspaceId')::uuid;
  perform pg_temp.as_owner();
  update public.workspace_members set can_approve = true where workspace_id = ws and user_id = approver;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve, job) values
    (ws, analyst, 'editor', false, 'business_analyst'), (ws, architect, 'editor', false, 'solution_architect'), (ws, viewer, 'viewer', false, null);

  foreach name in array names loop
    perform pg_temp.as_owner();
    insert into public.processes (workspace_id, name, analyst_id, approver_id) values (ws, 'Made-up ' || name, analyst, case when name like 'v%' then approver end) returning id into p;
    ids := ids || jsonb_build_object(name, p);
    perform pg_temp.as_user(analyst);
    if name = 'none' then continue; end if;
    rev := pg_temp.drafted(p);
    if name in ('draft', 'archived') then
      if name = 'archived' then perform pg_temp.as_owner(); update public.processes set archived_at = now() where id = p; end if;
      continue;
    end if;
    perform pg_temp.as_user(approver);
    if name like 'approved before copies%' then
      select edit_seq into seq from public.process_model_revisions where id = rev;
      perform pg_temp.approve_revision(rev, seq);
    else
      perform pg_temp.version(p, 1);
    end if;
    if name like 'v2%' then
      perform pg_temp.as_user(analyst); perform pg_temp.rename(p);
      perform pg_temp.as_user(approver); perform pg_temp.version(p, 2);
    end if;
    perform pg_temp.as_user(analyst);
    if name = 'v1 record edited' then perform pg_temp.rename(p);
    elsif name = 'v1 draft started only' then perform public.model_start_draft(p);
    elsif name like '%section edited' then
      insert into public.document_edits (workspace_id, process_id, doc_type, section_key, html, base_hash) values (ws, p, 'pdd', 's-2-1', '<p>Made-up words.</p>', 'made-up');
    elsif name = 'v1 test case edited' then
      insert into public.test_case_edits (workspace_id, process_id, case_code, fields, set_aside) values (ws, p, 'FR-001.1', '{"title": "Made-up"}', false);
    elsif name = 'v1 follows only' then
      perform pg_temp.as_owner();
      insert into public.draft_changes (workspace_id, process_id, kind, change, origin, items) values (ws, p, 'requirement', 'changed', 'follows', '["FR-001"]');
    end if;
  end loop;

  -- Proposals in every state, and comments open and resolved, on the draft.
  perform pg_temp.as_owner();
  p := (ids ->> 'draft')::uuid;
  insert into public.work_item_proposals (workspace_id, process_id, batch_id, item_type, title, derivation_key, state) values
    (ws, p, gen_random_uuid(), 'story', 'Made-up proposed', 'k1', 'proposed'), (ws, p, gen_random_uuid(), 'story', 'Made-up edited', 'k2', 'edited'),
    (ws, p, gen_random_uuid(), 'story', 'Made-up selected', 'k3', 'selected'), (ws, p, gen_random_uuid(), 'story', 'Made-up rejected', 'k4', 'rejected'),
    (ws, p, gen_random_uuid(), 'story', 'Made-up confirmed', 'k5', 'confirmed'), (ws, p, gen_random_uuid(), 'story', 'Made-up without a key', null, 'proposed');
  insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, author_id, body, resolved_at, resolved_by) values
    (ws, p, 'pdd', 's-1', 'Made-up section', viewer, 'Made-up open', null, null),
    (ws, p, 'pdd', 's-1', 'Made-up section', viewer, 'Made-up resolved', now(), analyst),
    (ws, (ids ->> 'archived')::uuid, 'pdd', 's-1', 'Made-up section', viewer, 'Made-up on an archived process', null, null);

  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  whole := public.needs_digest_input();
  part := public.needs_digest_input_for(ws);

  -- 1. Every process in use is in both reads, the archived one in neither, as the lists hold them.
  if jsonb_array_length(part -> 'processes') <> array_length(names, 1) - 1 then
    raise exception 'FAILED 1a: % processes in the email''s input, not %', jsonb_array_length(part -> 'processes'), array_length(names, 1) - 1; end if;
  if exists (select 1 from jsonb_array_elements(whole -> 'processes') x where x ->> 'id' = ids ->> 'archived') then
    raise exception 'FAILED 1b: the archived process is in the email''s input'; end if;
  passed := passed + 1;

  -- 2. Each process's status, proposals waiting and open questions are what the lists read, in both reads.
  for row_ in select x from jsonb_array_elements(part -> 'processes') x loop
    name := (select key from jsonb_each_text(ids) where value = row_ ->> 'id');
    perform pg_temp.as_user(approver);
    listed := pg_temp.listed(ws, (row_ ->> 'id')::uuid);
    perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
    perform pg_temp.as_owner();
    if listed ->> 'status' <> expected ->> name then raise exception 'FAILED 2a: the lists read "%" for "%", the test expects "%"', listed ->> 'status', name, expected ->> name; end if;
    if row_ ->> 'status' <> listed ->> 'status' then raise exception 'FAILED 2b: the email''s input says "%" for "%", the lists "%"', row_ ->> 'status', name, listed ->> 'status'; end if;
    if (row_ -> 'proposalsWaiting')::int <> (listed -> 'proposalsWaiting')::int then raise exception 'FAILED 2c: % proposals waiting on "%" in the email''s input, % in the lists', row_ -> 'proposalsWaiting', name, listed -> 'proposalsWaiting'; end if;
    if (row_ -> 'openQuestions')::int <> (listed -> 'openQuestions')::int then raise exception 'FAILED 2d: % open questions on "%" in the email''s input, % in the lists', row_ -> 'openQuestions', name, listed -> 'openQuestions'; end if;
    if not exists (select 1 from jsonb_array_elements(whole -> 'processes') x where x ->> 'id' = row_ ->> 'id' and x ->> 'status' = row_ ->> 'status') then
      raise exception 'FAILED 2e: the whole read''s status for "%" differs from the workspace''s read', name; end if;
  end loop;
  if (select (x -> 'proposalsWaiting')::int from jsonb_array_elements(part -> 'processes') x where x ->> 'id' = ids ->> 'draft') <> 3 then
    raise exception 'FAILED 2f: the draft''s proposals waiting are not 3'; end if;
  passed := passed + 1;

  -- 3. The comments: the open one on a process in use, not the resolved one nor the archived process's.
  if (select jsonb_agg(x ->> 'processId') from jsonb_array_elements(part -> 'comments') x) <> jsonb_build_array(ids ->> 'draft') then
    raise exception 'FAILED 3: the email''s comments are %', part -> 'comments'; end if;
  passed := passed + 1;

  -- 4. The people with their access, job and right to approve, as the lists ask them (dutyOf).
  if (select count(*) from jsonb_array_elements(part -> 'people') x where x ->> 'workspaceId' = ws::text) <> 4
     or not exists (select 1 from jsonb_array_elements(part -> 'people') x where x ->> 'userId' = analyst::text and x ->> 'access' = 'editor' and x ->> 'job' = 'business_analyst' and x ->> 'canApprove' = 'false')
     or not exists (select 1 from jsonb_array_elements(part -> 'people') x where x ->> 'userId' = approver::text and x ->> 'access' = 'admin' and x ->> 'canApprove' = 'true') then
    raise exception 'FAILED 4: the people are %', part -> 'people'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
