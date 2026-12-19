-- A person asks to be deleted (the privacy page's promise; runbook claude/runbook-delete-a-person-12-dec.md): the owner
-- deletes their account in Supabase, which deletes the row in auth.users (as supabase_auth_admin there; here as
-- postgres, which the tests run as: the guard runs with its owner's rights either way). Made-up people and
-- text only. Rolls back; success ends with the error "ALL_TESTS_PASSED (7 groups)"; any other error names the check.
--
-- 0. A person named twice on one process (analyst and approver), who wrote or resolved comments on a document and
--    a board item, can be deleted; naming an outsider and changing a comment's author are still refused.
-- 1. The content of every workspace stays: only the person's own rows go (profile, memberships, settings, counters).
-- 2. Where shared content named them through a foreign key, it is cleared; no foreign key points nowhere.
-- 3. Where shared content keeps who without a foreign key (who made, approved or acted), the id matches no account
--    and no profile, so every screen and the download name them "Not recorded"; a version's kept name stays.
-- 4. The last admin of a workspace cannot be deleted: refused with the workspace named, and nothing is deleted.
-- 5. Once someone else is an admin there, the same deletion goes through.
-- 6. Deleting a workspace, or an organization, whose only admin is that person still works.
do $test$
declare
  dee uuid := gen_random_uuid();   -- the person who asks to be deleted
  eli uuid := gen_random_uuid();   -- a second admin of the first workspace
  fay uuid := gen_random_uuid();   -- an editor of the second workspace, later made admin there
  gus uuid := gen_random_uuid();   -- the only admin of the third workspace and its organization
  ws uuid; ws2 uuid; ws3 uuid; org3 uuid; p uuid; rev uuid; doc uuid; proj uuid; wi uuid;
  n int; m int; passed int := 0; r record; msg text;
  personal constant text[] := array['profiles', 'workspace_members', 'notification_settings', 'needs_digest_state', 'ai_call_starts', 'platform_owners'];
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (dee, 'dee-' || dee || '@example.test', now(), now()), (eli, 'eli-' || eli || '@example.test', now(), now()),
    (fay, 'fay-' || fay || '@example.test', now(), now()), (gus, 'gus-' || gus || '@example.test', now(), now());
  update public.profiles set display_name = 'Dee Made-up' where id = dee;
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', dee, 'role', 'authenticated')::text, true);
  ws := (public.create_organization('Made-up Delete Co', 'Made-up accounts payable') ->> 'workspaceId')::uuid;
  ws2 := (public.create_organization('Made-up Sole Admin Co', 'Made-up travel') ->> 'workspaceId')::uuid;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, eli, 'admin', true), (ws2, fay, 'editor', false);
  perform set_config('request.jwt.claims', json_build_object('sub', gus, 'role', 'authenticated')::text, true);
  ws3 := (public.create_organization('Made-up Gus Co', 'Made-up only Gus') ->> 'workspaceId')::uuid;
  select organization_id into org3 from public.workspaces where id = ws3;
  perform set_config('request.jwt.claims', json_build_object('sub', dee, 'role', 'authenticated')::text, true);

  -- Dee's work in the first workspace, in the tables that name a person.
  insert into public.processes (workspace_id, name, created_by, analyst_id, approver_id) values (ws, 'Made-up supplier invoices', dee, dee, dee) returning id into p;
  -- 0 (first half). Naming someone outside the workspace is still refused, on a new name and a changed one.
  begin update public.processes set architect_id = gus where id = p; raise exception 'FAILED 0: named an outsider';
  exception when check_violation then null; end;
  begin insert into public.processes (workspace_id, name, analyst_id) values (ws, 'Made-up outsider', gus); raise exception 'FAILED 0: named an outsider on a new process';
  exception when check_violation then null; end;
  insert into public.process_model_revisions (workspace_id, process_id, rev_no, state, created_by, approved_by, approved_at) values (ws, p, 1, 'approved', dee, dee, now()) returning id into rev;
  insert into public.document_looks (workspace_id, fingerprint, look, created_by) values (ws, repeat('a', 64), '{}', dee);
  insert into public.approved_versions (workspace_id, process_id, number, model_revision_id, model_hash, format, documents, fingerprints, look_fingerprint, approved_by, approved_by_name, approved_at)
    values (ws, p, 1, rev, 'made-up-hash', 1, '{"format": 1, "documents": {}}', '{}', repeat('a', 64), dee, 'Dee Made-up', now());
  insert into public.documents (workspace_id, process_id, doc_type, created_by) values (ws, p, 'pdd', dee) returning id into doc;
  insert into public.document_revisions (workspace_id, document_id, rev_no, template_version, created_by) values (ws, doc, 1, 'made-up', dee);
  insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, body, author_id) values (ws, p, 'pdd', 's1', 'Purpose', 'A made-up comment.', dee);
  insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, body, author_id, resolved_at, resolved_by)
    values (ws, p, 'pdd', 's2', 'Scope', 'A made-up comment Dee resolved.', eli, now(), dee);
  insert into public.workspace_ai_settings (workspace_id, provider, model, key_hint, updated_by) values (ws, 'openai', 'made-up-model', 'MADE', dee);
  update public.workspace_settings set keep_from_ai = true where workspace_id = ws;
  insert into public.process_source_looks (process_id, workspace_id) values (p, ws);
  insert into public.discovery_sessions (workspace_id, process_id) values (ws, p);
  insert into public.delivery_projects (workspace_id, name, created_by) values (ws, 'Made-up project', dee) returning id into proj;
  insert into public.delivery_work_items (workspace_id, project_id, title, created_by, owner_id) values (ws, proj, 'Made-up item', dee, dee) returning id into wi;
  insert into public.delivery_work_item_comments (workspace_id, work_item_id, body, author_id) values (ws, wi, 'A made-up note.', dee);
  insert into public.workspace_invites (workspace_id, email, role, invited_by) values (ws, 'hal@example.test', 'viewer', dee);
  insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label) values (ws, 'role_changed', dee, eli, 'Eli Made-up');
  insert into public.ai_usage (workspace_id, user_id, task, model, status, input_tokens, output_tokens) values (ws, dee, 'askProcess', 'made-up-model', 'ok', 10, 1);

  -- 0 (third half). A person cannot clear a comment's author themselves: the rule puts it back.
  perform set_config('request.jwt.claims', json_build_object('sub', eli, 'role', 'authenticated')::text, true);
  update public.document_comments set author_id = null where section_key = 's2';
  update public.delivery_work_item_comments set author_id = null where work_item_id = wi;
  select count(*) into n from public.document_comments where section_key = 's2' and author_id = eli;
  if n <> 1 then raise exception 'FAILED 0: a person cleared a comment''s author'; end if;
  select count(*) into n from public.delivery_work_item_comments where work_item_id = wi and author_id = dee;
  if n <> 1 then raise exception 'FAILED 0: a person cleared a board comment''s author'; end if;

  -- From here on nobody is signed in, as when the owner deletes an account in Supabase.
  perform set_config('request.jwt.claims', '', true);

  -- 4. Dee is the only admin of the second workspace: deleting the account is refused, naming it, and nothing goes.
  create temp table counts_before on commit drop as
    select format('%I.%I', schemaname, relname) t, relname,
      (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %I.%I', schemaname, relname), false, true, '')))[1]::text::int n
    from pg_stat_user_tables where schemaname in ('public', 'app_private');
  begin
    delete from auth.users where id = dee;
    raise exception 'FAILED 4: the last admin of a workspace was deleted';
  exception when check_violation then
    get stacked diagnostics msg = message_text;
    if msg not like 'LAST_ADMIN:%Made-up travel%' or msg like '%Made-up accounts payable%' then raise exception 'FAILED 4: wrong refusal: %', msg; end if;
  end;
  select count(*) into n from auth.users where id = dee;
  select count(*) into m from public.workspace_members where user_id = dee;
  if n <> 1 or m <> 2 then raise exception 'FAILED 4: something was deleted (% account, % memberships)', n, m; end if;
  passed := passed + 1;

  -- 5. Fay becomes an admin of the second workspace; the deletion then goes through.
  update public.workspace_members set role = 'admin' where workspace_id = ws2 and user_id = fay;
  delete from auth.users where id = dee;
  select count(*) into n from auth.users where id = dee;
  if n <> 0 then raise exception 'FAILED 5: the account is still there'; end if;
  select count(*) into n from public.workspace_members where workspace_id in (ws, ws2) and role = 'admin';
  if n <> 2 then raise exception 'FAILED 5: % admins left in the two workspaces, expected 2', n; end if;
  passed := passed + 1;

  -- 0 (second half). Dee was analyst and approver of the same process: the deletion above went through.
  select count(*) into n from public.processes where id = p;
  if n <> 1 then raise exception 'FAILED 0: the process went'; end if;
  passed := passed + 1;

  -- 1. Every table keeps its rows except the person's own.
  for r in select b.t, b.relname, b.n,
      (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', b.t), false, true, '')))[1]::text::int after
    from counts_before b loop
    -- The board item's own history records that its owner was cleared, by nobody signed in: one row more.
    if r.relname = 'delivery_work_item_events' and r.after = r.n + 1 then continue; end if;
    if r.after <> r.n and not (r.relname = any(personal)) then
      raise exception 'FAILED 1: % had % rows, now %', r.t, r.n, r.after;
    end if;
  end loop;
  select count(*) into n from public.delivery_work_item_events where work_item_id = wi and kind = 'changed' and field = 'owner' and actor_id is null and new_value is null;
  if n <> 1 then raise exception 'FAILED 1: the item''s history does not record the owner cleared'; end if;
  select count(*) into n from public.profiles where id = dee;
  select count(*) into m from public.workspace_members where user_id = dee;
  if n + m <> 0 then raise exception 'FAILED 1: the person''s own rows stayed (% profile, % memberships)', n, m; end if;
  select count(*) into n from public.processes where id = p;
  select count(*) into m from public.delivery_work_item_comments where work_item_id = wi;
  if n <> 1 or m <> 1 then raise exception 'FAILED 1: content went with the person'; end if;
  passed := passed + 1;

  -- 2. Every foreign key to the accounts that named Dee is cleared, and none points to an account that is not there.
  for r in
    select k.conrelid::regclass::text tbl, a.attname col
    from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
    where k.contype = 'f' and k.confrelid = 'auth.users'::regclass
  loop
    execute format('select count(*) from %s x where x.%I is not null and not exists (select 1 from auth.users u where u.id = x.%I)', r.tbl, r.col, r.col) into n;
    if n <> 0 then raise exception 'FAILED 2: %.% points to % accounts that are not there', r.tbl, r.col, n; end if;
  end loop;
  select count(*) into n from public.processes where id = p and analyst_id is null and approver_id is null;
  select count(*) into m from public.delivery_work_items where id = wi and owner_id is null;
  if n <> 1 or m <> 1 then raise exception 'FAILED 2: the names on the process or the item were not cleared'; end if;
  passed := passed + 1;

  -- 3. Who made, approved or acted stays as an id that is no one's: no account, no profile, no membership; the
  -- approved version keeps the name it was approved under.
  select count(*) into n from public.processes where id = p and created_by = dee;
  select count(*) into m from public.process_model_revisions where id = rev and approved_by = dee;
  if n <> 1 or m <> 1 then raise exception 'FAILED 3: who made or approved was changed'; end if;
  select count(*) into n from (select id from auth.users where id = dee union all select id from public.profiles where id = dee
                               union all select user_id from public.workspace_members where user_id = dee) x;
  if n <> 0 then raise exception 'FAILED 3: the id still matches % rows of people', n; end if;
  select count(*) into n from public.approved_versions where model_revision_id = rev and approved_by_name = 'Dee Made-up';
  if n <> 1 then raise exception 'FAILED 3: the approved version lost its kept name'; end if;
  passed := passed + 1;

  -- 6. Gus is the only admin of the third workspace: deleting the workspace, then the organization, still works,
  -- and only then the account.
  delete from public.workspaces where id = ws3;
  delete from public.organizations where id = org3;
  delete from auth.users where id = gus;
  select count(*) into n from auth.users where id = gus;
  if n <> 0 then raise exception 'FAILED 6: Gus''s account stayed'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
