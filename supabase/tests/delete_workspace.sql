-- Deleting a workspace or an organization on request (migration delete_workspace; runbook
-- claude/runbook-delete-a-workspace-13-dec.md). Made-up people and text only. Rolls back; success ends with the error
-- "ALL_TESTS_PASSED (8 groups)"; any other error names the failed check.
--
-- 1. A workspace whose document revision names the model revision it was built from can be deleted (before the
--    migration it was refused).
-- 2. A wrong name, or an id that is no workspace, is refused, and nothing is deleted.
-- 3. delete_workspace: no table holds a row of it, no row anywhere names it or its processes, boards or items, its AI
--    key left Vault; the organization's other workspace and the other organization are untouched; accounts and
--    profiles stay; the receipt counts what went and the people left with no workspace.
-- 4. delete_organization: the organization and its workspaces go, with the same checks; the other stays.
-- 5. None of the functions can be called by a visitor, a signed-in person or the server's own key.
-- 6. A signed-in admin cannot delete their workspace or organization (no rule allows it): nothing is deleted.
-- 7. The guards are unchanged: an approved version or an approved revision still cannot be deleted directly.
-- 8. A table that would keep a row of the workspace (one with no link to it) stops the deletion: nothing is deleted.

create function pg_temp.fill(ws uuid, who uuid, tag text) returns void language plpgsql as $f$
declare p uuid; rev uuid; rev2 uuid; doc uuid; proj uuid; wi uuid; sp uuid; req uuid; prop uuid; run uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  insert into public.processes (workspace_id, name, created_by, analyst_id) values (ws, 'Made-up process ' || tag, who, who) returning id into p;
  insert into public.process_sources (workspace_id, process_id, source_key, title, format, segments) values (ws, p, 'doc-1', 'Made-up SOP ' || tag, 'txt', '[{"text": "made-up"}]');
  insert into public.process_model_revisions (workspace_id, process_id, rev_no, state, created_by, approved_by, approved_at) values (ws, p, 1, 'approved', who, who, now()) returning id into rev;
  insert into public.process_model_revisions (workspace_id, process_id, rev_no, state, created_by, based_on) values (ws, p, 2, 'working', who, rev) returning id into rev2;
  insert into public.process_model_edits (workspace_id, process_id, revision_id, seq, patch, origin) values (ws, p, rev2, 1, '[]', 'user');
  insert into public.assessments (workspace_id, process_id, model_revision_id, model_hash, rules_version, result) values (ws, p, rev2, 'h', 'r1', '{}');
  insert into public.document_looks (workspace_id, fingerprint, look, created_by) values (ws, repeat('a', 64), '{}', who);
  insert into public.approved_versions (workspace_id, process_id, number, model_revision_id, model_hash, format, documents, fingerprints, look_fingerprint, approved_by, approved_by_name, approved_at)
    values (ws, p, 1, rev, 'made-up-hash', 1, '{"format": 1, "documents": {}}', '{}', repeat('a', 64), who, 'Made-up Approver', now());
  insert into public.documents (workspace_id, process_id, doc_type, created_by) values (ws, p, 'pdd', who) returning id into doc;
  -- The link that refused a deletion before the migration: a document revision naming its model revision.
  insert into public.document_revisions (workspace_id, document_id, rev_no, template_version, created_by, model_revision_id) values (ws, doc, 1, 'made-up', who, rev);
  insert into public.document_edits (workspace_id, process_id, doc_type, section_key, html, base_hash) values (ws, p, 'pdd', 's-1', '<p>Made-up.</p>', 'h1');
  insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, body, author_id) values (ws, p, 'pdd', 's1', 'Purpose', 'A made-up comment.', who);
  insert into public.test_case_edits (workspace_id, process_id, case_code, fields, base_hash) values (ws, p, 'FR-001.1', '{"expected": "Made-up"}', 'b');
  insert into public.requirements (workspace_id, process_id, code, requirement_type, statement, origin, derivation_key, state, user_edited, sort_order)
    values (ws, p, 'FR-001', 'functional', 'The made-up system does it.', 'derived', 'k1', 'active', false, 1) returning id into req;
  insert into public.work_item_proposals (workspace_id, process_id, batch_id, item_type, title) values (ws, p, gen_random_uuid(), 'story', 'Made-up story ' || tag) returning id into prop;
  insert into public.proposal_requirements (proposal_id, requirement_id, workspace_id) values (prop, req, ws);
  insert into public.process_source_looks (process_id, workspace_id) values (p, ws);
  insert into public.discovery_sessions (workspace_id, process_id) values (ws, p);
  insert into public.flow_diagrams (workspace_id, process_id, kind) values (ws, p, 'as_is');
  insert into public.delivery_projects (workspace_id, name, created_by) values (ws, 'Made-up board ' || tag, who) returning id into proj;
  insert into public.delivery_sprints (workspace_id, project_id, name) values (ws, proj, 'Sprint 1') returning id into sp;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, created_by, owner_id, origin_proposal_id, process_id, sprint_id)
    values (ws, proj, 'story', 'Made-up item ' || tag, who, who, prop, p, sp) returning id into wi;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, parent_id) values (ws, proj, 'task', 'Made-up task ' || tag, wi);
  update public.work_item_proposals set confirmed_work_item_id = wi, state = 'confirmed' where id = prop;
  insert into public.work_item_requirements (work_item_id, requirement_id, workspace_id) values (wi, req, ws);
  insert into public.delivery_work_item_comments (workspace_id, work_item_id, body, author_id) values (ws, wi, 'A made-up note.', who);
  insert into public.workspace_applications (workspace_id, name, aliases) values (ws, 'Made-up ERP ' || tag, array['MERP']);
  insert into public.workspace_invites (workspace_id, email, role, invited_by) values (ws, 'invited-' || tag || '@example.test', 'viewer', who);
  insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label) values (ws, 'role_changed', who, who, 'Made-up');
  insert into public.ai_usage (workspace_id, user_id, task, model, status, input_tokens, output_tokens) values (ws, who, 'askProcess', 'made-up-model', 'ok', 10, 1);
  insert into public.extraction_runs (kind, workspace_id, process_id, created_by, token_hash) values ('process', ws, p, who, encode(sha256(convert_to(tag, 'UTF8')), 'hex')) returning id into run;
  insert into public.extraction_run_parts (run_id, part, output) values (run, 'facts:rules-exceptions', '{}');
  insert into public.document_settings (workspace_id) values (ws) on conflict do nothing;
  insert into app_private.invite_sends (workspace_id, email) values (ws, 'invited-' || tag || '@example.test');
  insert into app_private.ai_call_starts (workspace_id, user_id) values (ws, who);
  insert into app_private.needs_digest_state (user_id, workspace_id) values (who, ws);
  perform set_config('request.jwt.claims', '', true);
