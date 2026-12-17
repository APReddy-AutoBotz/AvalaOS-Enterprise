-- Behaviour checks for the email source format (migration process_sources_eml). Rolls back; success ends with the
-- error "ALL_TESTS_PASSED (3 groups)"; any other error names the failed check.

do $test$
declare
  admin_u uuid := gen_random_uuid();
  ws uuid; p uuid; passed int := 0;
  segs jsonb := '[{"id":"mail-1:1","sourceId":"mail-1","kind":"paragraph","text":"Made-up refunds are approved.","locator":{"heading":"Message 1 of 1, 12 Dec 2026","speaker":"Made-up Person"}}]';
  formats text[] := array['txt', 'md', 'vtt', 'srt', 'transcript_txt', 'docx', 'xlsx', 'pptx', 'pdf', 'drawio', 'bpmn', 'vsdx', 'image'];
  f text;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values (admin_u, 'a-' || admin_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Email test', 'Refunds') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws, 'Made-up refunds') returning id into p;

  -- 1. A member who may edit keeps an email source.
  insert into public.process_sources (workspace_id, process_id, source_key, title, file_name, format, kind, segments)
    values (ws, p, 'mail-1', 'Made-up refunds', 'made-up-refunds.eml', 'eml', 'Email', segs);
  passed := passed + 1;

  -- 2. Every format kept before is still accepted.
  foreach f in array formats loop
    insert into public.process_sources (workspace_id, process_id, source_key, title, format, segments)
      values (ws, p, 'f-' || replace(f, '_', '-'), 'Format ' || f, f, segs);
  end loop;
  passed := passed + 1;

  -- 3. A format nobody reads is still refused.
  begin
    insert into public.process_sources (workspace_id, process_id, source_key, title, format, segments) values (ws, p, 'msg', 'Outlook item', 'msg', segs);
    raise exception 'TEST FAIL 3: format msg accepted';
  exception when check_violation then null;
  end;
  passed := passed + 1;
  execute 'reset role';

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
