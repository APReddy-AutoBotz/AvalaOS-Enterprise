-- Behaviour checks for company sign-in (migration company_sign_in). A session signed in through a company's provider
-- carries, in its `amr` list, an entry with method "sso/saml" and the provider's id; an account made through one has
-- "sso:<provider id>" as its provider. Rolls back: success ends with the error "ALL_TESTS_PASSED (11 groups)"; any
-- other error names the failed check. All names, domains and providers are made up.

-- A session: the person, and how they signed in ('password', or a provider's id; 'mfa+' before an id puts an
-- authenticator entry first in the list, as Supabase does once a second factor is given).
create function pg_temp.as_user(u uuid, how text) returns void language plpgsql as $$
declare amr jsonb;
begin
  execute 'reset role';
  amr := case
    when how = 'password' then '[{"method":"password","timestamp":1}]'::jsonb
    when how like 'mfa+%' then jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', 2),
                                                 jsonb_build_object('method', 'sso/saml', 'timestamp', 1, 'provider', substr(how, 5)))
    else jsonb_build_array(jsonb_build_object('method', 'sso/saml', 'timestamp', 1, 'provider', how)) end;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal1', 'amr', amr)::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.as_user(uuid, text) to authenticated;

-- Every table of public that carries a workspace, and how many of its rows of one workspace this session sees.
create function pg_temp.visible(target uuid) returns table (tbl text, n bigint) language plpgsql as $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'workspace_id' and x.table_type = 'BASE TABLE' order by 1 loop
    tbl := t;
    execute format('select count(*) from public.%I where workspace_id = $1', t) into n using target;
    return next;
  end loop;
end $$;
grant execute on function pg_temp.visible(uuid) to authenticated;

-- Runs one call and says how it ended: 'ok' (then undone, so it changes nothing for the next), or its error code.
create function pg_temp.outcome(call text) returns text language plpgsql as $$
begin
  execute call;
  raise exception 'undone' using errcode = 'P0099';
exception
  when sqlstate 'P0099' then return 'ok';
  when others then return sqlstate;
end $$;
grant execute on function pg_temp.outcome(text) to authenticated;

