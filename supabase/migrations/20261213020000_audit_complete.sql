-- The audit trail, complete (the first chat's block 4, 13 December 2026). Until now the trail recorded who was
-- invited, joined, changed role, was removed or had an invitation cancelled, and every approval. A change in
-- Settings wrote nothing, so an admin could not see who changed the AI provider, switched "Keep from AI" off, or
-- set the parts of Avala OS. From this migration every change saved in Settings writes one line:
--   Applications           application_added, application_changed, application_removed (editors and admins)
--   Assessment             assessment_changed
--   AI                     ai_set (provider and model, "with a new key" when the key changed; never the key or its
--                          hint, never the endpoint), ai_cleared, keep_from_ai_on, keep_from_ai_off
--   Documents              documents_changed
--   Parts of Avala OS      parts_changed (one line in each workspace of the organisation, with the set-up's name)
-- The words for each kind are in domain/people/roles.ts (describeAudit); domain/people/audit.test.ts walks both
-- lists. A line names the change, never a setting's content. Who did it is auth.uid(): a change made in the SQL
-- editor has no one, and the trail shows "Someone", as it already does for a person who joined by invitation.
-- A row that goes because its workspace is being deleted writes nothing: the workspace is gone.

-- The kinds are added to the list as it stands, so another migration's kinds (two_step_required's, for one) stay
-- whichever is applied first; the list is written back in the form it had.
do $kinds$
declare
  kinds text[];
begin
  select array_agg(distinct k order by k) into kinds from (
    select (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g'))[1] as k
      from pg_constraint c where c.conrelid = 'public.workspace_audit'::regclass and c.conname = 'workspace_audit_kind_check'
    union
    select unnest(array['application_added', 'application_changed', 'application_removed',
      'assessment_changed', 'keep_from_ai_on', 'keep_from_ai_off', 'documents_changed',
      'ai_set', 'ai_cleared', 'parts_changed'])) x;
  alter table public.workspace_audit drop constraint workspace_audit_kind_check;
  execute format('alter table public.workspace_audit add constraint workspace_audit_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ', ') from unnest(kinds) k));
end $kinds$;

-- One line, when the workspace is still there.
create function app_private.note_audit(target_workspace uuid, audit_kind text, label text, audit_detail text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_audit (workspace_id, kind, actor, subject_label, detail)
  select target_workspace, audit_kind, (select auth.uid()), coalesce(label, ''), coalesce(audit_detail, '')
  where exists (select 1 from public.workspaces w where w.id = target_workspace);
end $$;

-- Applications: added, changed (only when something a person sees changed), removed.
create function app_private.audit_applications() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform app_private.note_audit(new.workspace_id, 'application_added', new.name);
  elsif tg_op = 'DELETE' then
    perform app_private.note_audit(old.workspace_id, 'application_removed', old.name);
  elsif (new.name, new.aliases, new.kind, new.access, new.ui_allowed, new.remote, new.notes)
        is distinct from (old.name, old.aliases, old.kind, old.access, old.ui_allowed, old.remote, old.notes) then
    perform app_private.note_audit(new.workspace_id, 'application_changed', new.name,
      case when new.name is distinct from old.name then old.name else '' end);
  end if;
  return null;
end $$;
create trigger workspace_applications_audit after insert or update or delete on public.workspace_applications
  for each row execute function app_private.audit_applications();

-- Assessment settings and "Keep from AI", which share a row.
create function app_private.audit_workspace_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  was_assessment jsonb := case when tg_op = 'UPDATE' then old.assessment else '{}'::jsonb end;
  was_kept boolean := case when tg_op = 'UPDATE' then old.keep_from_ai else false end;
begin
  if new.assessment is distinct from was_assessment then
    perform app_private.note_audit(new.workspace_id, 'assessment_changed', '');
  end if;
  if new.keep_from_ai is distinct from was_kept then
    perform app_private.note_audit(new.workspace_id, case when new.keep_from_ai then 'keep_from_ai_on' else 'keep_from_ai_off' end, '');
  end if;
  return null;
end $$;
create trigger workspace_settings_audit after insert or update on public.workspace_settings
  for each row execute function app_private.audit_workspace_settings();

-- How documents look (the branding and each document's layout).
create function app_private.audit_document_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  was jsonb := case when tg_op = 'UPDATE' then old.settings else '{}'::jsonb end;
begin
  if new.settings is distinct from was then
    perform app_private.note_audit(new.workspace_id, 'documents_changed', '');
  end if;
  return null;
end $$;
create trigger document_settings_audit after insert or update on public.document_settings
  for each row execute function app_private.audit_document_settings();

-- The AI provider. The names are the product's own (domain/ai/providers.ts, AI_PROVIDERS; the test compares them).
create function app_private.ai_provider_label(p text) returns text
language sql immutable set search_path = '' as $$
  select case p
    when 'openai' then 'OpenAI'
    when 'azure_openai' then 'Azure OpenAI'
    when 'anthropic' then 'Anthropic'
    when 'openai_compatible' then 'OpenAI-compatible endpoint'
    when 'bedrock' then 'Amazon Bedrock (Claude)'
    when 'mistral' then 'Mistral AI'
    else p end
$$;

-- A save (set_workspace_ai writes the choice and moves updated_at; journey-ai's notes of use and of a test move only
-- last_*, and write nothing here), or a clear.
create function app_private.audit_workspace_ai() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform app_private.note_audit(old.workspace_id, 'ai_cleared', '');
  elsif tg_op = 'INSERT' or (new.provider, new.model, new.endpoint, new.key_hint, new.updated_at)
        is distinct from (old.provider, old.model, old.endpoint, old.key_hint, old.updated_at) then
    perform app_private.note_audit(new.workspace_id, 'ai_set', app_private.ai_provider_label(new.provider),
      'model ' || new.model || case when tg_op = 'INSERT' or new.key_hint is distinct from old.key_hint then ', with a new key' else '' end);
  end if;
  return null;
end $$;
create trigger workspace_ai_settings_audit after insert or update or delete on public.workspace_ai_settings
  for each row execute function app_private.audit_workspace_ai();

-- The parts of Avala OS, by the set-up's name (domain/workspace/modules.ts, PLANS; the test compares them).
create function app_private.audit_organization_modules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  w uuid;
  plan text := case array_to_string(new.modules, ',')
    when 'assess,documents,board' then 'The full journey'
    when 'assess,documents' then 'Assess and Documents'
    when 'assess' then 'Assess'
    when 'board' then 'The Delivery board on its own'
    else array_to_string(new.modules, ', ') end;
begin
  if new.modules is distinct from old.modules then
    for w in select id from public.workspaces where organization_id = new.id loop
      perform app_private.note_audit(w, 'parts_changed', new.name, plan);
    end loop;
  end if;
  return null;
end $$;
create trigger organizations_audit_modules after update of modules on public.organizations
  for each row execute function app_private.audit_organization_modules();

revoke all on function app_private.note_audit(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function app_private.audit_applications() from public, anon, authenticated, service_role;
revoke all on function app_private.audit_workspace_settings() from public, anon, authenticated, service_role;
revoke all on function app_private.audit_document_settings() from public, anon, authenticated, service_role;
revoke all on function app_private.ai_provider_label(text) from public, anon, authenticated, service_role;
revoke all on function app_private.audit_workspace_ai() from public, anon, authenticated, service_role;
revoke all on function app_private.audit_organization_modules() from public, anon, authenticated, service_role;
