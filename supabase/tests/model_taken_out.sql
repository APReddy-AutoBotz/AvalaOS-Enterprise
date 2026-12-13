-- What a person took out of a process (meta.takenOut, the second chat's block of the night of 12 to 13 December 2026)
-- needs no migration: the database's own check of a model, app_private.model_shape_ok (read by model_save_patch and
-- approve_version), names only the keys it needs and accepts a model with the list and one without it. This proves
-- it, and that a save adding the list, changing it and taking it away is stored as sent.
--
-- It creates its own user and data and always rolls back: success ends with the error "ALL_TESTS_PASSED (3 groups)".

do $test$
declare
  u uuid := gen_random_uuid();
  ws uuid; p uuid; r jsonb; rev uuid; passed int := 0; was jsonb;
  entry jsonb := '[{"kind":"step","name":"Made-up: scan the paper invoice","byId":null,"at":"2026-12-12T16:00:00.000Z"}]';
  two jsonb := '[{"kind":"step","name":"Made-up: scan the paper invoice","byId":null,"at":"2026-12-12T16:00:00.000Z"},{"kind":"system","name":"Made-up Ledger","byId":null,"at":"2026-12-12T16:05:00.000Z"}]';
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values (u, 'u-' || u || '@example.test', now(), now());
  delete from app_private.platform_owners;

  -- 1. The check itself: with the list and without it.
  if not app_private.model_shape_ok(app_private.empty_model('Made-up process')) then raise exception 'TEST FAIL 1: a model without the list is refused'; end if;
  if not app_private.model_shape_ok(jsonb_set(app_private.empty_model('Made-up process'), '{meta,takenOut}', entry)) then raise exception 'TEST FAIL 1b: a model with the list is refused'; end if;
  if not app_private.model_shape_ok(jsonb_set(app_private.empty_model('Made-up process'), '{meta,takenOut}', '[]'::jsonb)) then raise exception 'TEST FAIL 1c: an empty list is refused'; end if;
  -- The new process's empty model, read here: app_private's functions are not the signed-in person's to call.
  was := app_private.empty_model('Made-up invoices');
  passed := passed + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ws := (public.create_organization('Taken out test', 'AP') ->> 'workspaceId')::uuid;
  insert into public.processes (workspace_id, name) values (ws, 'Made-up invoices') returning id into p;
  r := public.model_start_draft(p);
  rev := (r ->> 'revisionId')::uuid;

  -- 2. Saves as the site sends them: the list added, then replaced with two entries.
  r := public.model_save_patch(rev, 0, jsonb_build_array(jsonb_build_object('op', 'add', 'path', '/meta/takenOut', 'value', entry)), 'user', 'Took out a step');
  if (r ->> 'seq')::int <> 1 then raise exception 'TEST FAIL 2: seq %', r; end if;
  if (select model -> 'meta' -> 'takenOut' from public.process_model_revisions where id = rev) <> entry then raise exception 'TEST FAIL 2b: the list was not stored as sent'; end if;
  r := public.model_save_patch(rev, 1, jsonb_build_array(jsonb_build_object('op', 'replace', 'path', '/meta/takenOut', 'value', two)), 'extraction', 'Reading applied');
  if (select jsonb_array_length(model -> 'meta' -> 'takenOut') from public.process_model_revisions where id = rev) <> 2 then raise exception 'TEST FAIL 2c: the second entry was not stored'; end if;
  passed := passed + 1;

  -- 3. Taken away again (the last entry cleared): the model is as before the first save.
  r := public.model_save_patch(rev, 2, '[{"op":"remove","path":"/meta/takenOut"}]'::jsonb, 'user', 'Brought back');
  if (select model -> 'meta' ? 'takenOut' from public.process_model_revisions where id = rev) then raise exception 'TEST FAIL 3: the list is still there'; end if;
  if (select model from public.process_model_revisions where id = rev) <> was then raise exception 'TEST FAIL 3b: the model is not as it was'; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
