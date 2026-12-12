-- The trial project's made-up content (long day of 12 to 13 December 2026, first chat, block 4; plan
-- claude/plan-second-supabase-project-11-dec.md). Run by trial.mjs fill, on the trial project only, once its
-- migrations are applied: never on live. Every name, address and word here is made up.
--
-- The owner's account id (put in by trial.mjs) is the id of the owner's own account on the trial project (made from its dashboard's "Invite user", since
-- sign-up is by invitation). It becomes a platform owner there and the owner of one made-up organization, made the way
-- the app makes one (create_organization), with:
--   - the workspace "Avala check" (as on live, where the review chat walks) and a second, "Made-up second workspace";
--   - five made-up people (addresses at example.test, no password, so nobody can sign in as them) in each role;
--   - the made-up sample process (the extraction check's hand-checked gold, put in by trial.mjs) as a working draft, and
--     a process with nothing in it yet;
--   - a board with three work items.
-- It runs once: a second run finds the made-up organization and changes nothing.

do $fill$
declare
  owner uuid := '{{OWNER}}';
  org uuid; ws uuid; ws2 uuid; proc uuid; proc2 uuid; board uuid;
  people uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  names text[] := array['Asha Rao (made up)', 'Ben Ortiz (made up)', 'Chen Wei (made up)', 'Dana Kim (made up)', 'Emeka Obi (made up)'];
  roles text[] := array['admin', 'editor', 'editor', 'viewer', 'viewer'];
  approve boolean[] := array[true, true, false, false, false];
  i int;
begin
  -- Never on live: the trial project holds no organization but the made-up ones (trial.mjs also refuses live's ref).
  if exists (select 1 from public.organizations where name not like 'Made-up%') then
    raise exception 'REFUSED: this database holds an organization that is not made up, so it is not the trial project';
  end if;
  if not exists (select 1 from auth.users where id = owner) then
    raise exception 'REFUSED: no account with this id. Make your own account first from the trial project''s dashboard (Authentication, Invite user)';
  end if;
  if exists (select 1 from public.organizations where name = 'Made-up trial organization') then
    raise notice 'ALREADY_FILLED: the made-up organization is there; nothing changed';
    return;
  end if;

  insert into app_private.platform_owners (user_id) values (owner) on conflict do nothing;

  -- As the owner, so the app's own function makes the organization and its first workspace.
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  select (r ->> 'organizationId')::uuid, (r ->> 'workspaceId')::uuid into org, ws
    from public.create_organization('Made-up trial organization', 'Avala check') r;
  ws2 := public.create_workspace(org, 'Made-up second workspace');

  for i in 1 .. 5 loop
    insert into auth.users (id, email, invited_at, email_confirmed_at)
      values (people[i], 'made-up-' || i || '@example.test', now(), now());
    update public.profiles set display_name = names[i] where id = people[i];
    insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws, people[i], roles[i], approve[i]);
    if i <= 3 then
      insert into public.workspace_members (workspace_id, user_id, role, can_approve) values (ws2, people[i], roles[i], approve[i]);
    end if;
  end loop;

  insert into public.processes (workspace_id, name, analyst_id, approver_id)
    values (ws, 'Vendor invoice processing (made up)', people[2], people[1]) returning id into proc;
  perform public.model_start_draft(proc);
  update public.process_model_revisions set model = $model${{SAMPLE_MODEL}}$model$::jsonb
    where process_id = proc and state = 'working';
  insert into public.processes (workspace_id, name) values (ws, 'Made-up empty process') returning id into proc2;

  insert into public.delivery_projects (workspace_id, name, description)
    values (ws, 'Made-up board', 'Made-up work items for walks on the trial project') returning id into board;
  insert into public.delivery_work_items (workspace_id, project_id, item_type, title, status, owner_id) values
    (ws, board, 'story', 'Made-up: match the invoice to its purchase order', 'todo', people[2]),
    (ws, board, 'task', 'Made-up: list the approvers by amount', 'in_progress', people[3]),
    (ws, board, 'bug', 'Made-up: the due date is read as the invoice date', 'done', people[2]);

  raise notice 'FILLED: 1 organization, 2 workspaces, 5 made-up people, 2 processes, 1 board with 3 items';
end $fill$;
