-- Behaviour checks for the PowerPoint source format (migration process_sources_pptx). Rolls back; success ends with the
-- error "ALL_TESTS_PASSED (3 groups)"; any other error names the failed check.

do $test$
declare
  admin_u uuid := gen_random_uuid();
  ws uuid; p uuid; passed int := 0;
  segs jsonb := '[{"id":"doc-1:1","sourceId":"doc-1","kind":"heading","text":"Made-up refunds","locator":{"heading":"Slide 1: Made-up refunds"}}]';
  formats text[] := array['txt', 'md', 'vtt', 'srt', 'transcript_txt', 'docx', 'xlsx', 'pdf', 'drawio', 'bpmn', 'vsdx', 'image'];
  f text;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values (admin_u, 'a-' || admin_u || '@example.test', now(), now());
  delete from app_private.platform_owners;
  perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('PowerPoint test', 'Refunds') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws, 'Made-up refunds') returning id into p;

  -- 1. A member who may edit keeps a PowerPoint source.
  insert into public.process_sources (workspace_id, process_id, source_key, title, file_name, format, kind, segments)
    values (ws, p, 'doc-1', 'Made-up refunds', 'made-up-refunds.pptx', 'pptx', 'PowerPoint presentation', segs);
  passed := passed + 1;

  -- 2. Every format kept before is still accepted.
  foreach f in array formats loop
    insert into public.process_sources (workspace_id, process_id, source_key, title, format, segments)
      values (ws, p, 'f-' || replace(f, '_', '-'), 'Format ' || f, f, segs);
  end loop;
  passed := passed + 1;

  -- 3. A format nobody reads is still refused.
  begin
    insert into public.process_sources (workspace_id, process_id, source_key, title, format, segments) values (ws, p, 'ppt', 'Old', 'ppt', segs);
    raise exception 'TEST FAIL 3: format ppt accepted';
  exception when check_violation then null;
  end;
  passed := passed + 1;
  execute 'reset role';

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end
$test$;