end $f$;

-- Rows, in any table of ours or Vault, that name one of these ids anywhere (a link, a column, or inside JSON).
create function pg_temp.mentions(ids uuid[]) returns bigint language plpgsql as $f$
declare r record; c bigint; total bigint := 0;
begin
  for r in select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname in ('public', 'app_private', 'vault') loop
    execute format('select count(*) from %s x where (select bool_or(position(i::text in x::text) > 0) from unnest($1) i)', r.t) into c using ids;
    total := total + c;
  end loop;
  return total;
end $f$;

-- Row counts of every table, as text, for the "untouched" checks.
create function pg_temp.counts(ws uuid) returns jsonb language plpgsql as $f$
declare r record; c bigint; out jsonb := '{}';
begin
  for r in select format('%I.%I', c2.table_schema, c2.table_name) t from information_schema.columns c2
           join information_schema.tables x on x.table_schema = c2.table_schema and x.table_name = c2.table_name and x.table_type = 'BASE TABLE'
           where c2.column_name = 'workspace_id' and c2.table_schema in ('public', 'app_private') loop
    execute format('select count(*) from %s where workspace_id = $1', r.t) into c using ws;
    out := out || jsonb_build_object(r.t, c);
  end loop;
  return out;
end $f$;

do $test$
declare
  ann uuid := gen_random_uuid();   -- admin of the leaving organization's two workspaces, also an editor elsewhere
  cat uuid := gen_random_uuid();   -- a member of the first workspace only
  bob uuid := gen_random_uuid();   -- admin of the organization that stays
  w1 uuid; w2 uuid; w3 uuid; o1 uuid; o3 uuid; ids uuid[]; receipt jsonb; before3 jsonb; before2 jsonb;
  n bigint; passed int := 0; msg text; av uuid; key1 text := 'made-up-key-one-' || replace(gen_random_uuid()::text, '-', '');
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (ann, 'ann-' || ann || '@example.test', now(), now()), (cat, 'cat-' || cat || '@example.test', now(), now()), (bob, 'bob-' || bob || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', ann, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  w1 := (public.create_organization('Made-up Leaving Co', 'Made-up finance') ->> 'workspaceId')::uuid;
  execute 'reset role';
  select organization_id into o1 from public.workspaces where id = w1;
  insert into public.workspaces (organization_id, name) values (o1, 'Made-up payroll') returning id into w2;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (w2, ann, 'admin', true), (w1, cat, 'viewer', false);
  perform set_config('request.jwt.claims', json_build_object('sub', bob, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  w3 := (public.create_organization('Made-up Staying Co', 'Made-up staying') ->> 'workspaceId')::uuid;
  execute 'reset role';
  select organization_id into o3 from public.workspaces where id = w3;
  insert into public.workspace_members (workspace_id, user_id, role) values (w3, ann, 'editor');
  perform set_config('request.jwt.claims', json_build_object('sub', ann, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_workspace_ai(w1, 'openai', 'gpt-5.5', null, key1);
  execute 'reset role';
  perform pg_temp.fill(w1, ann, 'one'); perform pg_temp.fill(w2, ann, 'two'); perform pg_temp.fill(w3, bob, 'three');
  ids := array(select id from public.processes where workspace_id = w1 union select id from public.delivery_projects where workspace_id = w1
               union select id from public.delivery_work_items where workspace_id = w1 union select w1);
  if pg_temp.mentions(ids) < 40 then raise exception 'FAILED 0: the fill did not reach every table (% rows)', pg_temp.mentions(ids); end if;
  before2 := pg_temp.counts(w2); before3 := pg_temp.counts(w3);
  -- The weekday email's progress row, where digest_resume is applied, names the workspace in each of its places.
  if to_regclass('app_private.needs_digest_run') is not null then
    delete from app_private.needs_digest_run; -- the single row a live database keeps (21 December 2026); undone with the test
    execute 'insert into app_private.needs_digest_run (day, last_finished, finished, partial_workspace, partial_people) values (current_date, $1, array[$1, $2], $1, array[$3])' using w1, w3, ann;
  end if;

  -- 6. A signed-in admin cannot delete their own workspace or organization: no rule allows it.
  perform set_config('request.jwt.claims', json_build_object('sub', ann, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.workspaces where id = w1;
  delete from public.organizations where id = o1;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  select count(*) into n from public.workspaces where id = w1;
  if n <> 1 then raise exception 'FAILED 6: a signed-in admin deleted the workspace'; end if;
  passed := passed + 1;

  -- 5. Only postgres may call them.
  if has_function_privilege('authenticated', 'app_private.delete_workspace(uuid, text)', 'execute')
     or has_function_privilege('anon', 'app_private.delete_workspace(uuid, text)', 'execute')
     or has_function_privilege('service_role', 'app_private.delete_workspace(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'app_private.delete_organization(uuid, text)', 'execute')
     or has_function_privilege('service_role', 'app_private.delete_organization(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'app_private.delete_workspaces(uuid[])', 'execute') then
    raise exception 'FAILED 5: someone other than postgres may delete a workspace';
  end if;
  passed := passed + 1;

  -- 2. A wrong name, or no such workspace: refused, nothing deleted.
  begin
    perform app_private.delete_workspace(w1, 'Made-up payroll');
    raise exception 'FAILED 2: deleted with another workspace''s name';
  exception when raise_exception then
    get stacked diagnostics msg = message_text;
    if msg not like 'NAME_MISMATCH:%"Made-up finance"%"Made-up Leaving Co"%' then raise exception 'FAILED 2: wrong refusal: %', msg; end if;
  end;
  begin
    perform app_private.delete_workspace(gen_random_uuid(), 'Made-up finance');
    raise exception 'FAILED 2: deleted a workspace that does not exist';
  exception when raise_exception then
    get stacked diagnostics msg = message_text;
    if msg not like 'NOT_FOUND:%' then raise exception 'FAILED 2: wrong refusal: %', msg; end if;
  end;
  begin
    perform app_private.delete_organization(o1, 'Made-up Leaving');
    raise exception 'FAILED 2: deleted an organization with a wrong name';
  exception when raise_exception then
    get stacked diagnostics msg = message_text;
    if msg not like 'NAME_MISMATCH:%' then raise exception 'FAILED 2: wrong refusal: %', msg; end if;
  end;
  select count(*) into n from public.workspaces where organization_id = o1;
  if n <> 2 then raise exception 'FAILED 2: something was deleted'; end if;
  passed := passed + 1;

  -- 1 and 3. The first workspace, with a document revision naming its model revision, deletes whole.
  receipt := app_private.delete_workspace(w1, '  Made-up finance ');
  if pg_temp.mentions(ids) <> 0 then raise exception 'FAILED 3: % rows still name the deleted workspace or its content', pg_temp.mentions(ids); end if;
  if to_regclass('app_private.needs_digest_run') is not null then
    execute 'select count(*) from app_private.needs_digest_run where last_finished is null and finished = array[$1] and partial_workspace is null and partial_people = ''{}''' into n using w3;
    if n <> 1 then raise exception 'FAILED 3: the weekday email''s progress row was not brought up to date'; end if;
  end if;
  select count(*) into n from vault.decrypted_secrets where decrypted_secret = key1;
  if n <> 0 then raise exception 'FAILED 3: its AI key is still in Vault'; end if;
  if pg_temp.counts(w2) <> before2 or pg_temp.counts(w3) <> before3 then raise exception 'FAILED 3: another workspace changed'; end if;
  select count(*) into n from auth.users where id in (ann, cat, bob);
  if n <> 3 then raise exception 'FAILED 3: an account went'; end if;
  select count(*) into n from public.profiles where id in (ann, cat, bob);
  if n <> 3 then raise exception 'FAILED 3: a profile went'; end if;
  if receipt ->> 'name' <> 'Made-up finance' or receipt ->> 'organization' <> 'Made-up Leaving Co' or (receipt ->> 'workspacesLeftInOrganization')::int <> 1
     or (receipt -> 'workspaces' -> w1::text ->> 'processes')::int <> 1 or (receipt -> 'workspaces' -> w1::text ->> 'workItems')::int <> 2
     or (receipt -> 'workspaces' -> w1::text ->> 'members')::int <> 2 or (receipt -> 'workspaces' -> w1::text ->> 'aiKey')::boolean is not true
     or (receipt ->> 'peopleLeftWithNoWorkspace')::int <> 1 then
    raise exception 'FAILED 3: the receipt is wrong: %', receipt;
  end if;
  passed := passed + 2;

  -- 4. The organization, with its other workspace.
  ids := array(select id from public.processes where workspace_id = w2 union select id from public.delivery_projects where workspace_id = w2 union select w2 union select o1);
  receipt := app_private.delete_organization(o1, 'Made-up Leaving Co');
  if pg_temp.mentions(ids) <> 0 then raise exception 'FAILED 4: % rows still name the deleted organization or its content', pg_temp.mentions(ids); end if;
  select count(*) into n from public.organizations where id = o1;
  if n <> 0 then raise exception 'FAILED 4: the organization is still there'; end if;
  if pg_temp.counts(w3) <> before3 or not exists (select 1 from public.organizations where id = o3) then raise exception 'FAILED 4: the other organization changed'; end if;
  if (receipt ->> 'workspaceCount')::int <> 1 or (receipt ->> 'peopleLeftWithNoWorkspace')::int <> 0 then raise exception 'FAILED 4: the receipt is wrong: %', receipt; end if;
  passed := passed + 1;

  -- 7. The guards still refuse a direct delete.
  select id into av from public.approved_versions where workspace_id = w3 limit 1;
  begin delete from public.approved_versions where id = av; raise exception 'FAILED 7: an approved version was deleted';
  exception when object_not_in_prerequisite_state then null; end;
  begin delete from public.process_model_revisions where workspace_id = w3 and state = 'approved'; raise exception 'FAILED 7: an approved revision was deleted';
  exception when object_not_in_prerequisite_state then null; end;
  passed := passed + 1;

  -- 8. A table holding a row of the workspace with no link to it: the deletion stops, and nothing goes.
  create table app_private.made_up_leftover (workspace_id uuid);
  insert into app_private.made_up_leftover values (w3);
  begin
    perform app_private.delete_workspace(w3, 'Made-up staying');
    raise exception 'FAILED 8: deleted with a row left behind';
  exception when raise_exception then
    get stacked diagnostics msg = message_text;
    if msg not like 'LEFT_BEHIND: app_private.made_up_leftover still holds 1 rows%' then raise exception 'FAILED 8: wrong refusal: %', msg; end if;
  end;
  if pg_temp.counts(w3) - 'app_private.made_up_leftover' <> before3 then raise exception 'FAILED 8: something of the workspace was deleted'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
