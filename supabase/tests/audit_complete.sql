-- Behaviour checks for the audit trail, complete (migration audit_complete): every change saved in Settings writes one
-- line, as the screens save it (the tables and functions journey/store/supabaseStore.ts calls, as a signed-in person),
-- naming who; a save that changes nothing writes nothing; no line holds a key, its hint or an endpoint; a workspace
-- deleted with its settings deletes cleanly. Rolls back; success ends with the error "ALL_TESTS_PASSED (8 groups)";
-- any other error names the failed check. Made-up people and organizations only.

do $test$
declare
  admin_u uuid := gen_random_uuid();
  editor_u uuid := gen_random_uuid();
  viewer_u uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  ws uuid; ws2 uuid; org uuid; app uuid; n int; passed int := 0; ok boolean; r record; lines text;
  key1 text := 'sk-made-up-' || replace(gen_random_uuid()::text, '-', '');
  key2 text := 'sk-made-up-' || replace(gen_random_uuid()::text, '-', '');
  log jsonb;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at, raw_user_meta_data) values
    (admin_u, 'a-' || admin_u || '@example.test', now(), now(), '{"full_name": "Asha Made-up"}'),
    (editor_u, 'e-' || editor_u || '@example.test', now(), now(), '{"full_name": "Ravi Made-up"}'),
    (viewer_u, 'v-' || viewer_u || '@example.test', now(), now(), '{"full_name": "Vera Made-up"}'),
    (outsider, 'x-' || outsider || '@example.test', now(), now(), '{"full_name": "Xavier Made-up"}');
  delete from app_private.platform_owners;
  insert into app_private.platform_owners (user_id) values (admin_u);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Audit made-up company', 'First made-up workspace') ->> 'workspaceId')::uuid;
  execute 'reset role';
  select organization_id into strict org from public.workspaces where id = ws;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws2 := public.create_workspace(org, 'Second made-up workspace');
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values
    (ws, editor_u, 'editor', false), (ws, viewer_u, 'viewer', false);
  delete from public.workspace_audit where workspace_id in (ws, ws2);

  -- 1. Applications, by an editor: added, changed (renamed), a save that changes nothing seen, removed.
  perform set_config('request.jwt.claims', json_build_object('sub', editor_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.workspace_applications (workspace_id, name) values (ws, 'Made-up ERP') returning id into app;
  update public.workspace_applications set name = 'Made-up ERP Cloud' where id = app;
  update public.workspace_applications set updated_at = now() where id = app;
  delete from public.workspace_applications where id = app;
  execute 'reset role';
  select string_agg(kind || '|' || subject_label || '|' || detail || '|' || (actor = editor_u), ';' order by at, id) into lines
    from public.workspace_audit where workspace_id = ws;
  if lines is distinct from 'application_added|Made-up ERP||true;application_changed|Made-up ERP Cloud|Made-up ERP|true;application_removed|Made-up ERP Cloud||true' then
    raise exception 'FAILED 1: the applications'' lines are %', lines;
  end if;
  passed := passed + 1;

  -- 2. A viewer's refused change writes nothing; so does an outsider's.
  delete from public.workspace_audit where workspace_id = ws;
  perform set_config('request.jwt.claims', json_build_object('sub', viewer_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin insert into public.workspace_applications (workspace_id, name) values (ws, 'Refused'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED 2a: a viewer added an application'; end if;
  ok := false;
  begin perform public.set_workspace_ai(ws, 'openai', 'gpt-5.5', null, key1); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED 2b: a viewer set the AI provider'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  ok := false;
  begin insert into public.workspace_settings (workspace_id, assessment, updated_by) values (ws, '{"fteHours": 1}', outsider); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAILED 2c: an outsider saved settings'; end if;
  execute 'reset role';
  select count(*) into n from public.workspace_audit where workspace_id = ws;
  if n <> 0 then raise exception 'FAILED 2d: refused changes wrote % lines', n; end if;
  passed := passed + 1;

  -- 3. The assessment settings and "Keep from AI" (one row), by an admin: each change once; a save of the same, nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.workspace_settings (workspace_id, assessment, updated_by) values (ws, '{"fteHours": 1600}', admin_u)
    on conflict (workspace_id) do update set assessment = excluded.assessment, updated_by = excluded.updated_by, updated_at = now();
  insert into public.workspace_settings (workspace_id, assessment, updated_by) values (ws, '{"fteHours": 1600}', admin_u)
    on conflict (workspace_id) do update set assessment = excluded.assessment, updated_by = excluded.updated_by, updated_at = now();
  update public.workspace_settings set keep_from_ai = true, updated_by = admin_u, updated_at = now() where workspace_id = ws;
  update public.workspace_settings set keep_from_ai = true, updated_by = admin_u, updated_at = now() where workspace_id = ws;
  update public.workspace_settings set keep_from_ai = false, updated_by = admin_u, updated_at = now() where workspace_id = ws;
  -- 4's first step in the same session: how documents look, twice the same.
  insert into public.document_settings (workspace_id, settings, updated_by) values (ws, '{"branding": {"accent": "#123456"}}', admin_u)
    on conflict (workspace_id) do update set settings = excluded.settings, updated_by = excluded.updated_by, updated_at = now();
  insert into public.document_settings (workspace_id, settings, updated_by) values (ws, '{"branding": {"accent": "#123456"}}', admin_u)
    on conflict (workspace_id) do update set settings = excluded.settings, updated_by = excluded.updated_by, updated_at = now();
  execute 'reset role';
  select string_agg(kind || '|' || (actor = admin_u), ';' order by at, id) into lines from public.workspace_audit where workspace_id = ws;
  if lines is distinct from 'assessment_changed|true;keep_from_ai_on|true;keep_from_ai_off|true;documents_changed|true' then
    raise exception 'FAILED 3: the settings'' lines are %', lines;
  end if;
  passed := passed + 1;

  -- 4. The AI provider: a new key; a model change with the same key; journey-ai's notes of use and of a test (the
  --    server's own writes) write nothing; removed. No line holds a key, its hint or the endpoint.
  delete from public.workspace_audit where workspace_id = ws;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_workspace_ai(ws, 'openai', 'gpt-5.5', null, key1);
  perform public.set_workspace_ai(ws, 'openai', 'gpt-4.1', null, null);
  perform public.set_workspace_ai(ws, 'azure_openai', 'made-up-deployment', 'https://made-up.openai.azure.com', key2);
  execute 'reset role';
  update public.workspace_ai_settings set last_used_at = now(), last_tested_at = now(), last_test_ok = true where workspace_id = ws;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.clear_workspace_ai(ws);
  execute 'reset role';
  select string_agg(kind || '|' || subject_label || '|' || detail, ';' order by at, id) into lines from public.workspace_audit where workspace_id = ws;
  if lines is distinct from 'ai_set|OpenAI|model gpt-5.5, with a new key;ai_set|OpenAI|model gpt-4.1;ai_set|Azure OpenAI|model made-up-deployment, with a new key;ai_cleared||' then
    raise exception 'FAILED 4a: the AI lines are %', lines;
  end if;
  if lines like '%' || right(key1, 4) || '%' or lines like '%' || right(key2, 4) || '%' or lines like '%sk-%' or lines like '%made-up.openai%' then
    raise exception 'FAILED 4b: a line holds a key, its hint or the endpoint';
  end if;
  passed := passed + 1;

  -- 5. The parts of Avala OS, set by the Avala OS team: one line in each workspace of the organization, with the set-up's
  --    name; the same set again writes nothing.
  delete from public.workspace_audit where workspace_id in (ws, ws2);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_organization_modules(org, '{assess,documents}');
  perform public.set_organization_modules(org, '{documents,assess}');
  perform public.set_organization_modules(org, '{board}');
  execute 'reset role';
  for r in select w, string_agg(a.kind || '|' || a.subject_label || '|' || a.detail, ';' order by a.at, a.id) as l
           from unnest(array[ws, ws2]) w left join public.workspace_audit a on a.workspace_id = w group by w loop
    if r.l is distinct from 'parts_changed|Audit made-up company|Assess and Documents;parts_changed|Audit made-up company|The Delivery board on its own' then
      raise exception 'FAILED 5: workspace % has %', r.w, r.l;
    end if;
  end loop;
  passed := passed + 1;

  -- 6. The admin reads the lines on People, each naming who by name.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  log := public.workspace_audit_log(ws);
  execute 'reset role';
  if jsonb_array_length(log) < 2 or exists (select 1 from jsonb_array_elements(log) e where e ->> 'kind' = 'parts_changed' and e ->> 'actor' <> 'Asha Made-up') then
    raise exception 'FAILED 6: the trail as an admin reads it is %', log;
  end if;
  passed := passed + 1;

  -- 7. Nobody writes a line by hand: the new function is closed to signed-in people, visitors and the server's key.
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'app_private' and p.proname in ('note_audit', 'audit_applications', 'audit_workspace_settings',
             'audit_document_settings', 'ai_provider_label', 'audit_workspace_ai', 'audit_organization_modules') loop
    if has_function_privilege('authenticated', r.f, 'execute') or has_function_privilege('anon', r.f, 'execute')
       or has_function_privilege('service_role', r.f, 'execute') then
      raise exception 'FAILED 7: % can be called from outside', r.f;
    end if;
  end loop;
  passed := passed + 1;

  -- 8. A workspace deleted with its applications, settings and AI provider deletes cleanly and leaves no line; then the
  --    organization.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.workspace_applications (workspace_id, name) values (ws, 'Made-up CRM');
  perform public.set_workspace_ai(ws, 'openai', 'gpt-5.5', null, key1);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  delete from public.workspaces where id = ws;
  select count(*) into n from public.workspace_audit where workspace_id = ws;
  if n <> 0 then raise exception 'FAILED 8a: % lines left for the deleted workspace', n; end if;
  delete from public.organizations where id = org;
  select count(*) into n from public.workspace_audit where workspace_id = ws2;
  if n <> 0 then raise exception 'FAILED 8b: % lines left for the deleted organization', n; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