do $test$
declare
  acme uuid := gen_random_uuid();        -- Acme's provider
  beta uuid := gen_random_uuid();        -- another company's provider
  owner_u uuid := gen_random_uuid();     -- owns both organizations, signs in with a password
  member_u uuid := gen_random_uuid();    -- a member who signs in with a password
  member_c uuid := gen_random_uuid();    -- the same person's company account (made later)
  other_u uuid := gen_random_uuid();
  org_req uuid; org_opt uuid; org_free uuid; ws_req uuid; ws_req2 uuid; ws_opt uuid; ws_free uuid;
  p_req uuid; proj_req uuid; item_req uuid; c1 uuid; c2 uuid;
  n bigint; t text; j jsonb; passed int := 0; got text;
  seen record;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at, raw_app_meta_data) values
    (owner_u, 'owner@acme-made-up.test', now(), now(), '{"provider":"email"}'),
    (member_u, 'meera@acme-made-up.test', now(), now(), '{"provider":"email"}'),
    (other_u, 'other@example.test', now(), now(), '{"provider":"email"}');
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  update public.profiles set display_name = 'Meera Made-up' where id = member_u;
  update public.profiles set display_name = 'Owner Made-up' where id = owner_u;
  insert into public.organizations (name, created_by) values ('Acme made-up (required)', owner_u) returning id into org_req;
  insert into public.organizations (name, created_by) values ('Acme made-up (optional)', owner_u) returning id into org_opt;
  insert into public.organizations (name, created_by) values ('Made-up free', owner_u) returning id into org_free;
  insert into public.workspaces (organization_id, name, created_by) values (org_req, 'R1', owner_u) returning id into ws_req;
  insert into public.workspaces (organization_id, name, created_by) values (org_req, 'R2', owner_u) returning id into ws_req2;
  insert into public.workspaces (organization_id, name, created_by) values (org_opt, 'O1', owner_u) returning id into ws_opt;
  insert into public.workspaces (organization_id, name, created_by) values (org_free, 'F1', owner_u) returning id into ws_free;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values
    (ws_req, owner_u, 'admin', true), (ws_req2, owner_u, 'admin', true), (ws_opt, owner_u, 'admin', true), (ws_free, owner_u, 'admin', true),
    (ws_req, member_u, 'editor', false), (ws_free, member_u, 'editor', false), (ws_req, other_u, 'viewer', false);
  insert into public.processes (workspace_id, name, analyst_id, approver_id) values (ws_req, 'Made-up invoices', member_u, member_u) returning id into p_req;
  insert into public.process_sources (workspace_id, process_id, source_key, title, file_name, format, kind, segments, byte_size, created_by)
    values (ws_req, p_req, 'S1', 'Made-up notes', 'notes.txt', 'txt', 'notes', '[{"id":"P1","text":"made up"}]', 10, member_u);
  insert into public.requirements (workspace_id, process_id, code, requirement_type, statement, origin, sort_order)
    values (ws_req, p_req, 'FR-001', 'functional', 'Made-up requirement', 'user', 1);
  insert into public.delivery_projects (workspace_id, name) values (ws_req, 'Made-up board') returning id into proj_req;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, owner_id) values (ws_req, proj_req, 'story', 'Made-up item', member_u) returning id into item_req;
  insert into public.delivery_work_item_comments (workspace_id, work_item_id, author_id, body) values (ws_req, item_req, member_u, 'Made-up comment') returning id into c1;
  insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, author_id, body, resolved_at, resolved_by)
    values (ws_req, p_req, 'pdd', 'intro', 'Introduction', member_u, 'Made-up review comment', now(), member_u) returning id into c2;
  insert into public.workspace_settings (workspace_id, assessment, updated_by) values (ws_req, '{}', owner_u);

  -- The Avala OS team's steps, by the runbook: each domain checked, then the provider added, then required.
  execute 'reset role';
  perform app_private.record_domain_check(org_req, 'ACME-made-up.test', 'avala-os-verification=aaaaaaaaaaaaaaaa', 'Made-up builder');
  perform app_private.add_company_sign_in(org_req, acme, 'Made-up builder');
  perform app_private.set_company_sign_in_required(org_req, true);
  perform app_private.record_domain_check(org_opt, 'opt-made-up.test', 'avala-os-verification=bbbbbbbbbbbbbbbb', 'Made-up builder');
  perform app_private.add_company_sign_in(org_opt, beta, 'Made-up builder');

  -- 1. Every table that carries a workspace has the restrictive rule, and so do workspaces and organizations, so a
  --    table added later without it fails here.
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'workspace_id' and x.table_type = 'BASE TABLE'
           union select unnest(array['workspaces', 'organizations']) loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'company_sign_in' and permissive = 'RESTRICTIVE') then
      raise exception 'FAILED 1: % has no company sign-in rule', t;
    end if;
  end loop;
  passed := passed + 1;

  -- 2. A password session of a member sees nothing of the requiring organization, in any table, and everything of
  --    another; a session through another company's provider sees nothing of it either.
  perform pg_temp.as_user(member_u, 'password');
  for seen in select * from pg_temp.visible(ws_req) loop
    if seen.n <> 0 then raise exception 'FAILED 2a: a password session sees % rows of % in the requiring organization', seen.n, seen.tbl; end if;
  end loop;
  if exists (select 1 from public.workspaces where id = ws_req) or exists (select 1 from public.organizations where id = org_req) then
    raise exception 'FAILED 2b: a password session sees the requiring organization or its workspace'; end if;
  if not exists (select 1 from public.workspaces where id = ws_free) then raise exception 'FAILED 2c: the other organization is hidden too'; end if;
  if app_private.can_edit_workspace(ws_req) or app_private.is_organization_member(org_req) or not app_private.can_edit_workspace(ws_free) then
    raise exception 'FAILED 2d: the helpers do not follow the rule'; end if;
  perform pg_temp.as_user(member_u, beta::text);
  if exists (select 1 from public.processes where workspace_id = ws_req) then raise exception 'FAILED 2e: another company''s provider reaches it'; end if;
  passed := passed + 1;

  -- 3. A session through the organization's own provider reaches it, also with an authenticator entry first in `amr`;
  --    so does the service role.
  perform pg_temp.as_user(member_u, acme::text);
  select count(*) into n from public.processes where workspace_id = ws_req;
  if n <> 1 then raise exception 'FAILED 3a: the own provider''s session sees % processes', n; end if;
  if not app_private.can_edit_workspace(ws_req) then raise exception 'FAILED 3b: the own provider''s session cannot edit'; end if;
  perform pg_temp.as_user(member_u, 'mfa+' || acme::text);
  select count(*) into n from public.requirements where workspace_id = ws_req;
  if n <> 1 then raise exception 'FAILED 3c: with a second factor first in amr, the provider is not found'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  if not app_private.company_sign_in_ok(ws_req) or not app_private.company_sign_in_ok_for_organization(org_req)
     or cardinality(app_private.workspaces_needing_company_sign_in()) <> 0 then
    raise exception 'FAILED 3d: the service role is refused'; end if;
  passed := passed + 1;

  -- 4. Writing: a password session cannot add a row to the requiring organization (the rule's check), the own
  --    provider's session can; while company sign-in is optional, a password session reaches everything.
  perform pg_temp.as_user(owner_u, 'password');
  begin
    insert into public.processes (workspace_id, name) values (ws_req, 'Made-up refused');
    raise exception 'FAILED 4a: a password session added a process';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_user(owner_u, acme::text);
  insert into public.processes (workspace_id, name) values (ws_req, 'Made-up allowed');
  perform pg_temp.as_user(owner_u, 'password');
  if not app_private.is_workspace_admin(ws_opt) or not exists (select 1 from public.workspaces where id = ws_opt) then
    raise exception 'FAILED 4b: optional company sign-in shut a password session out'; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 5. Invitations.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated')::text, true);
  insert into public.workspace_invites (workspace_id, email, role, invited_by) values
    (ws_req, 'new@acme-made-up.test', 'editor', owner_u),
    (ws_opt, 'opt@opt-made-up.test', 'viewer', owner_u),
    (ws_free, 'free@acme-made-up.test', 'viewer', owner_u),
    (ws_req, 'pw@acme-made-up.test', 'viewer', owner_u),
    (ws_opt, 'pw2@opt-made-up.test', 'viewer', owner_u);
  -- 5a. Acme's account on its checked domain takes its invitation, made confirmed as a provider's account is.
  declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); e uuid := gen_random_uuid();
  begin
    insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (a, 'new@acme-made-up.test', now(), jsonb_build_object('provider', 'sso:' || acme));
    if not exists (select 1 from public.workspace_members where workspace_id = ws_req and user_id = a) then raise exception 'FAILED 5a: the own provider''s account did not join'; end if;
    -- 5b. Another company's provider asserting an invited address makes no account.
    begin
      insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (b, 'pw@acme-made-up.test', now(), jsonb_build_object('provider', 'sso:' || beta));
      raise exception 'FAILED 5b: another company''s provider made an account for an Acme address';
    exception when raise_exception then
      if sqlerrm not like 'NO_INVITATION:%' then raise; end if;
    end;
    -- 5c. Acme's provider for an address on a domain not checked for it makes none either.
    begin
      insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (b, 'opt@opt-made-up.test', now(), jsonb_build_object('provider', 'sso:' || acme));
      raise exception 'FAILED 5c: a provider made an account for a domain not checked for it';
    exception when raise_exception then
      if sqlerrm not like 'NO_INVITATION:%' then raise; end if;
    end;
    -- 5d. A confirmed password account takes the optional organization's invitation, not the requiring one's, which
    --     stays open.
    insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (c, 'pw@acme-made-up.test', now(), '{"provider":"email"}');
    if exists (select 1 from public.workspace_members where user_id = c) then raise exception 'FAILED 5d: a password account joined the requiring organization'; end if;
    if not exists (select 1 from public.workspace_invites where workspace_id = ws_req and email = 'pw@acme-made-up.test') then raise exception 'FAILED 5d: the invitation did not stay open'; end if;
    insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (d, 'pw2@opt-made-up.test', now(), '{"provider":"email"}');
    if not exists (select 1 from public.workspace_members where workspace_id = ws_opt and user_id = d) then raise exception 'FAILED 5d: a password account did not join the optional organization'; end if;
    -- 5e. Acme's account takes an invitation of an organization without company sign-in, on its checked domain.
    insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (e, 'free@acme-made-up.test', now(), jsonb_build_object('provider', 'sso:' || acme));
    if not exists (select 1 from public.workspace_members where workspace_id = ws_free and user_id = e) then raise exception 'FAILED 5e: a trusted company account did not join'; end if;
    -- 5f. Inviting where company sign-in is required: an address off its domains is refused; one whose company
    --     account exists joins at once; one with only a password account waits.
    perform pg_temp.as_user(owner_u, acme::text);
    begin
      perform public.invite_member(ws_req, 'someone@gmail-made-up.test', 'viewer');
      raise exception 'FAILED 5f: an address off the checked domains was invited';
    exception when invalid_parameter_value then
      if sqlerrm not like 'COMPANY_DOMAIN:%acme-made-up.test%' then raise; end if;
    end;
    j := public.invite_member(ws_req2, 'new@acme-made-up.test', 'viewer');
    if j ->> 'state' <> 'member' or not exists (select 1 from public.workspace_members where workspace_id = ws_req2 and user_id = a) then
      raise exception 'FAILED 5f: the company account did not join at once: %', j; end if;
    j := public.invite_member(ws_req2, 'pw@acme-made-up.test', 'viewer');
    if j ->> 'state' <> 'invited' then raise exception 'FAILED 5f: a password account joined at once: %', j; end if;
    -- 5g. "Send again" with two accounts for the address: the company one joins.
    execute 'reset role';
    insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (b, 'pw@acme-made-up.test', now(), jsonb_build_object('provider', 'sso:' || acme));
    if not exists (select 1 from public.workspace_members where workspace_id = ws_req and user_id = b) then raise exception 'FAILED 5g: the company account did not take its invitation at creation'; end if;
    perform pg_temp.as_user(owner_u, acme::text);
    j := public.invite_send_admit(ws_req2, 'pw@acme-made-up.test', 5, 20);
    if not exists (select 1 from public.workspace_members where workspace_id = ws_req2 and user_id = b)
       or exists (select 1 from public.workspace_members where workspace_id = ws_req2 and user_id = c) then
      raise exception 'FAILED 5g: Send again joined the wrong account'; end if;
    execute 'reset role';
  end;
  -- 5h. After a sign-in through its provider, an account whose address was not confirmed takes its invitation;
  --     a password session takes nothing.
  declare f uuid := gen_random_uuid();
  begin
    insert into public.workspace_invites (workspace_id, email, role, invited_by) values (ws_req, 'late@acme-made-up.test', 'viewer', owner_u);
    insert into auth.users (id, email, raw_app_meta_data) values (f, 'late@acme-made-up.test', jsonb_build_object('provider', 'sso:' || acme));
    perform pg_temp.as_user(f, 'password');
    if public.take_company_invitations() <> 0 then raise exception 'FAILED 5h: a password session took invitations'; end if;
    perform pg_temp.as_user(f, acme::text);
    if public.take_company_invitations() <> 1 then raise exception 'FAILED 5h: the provider''s session did not take its invitation'; end if;
    execute 'reset role';
  end;
  passed := passed + 1;

  -- 6. Moving Meera from her password to her company account: her role, her name on the process and the item, her
  --    comments (written and resolved); refused before her company account exists and for a non-admin.
  perform pg_temp.as_user(owner_u, acme::text);
  begin
    perform public.move_to_company_sign_in(ws_req, member_u);
    raise exception 'FAILED 6a: moved to an account that does not exist';
  exception when no_data_found then
    if sqlerrm not like 'NO_COMPANY_ACCOUNT:%' then raise; end if;
  end;
  execute 'reset role';
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values (member_c, 'meera@acme-made-up.test', now(), jsonb_build_object('provider', 'sso:' || acme));
  perform pg_temp.as_user(owner_u, acme::text);
  j := public.list_people(ws_req);
  if not exists (select 1 from jsonb_array_elements(j -> 'members') x where (x ->> 'userId')::uuid = member_u and x ->> 'signIn' = 'password' and (x ->> 'movable')::boolean) then
    raise exception 'FAILED 6b: People does not mark her as movable: %', j -> 'members'; end if;
  if (j -> 'companySignIn' ->> 'required')::boolean is not true then raise exception 'FAILED 6b: People does not say company sign-in is required'; end if;
  perform pg_temp.as_user(other_u, acme::text);
  begin
    perform public.move_to_company_sign_in(ws_req, member_u);
    raise exception 'FAILED 6c: a viewer moved someone';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_user(owner_u, acme::text);
  j := public.move_to_company_sign_in(ws_req, member_u);
  -- She is in R1 and F1 (another organization): R1 moves, F1 is not this organization's.
  if (j ->> 'moved')::int <> 1 or (j ->> 'left')::int <> 0 then raise exception 'FAILED 6d: %', j; end if;
  execute 'reset role';
  if exists (select 1 from public.workspace_members where workspace_id = ws_req and user_id = member_u)
     or not exists (select 1 from public.workspace_members where workspace_id = ws_req and user_id = member_c and role = 'editor') then
    raise exception 'FAILED 6e: her role did not move'; end if;
  if not exists (select 1 from public.workspace_members where workspace_id = ws_free and user_id = member_u) then
    raise exception 'FAILED 6e: another organization''s membership moved'; end if;
  if (select analyst_id from public.processes where id = p_req) <> member_c or (select approver_id from public.processes where id = p_req) <> member_c
     or (select owner_id from public.delivery_work_items where id = item_req) <> member_c then
    raise exception 'FAILED 6f: her name on the process or the item did not move'; end if;
  if (select author_id from public.delivery_work_item_comments where id = c1) <> member_c
     or (select author_id from public.document_comments where id = c2) <> member_c
     or (select resolved_by from public.document_comments where id = c2) <> member_c then
    raise exception 'FAILED 6g: her comments did not move'; end if;
  select count(*) into n from public.workspace_audit where workspace_id = ws_req and kind = 'moved_to_company_sign_in'
     and actor = owner_u and subject_user = member_c and subject_label = 'Meera Made-up';
  if n <> 1 then raise exception 'FAILED 6h: the move is not in the audit trail'; end if;
  -- Outside a move, the comment rules still keep the author as it was.
  update public.delivery_work_item_comments set author_id = other_u where id = c1;
  update public.document_comments set author_id = other_u where id = c2;
  if (select author_id from public.delivery_work_item_comments where id = c1) <> member_c or (select author_id from public.document_comments where id = c2) <> member_c then
    raise exception 'FAILED 6i: a comment''s author changed outside a move'; end if;
  passed := passed + 1;

  -- 7. The team's functions: a domain another organization holds is refused, a provider is added only with a checked
  --    domain, and each change is in the audit trail of every workspace of the organization; signed-in people
  --    cannot call them.
  begin
    perform app_private.record_domain_check(org_free, 'acme-made-up.test', 'avala-os-verification=cccccccccccccccc', 'Made-up builder');
    raise exception 'FAILED 7a: a domain held by another organization was taken';
  exception when unique_violation then null; end;
  begin
    perform app_private.add_company_sign_in(org_free, gen_random_uuid(), 'Made-up builder');
    raise exception 'FAILED 7b: a provider was added with no checked domain';
  exception when invalid_parameter_value then null; end;
  begin
    perform app_private.record_domain_check(org_free, 'free-made-up.test', 'not the record', 'Made-up builder');
    raise exception 'FAILED 7c: a check was kept without the record''s value';
  exception when check_violation then null; end;
  select count(*) into n from public.workspace_audit where workspace_id = ws_req2 and kind in ('company_sign_in_added', 'company_sign_in_required');
  if n <> 2 then raise exception 'FAILED 7d: % audit lines for adding and requiring, not 2', n; end if;
  if (select detail from public.workspace_audit where workspace_id = ws_req and kind = 'company_sign_in_added') <> 'acme-made-up.test' then
    raise exception 'FAILED 7d: the audit line does not name the domain'; end if;
  perform pg_temp.as_user(owner_u, acme::text);
  foreach t in array array['record_domain_check(uuid,text,text,text)', 'add_company_sign_in(uuid,uuid,text)', 'set_company_sign_in_required(uuid,boolean)',
                            'confirm_company_second_step(uuid,text)', 'remove_company_sign_in(uuid)', 'remove_domain_check(uuid,text)'] loop
    if has_function_privilege('authenticated', 'app_private.' || t, 'execute') then raise exception 'FAILED 7e: signed-in people can call %', t; end if;
  end loop;
  begin
    perform app_private.set_company_sign_in_required(org_req, false);
    raise exception 'FAILED 7e: the organization''s owner switched it off';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
  passed := passed + 1;

  -- 8. The plan's 5(a): a sign-in through the organization's own provider counts as the code only once it requires
  --    company sign-in and its owner has confirmed their company asks for a second factor.
  perform pg_temp.as_user(member_c, acme::text);
  if app_private.company_sign_in_counts_as_code(org_req) then raise exception 'FAILED 8a: it counts before the owner confirmed'; end if;
  execute 'reset role';
  perform app_private.confirm_company_second_step(org_req, 'Owner Made-up');
  perform pg_temp.as_user(member_c, acme::text);
  if not app_private.company_sign_in_counts_as_code(org_req) then raise exception 'FAILED 8b: it does not count once confirmed'; end if;
  perform pg_temp.as_user(member_c, 'password');
  if app_private.company_sign_in_counts_as_code(org_req) then raise exception 'FAILED 8c: a password session counts'; end if;
  perform pg_temp.as_user(member_c, beta::text);
  if app_private.company_sign_in_counts_as_code(org_req) then raise exception 'FAILED 8d: another provider''s session counts'; end if;
  perform pg_temp.as_user(member_c, beta::text);
  if app_private.company_sign_in_counts_as_code(org_opt) then raise exception 'FAILED 8e: it counts where company sign-in is optional'; end if;
  execute 'reset role';
  select count(*) into n from public.workspace_audit where workspace_id = ws_req and kind = 'company_second_step_confirmed';
  if n <> 1 then raise exception 'FAILED 8f: the confirmation is not in the audit trail'; end if;
  passed := passed + 1;

  -- 9. What the screens read first: from a password session, the organization, required, not reached; from the
  --    provider's session, reached; nothing of an organization the person does not belong to.
  perform pg_temp.as_user(member_u, 'password');
  j := public.company_sign_in_status();
  if j ->> 'session' <> 'other' or j ->> 'account' <> 'other' then raise exception 'FAILED 9a: %', j; end if;
  -- After her move she belongs to none of Acme's workspaces, so she sees no organization with company sign-in.
  if jsonb_array_length(j -> 'organizations') <> 0 then raise exception 'FAILED 9b: % ', j; end if;
  perform pg_temp.as_user(other_u, 'password');
  j := public.company_sign_in_status();
  if jsonb_array_length(j -> 'organizations') <> 1 or (j -> 'organizations' -> 0 ->> 'required')::boolean is not true
     or (j -> 'organizations' -> 0 ->> 'reached')::boolean is not false or j -> 'organizations' -> 0 -> 'domains' <> '["acme-made-up.test"]'::jsonb then
    raise exception 'FAILED 9c: %', j; end if;
  perform pg_temp.as_user(member_c, acme::text);
  j := public.company_sign_in_status();
  if j ->> 'session' <> 'company' or j ->> 'account' <> 'company' or (j -> 'organizations' -> 0 ->> 'reached')::boolean is not true then
    raise exception 'FAILED 9d: %', j; end if;
  execute 'reset role';
  passed := passed + 1;

  -- 10. Removing it: the domain is freed, the rule no longer applies, and it is in the audit trail.
  perform app_private.remove_company_sign_in(org_opt);
  perform app_private.record_domain_check(org_free, 'opt-made-up.test', 'avala-os-verification=dddddddddddddddd', 'Made-up builder');
  select count(*) into n from public.workspace_audit where workspace_id = ws_opt and kind = 'company_sign_in_removed';
  if n <> 1 then raise exception 'FAILED 10: the removal is not in the audit trail'; end if;
  passed := passed + 1;

  -- 11. Every function of public that a signed-in person can call with the owner's rights (it skips the row rules),
  --     read from the database's own catalogue, is either refused for a password session where company sign-in is
  --     required, or on the short list of those safe without it, with its reason. A function added later that is on
  --     neither list fails here by name. "Refused" is proven by the organization's owner, admin and approver of its
  --     workspaces: with a password session the call fails; through the provider it succeeds (and is undone) or fails
  --     for another reason, so the sign-in was what stopped it.
  declare
    safe jsonb := jsonb_build_object(
      'company_sign_in_status', 'what the screens read before anything else: how this session signed in and the person''s own organizations, names and domains only',
      'take_company_invitations', 'acts only for an account made through the provider this session came through, on that account''s own address',
      'two_step_status', 'what the screens read before the code is given: the session''s level and the person''s own organizations, names only',
      'set_needs_email', 'the person''s own email setting; no workspace''s content',
      'can_create_organization', 'whether the person may create an organization; no workspace''s content',
      'create_organization', 'makes a new organization, which has no company sign-in; touches no existing workspace',
      'list_walkthrough_requests', 'the platform owner''s list of visitors'' requests from the homepage; no organization''s content',
      'delete_walkthrough_request', 'the platform owner''s, a visitor''s request; no organization''s content',
      'note_walkthrough_reply', 'the platform owner''s, a visitor''s request; no organization''s content',
      'set_walkthrough_request_status', 'the platform owner''s, a visitor''s request; no organization''s content');
    refused jsonb;
    rev uuid;
    fn text; call text; by_password text; by_company text;
  begin
    -- A working draft, as a person starts one, so the calls on it reach their own checks.
    perform pg_temp.as_user(owner_u, acme::text);
    perform public.model_start_draft(p_req);
    execute 'reset role';
    select id into rev from public.process_model_revisions where process_id = p_req and state = 'working' limit 1;
    insert into public.workspace_invites (workspace_id, email, role, invited_by) values (ws_req, 'invited-x@acme-made-up.test', 'viewer', owner_u);
    refused := jsonb_build_object(
      'approve_version', format('select public.approve_version(%L, %L, 0, 0, 0, null, %L, %L, %L, %L, %L)', p_req, rev, '{}', '{}', '{}', '{}', '{}'),
      'cancel_invite', format('select public.cancel_invite(%L, %L)', ws_req, 'invited-x@acme-made-up.test'),
      'change_member', format('select public.change_member(%L, %L, %L, null, false)', ws_req, other_u, 'editor'),
      'clear_workspace_ai', format('select public.clear_workspace_ai(%L)', ws_req),
      'confirm_proposals', format('select public.confirm_proposals(%L, %L, array[%L])', p_req, proj_req, 'made-up-key'),
      'create_workspace', format('select public.create_workspace(%L, %L)', org_req, 'R9'),
      'invite_member', format('select public.invite_member(%L, %L, %L, null, false)', ws_req, 'new-x@acme-made-up.test', 'viewer'),
      'invite_send_admit', format('select public.invite_send_admit(%L, %L, 5, 20)', ws_req, 'invited-x@acme-made-up.test'),
      'keep_version_as_reads_now', format('select public.keep_version_as_reads_now(%L, 1, 0, null, %L, %L, %L, %L, %L)', p_req, '{}', '{}', '{}', '{}', '{}'),
      'list_people', format('select public.list_people(%L)', ws_req),
      'model_save_patch', format('select public.model_save_patch(%L, 0, %L, %L, %L)', rev, '[{"op":"test","path":"/schemaVersion","value":2}]', 'user', 'Made-up edit'),
      'model_start_draft', format('select public.model_start_draft(%L)', p_req),
      'move_to_company_sign_in', format('select public.move_to_company_sign_in(%L, %L)', ws_req, other_u),
      'remove_member', format('select public.remove_member(%L, %L)', ws_req, other_u),
      'set_organization_modules', format('select public.set_organization_modules(%L, array[%L])', org_req, 'assess'),
      'set_two_step_required', format('select public.set_two_step_required(%L, false)', org_req),
      'two_step_removal_allowed', format('select public.two_step_removal_allowed(%L, %L)', ws_req, other_u),
      'record_two_step_removed', format('select public.record_two_step_removed(%L, %L, 1)', ws_req, other_u),
      'set_workspace_ai', format('select public.set_workspace_ai(%L, %L, %L, null, null)', ws_req, 'openai', 'made-up-model'),
      'workspace_audit_log', format('select public.workspace_audit_log(%L, 10)', ws_req));
    for fn in select p.proname from pg_proc p
               where p.pronamespace = 'public'::regnamespace and p.prosecdef
                 and has_function_privilege('authenticated', p.oid, 'execute') order by 1 loop
      if safe ? fn then continue; end if;
      if not refused ? fn then
        raise exception 'FAILED 11a: %() can be called by a signed-in person with the owner''s rights and is on neither list: refuse it without company sign-in, or add it to the safe list with its reason', fn;
      end if;
      call := refused ->> fn;
      perform pg_temp.as_user(owner_u, 'password');
      by_password := pg_temp.outcome(call);
      perform pg_temp.as_user(owner_u, acme::text);
      by_company := pg_temp.outcome(call);
      execute 'reset role';
      if by_password = 'ok' then raise exception 'FAILED 11b: %() goes on from a password session', fn; end if;
      if by_company = by_password then
        raise exception 'FAILED 11c: %() fails the same way through the provider (%), so the test does not show company sign-in stopped it', fn, by_company;
      end if;
    end loop;
    -- Every name on the two lists is still a function, so neither list goes stale.
    for fn in select jsonb_object_keys(safe) union all select jsonb_object_keys(refused) loop
      if not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = fn and p.prosecdef) then
        raise exception 'FAILED 11d: % is listed but is no longer such a function', fn;
      end if;
    end loop;
  end;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
