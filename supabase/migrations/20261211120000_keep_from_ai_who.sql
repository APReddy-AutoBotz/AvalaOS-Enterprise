-- Who switched "Keep what people type, say or note away from the AI" on or off, and when (the owner's yes to #383,
-- choice 4A, 11 December 2026; first chat). Stands on keep_from_ai (#383), which adds the setting itself.
-- Not applied: a rolled-back trial, then the owner's yes.
--
-- The row's own updated_by and updated_at move whenever an admin saves the assessment settings too, so they cannot
-- say who switched this. Two columns of its own, set by the database alone: on a change of the setting, the person
-- signed in and the time; on any other write, what they were (a browser cannot write them). Off with no change ever
-- made leaves both empty. Deleting a person's account clears who, and nothing else.
alter table public.workspace_settings
  add column keep_from_ai_by uuid references auth.users (id) on delete set null,
  add column keep_from_ai_at timestamptz;
create index workspace_settings_keep_from_ai_by_idx on public.workspace_settings (keep_from_ai_by);

-- Runs as its owner so it may look in auth.users: when a person's account is deleted, the database clears who on
-- this row (on delete set null), and that clearing must stand; a browser cannot clear a person who still exists.
create function app_private.stamp_keep_from_ai() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.keep_from_ai then
      new.keep_from_ai_by := auth.uid();
      new.keep_from_ai_at := now();
    else
      new.keep_from_ai_by := null;
      new.keep_from_ai_at := null;
    end if;
  elsif new.keep_from_ai is distinct from old.keep_from_ai then
    new.keep_from_ai_by := auth.uid();
    new.keep_from_ai_at := now();
  else
    new.keep_from_ai_at := old.keep_from_ai_at;
    new.keep_from_ai_by := case
      when old.keep_from_ai_by is null or exists (select 1 from auth.users u where u.id = old.keep_from_ai_by) then old.keep_from_ai_by
      end;
  end if;
  return new;
end $$;

-- A trigger function, never called directly (new functions start closed since app_private_execute; said again here).
revoke all on function app_private.stamp_keep_from_ai() from public, anon, authenticated;

create trigger workspace_settings_stamp_keep_from_ai
  before insert or update on public.workspace_settings
  for each row execute function app_private.stamp_keep_from_ai();

comment on column public.workspace_settings.keep_from_ai_by is 'Who last switched keep_from_ai on or off; set by the database.';
comment on column public.workspace_settings.keep_from_ai_at is 'When keep_from_ai was last switched on or off; set by the database.';
