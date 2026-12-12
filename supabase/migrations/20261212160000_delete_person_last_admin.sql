-- A person asks to be deleted (the privacy page, "How long we keep it, and deletion"): the owner deletes their account
-- in Supabase (Authentication -> Users -> Delete user), which deletes the row in auth.users. Runbook:
-- claude/runbook-delete-a-person-12-dec.md. Proven on the scratch database by supabase/tests/delete_person.sql.
-- Not applied: a rolled-back trial, then the owner's yes.
--
-- What deleting an account already does, before this migration: the person's own rows go with it (profile,
-- memberships, notification settings, digest state, AI call starts, platform owner); the columns with a foreign key
-- that name them on shared content are cleared (on delete set null); the content itself stays. Two faults, found on
-- the scratch database on 12 December 2026:
--   1. Deleting the account of a person named twice on one process (analyst and approver, say) failed, and nothing
--      was deleted: the database clears one name at a time, and the check that a named person is a member
--      (check_process_people, migration process_people) looked again at the name not cleared yet, whose membership
--      had already gone. Supabase shows "Database error deleting user".
--   2. Deleting the account of a person who had written a comment on a board item or a document, or resolved one,
--      failed the same way: each comment's rule puts its author (and who resolved it) back on every change, so the
--      database's clearing was undone and the link then pointed to an account that was gone.
--   3. The cascade removed a membership without the check remove_member makes, so deleting the only admin of a
--      workspace left it with no admin, and nobody could then invite, change roles or set it up.
--
-- After it:
--   1. The check looks only at a name being set (a new row, or a name changed to a person), so clearing names one at
--      a time passes, and naming someone outside the workspace is still refused.
--   2. The two comment rules let the database's own clearing of a deleted person through, as the Discovery session's
--      rule already does (migration discovery_sessions): a change made inside another (pg_trigger_depth() > 1) that
--      only clears the author or who resolved, and changes nothing else, passes as it is. A person's own edit is
--      unchanged: the author still cannot be changed or cleared, and the text and resolving keep their rules.
--   3. Deleting an account that is the last admin of a workspace that still exists is refused, with the workspace
--      named, and nothing is deleted. The owner first makes someone else an admin there, or deletes the workspace if
--      the customer asked for that too. Deleting a workspace or an organization is unchanged: the workspace goes
--      first, so its members are no longer guarded.
create or replace function app_private.check_process_people() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
begin
  foreach who in array array[
    case when tg_op = 'INSERT' or new.analyst_id is distinct from old.analyst_id then new.analyst_id end,
    case when tg_op = 'INSERT' or new.architect_id is distinct from old.architect_id then new.architect_id end,
    case when tg_op = 'INSERT' or new.approver_id is distinct from old.approver_id then new.approver_id end] loop
    if who is not null and not exists (select 1 from public.workspace_members m where m.workspace_id = new.workspace_id and m.user_id = who) then
      raise exception 'That person is not a member of this workspace' using errcode = '23514';
    end if;
  end loop;
  return new;
end $$;

create or replace function app_private.comment_rules() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- The database clearing a deleted person's account (on delete set null) passes as it is.
  if pg_trigger_depth() > 1 and old.author_id is not null and new.author_id is null
     and (to_jsonb(new) - 'author_id') = (to_jsonb(old) - 'author_id') then
    return new;
  end if;
  new.workspace_id := old.workspace_id;
  new.work_item_id := old.work_item_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if new.body is distinct from old.body then new.edited_at := now(); else new.edited_at := old.edited_at; end if;
  return new;
end $$;

create or replace function app_private.document_comment_rules() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- The database clearing a deleted person's account (on delete set null) passes as it is: the author, or who
  -- resolved it, goes from someone to nobody, and nothing else changes.
  if pg_trigger_depth() > 1
     and (new.author_id is not distinct from old.author_id or (old.author_id is not null and new.author_id is null))
     and (new.resolved_by is not distinct from old.resolved_by or (old.resolved_by is not null and new.resolved_by is null))
     and (new.author_id is distinct from old.author_id or new.resolved_by is distinct from old.resolved_by)
     and (to_jsonb(new) - 'author_id' - 'resolved_by') = (to_jsonb(old) - 'author_id' - 'resolved_by') then
    return new;
  end if;
  new.workspace_id := old.workspace_id;
  new.process_id := old.process_id;
  new.doc_type := old.doc_type;
  new.section_key := old.section_key;
  new.section_title := old.section_title;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if new.body is distinct from old.body then
    if old.author_id is distinct from (select auth.uid()) then raise exception 'Only the author changes a comment''s text.' using errcode = '42501'; end if;
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  if (new.resolved_at is null) is distinct from (old.resolved_at is null) then
    if old.author_id is distinct from (select auth.uid()) and not app_private.can_edit_workspace(old.workspace_id) then
      raise exception 'Only the author or an editor resolves a comment.' using errcode = '42501';
    end if;
    if new.resolved_at is null then new.resolved_by := null; else new.resolved_at := now(); new.resolved_by := (select auth.uid()); end if;
  else
    new.resolved_at := old.resolved_at;
    new.resolved_by := old.resolved_by;
  end if;
  return new;
end $$;

create function app_private.refuse_last_admin_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  alone text;
begin
  select string_agg(format('"%s" (%s)', w.name, w.id), ', ' order by w.name) into alone
  from public.workspace_members m
  join public.workspaces w on w.id = m.workspace_id
  where m.user_id = old.id and m.role = 'admin'
    and not exists (
      select 1 from public.workspace_members o
      where o.workspace_id = m.workspace_id and o.role = 'admin' and o.user_id <> old.id);
  if alone is not null then
    raise exception 'LAST_ADMIN: this account is the only admin of %; make someone else an admin there first, or delete the workspace', alone
      using errcode = '23514';
  end if;
  return old;
end;
$$;
revoke all on function app_private.refuse_last_admin_delete() from public, anon, authenticated;

create trigger refuse_last_admin_delete
  before delete on auth.users
  for each row execute function app_private.refuse_last_admin_delete();
