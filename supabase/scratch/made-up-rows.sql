-- Made-up rows for the restore rehearsal (supabase/scratch/made-up-backup.sh). Every name, address and text here
-- is made up; nothing comes from a real person, client or employer. Run as postgres on a database built by run.sh.
do $made_up$
declare
  ana uuid := gen_random_uuid();
  ben uuid := gen_random_uuid();
  ws uuid; p1 uuid; p2 uuid;
begin
  insert into auth.users (id, email, invited_at, email_confirmed_at) values
    (ana, 'ana-' || ana || '@example.test', now(), now()),
    (ben, 'ben-' || ben || '@example.test', now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', ana, 'role', 'authenticated')::text, true);
  ws := (public.create_organization('Made-up Lantern Co', 'Made-up finance') ->> 'workspaceId')::uuid;
  insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, ben, 'editor', false);
  insert into public.processes (workspace_id, name, description, created_by) values
    (ws, 'Made-up supplier invoices', 'A made-up process for the restore rehearsal.', ana) returning id into p1;
  insert into public.processes (workspace_id, name, created_by) values (ws, 'Made-up travel claims', ben) returning id into p2;
  insert into public.process_sources (workspace_id, process_id, source_key, title, format, segments, created_by) values
    (ws, p1, 'sop-1', 'Made-up SOP', 'txt', '[{"id":"s1","text":"A made-up step: the clerk checks the made-up invoice."}]', ana),
    (ws, p2, 'own-1', 'Described in own words, made up', 'txt', '[{"id":"s1","text":"Made-up words."}]', ben);
  insert into public.workspace_settings (workspace_id, assessment, updated_by) values (ws, '{"fteHours": 1600}', ana);
  insert into public.ai_usage (workspace_id, user_id, task, model, status, input_tokens, output_tokens)
    select ws, ana, 'askProcess', 'made-up-model', 'ok', 100 * g, 10 * g from generate_series(1, 25) g;
end
$made_up$;
