-- The team's own status columns on a board (third chat, block 3 of the review of 12 December 2026; the plan is
-- `claude/plan-board-columns-13-dec.md` in the project; the rule is domain/workitems/columns.ts). A FILE ONLY until
-- the owner's yes. Its screens (journey/pages/BoardColumns.tsx, 19 December 2026) read the new column where it exists
-- and offer no Columns setting where it does not (the store reads the boards as before), and every board keeps the
-- eight columns until its team sets its own, so the app works the same before it is applied. Named 20261219004000,
-- after the last file the live database recorded, so files and the live record keep one order (was 20261212150000).
--
-- A board's columns are `delivery_projects.board_columns`: null for the eight of today, else a list of
-- {key, label, kind, retired?}. The kind ('todo', 'working', 'done', 'held') decides what counts as finished. A column
-- is never removed, only retired (the history names a status by its key), and a retired column holds no item. Every
-- existing board starts from the eight, so its columns always keep the eight keys.
--
-- An item's status must be a column the board shows. A new item written with the default 'todo' on a board that has
-- retired its "To do" goes to the board's first column, so every writer of today (the board, confirm_proposals, the
-- import) keeps working. Completing a sprint moves what is not of a done kind.

-- The shape, as the rule checks it (`checkColumns`): 2 to 12 columns shown, 30 kept, keys of lower-case letters, digits
-- and _, each once; names tidied, 1 to 40 characters, each once among those shown; the first shown not started; one
-- at least done. A CHECK constraint calls it, with the rights of the person writing: granted to signed-in people.
create function app_private.board_columns_ok(c jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select c is null or (
    jsonb_typeof(c) = 'array'
    and jsonb_array_length(c) <= 30
    and not exists (
      select 1 from jsonb_array_elements(c) e
      where jsonb_typeof(e) <> 'object'
         or coalesce(e ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,39}$'
         or coalesce(e ->> 'kind', '') not in ('todo', 'working', 'done', 'held')
         or jsonb_typeof(e -> 'label') is distinct from 'string'
         or length(e ->> 'label') not between 1 and 40
         or e ->> 'label' <> btrim(regexp_replace(e ->> 'label', '\s+', ' ', 'g'))
         or (e ? 'retired' and jsonb_typeof(e -> 'retired') <> 'boolean'))
    and (select count(distinct e ->> 'key') = count(*) from jsonb_array_elements(c) e)
    and (select count(*) between 2 and 12 and count(distinct lower(e ->> 'label')) = count(*)
           from jsonb_array_elements(c) e where not coalesce(e -> 'retired' = 'true'::jsonb, false))
    and (select e ->> 'kind' = 'todo' from jsonb_array_elements(c) with ordinality x(e, i)
           where not coalesce(e -> 'retired' = 'true'::jsonb, false) order by i limit 1)
    and exists (select 1 from jsonb_array_elements(c) e where e ->> 'kind' = 'done' and not coalesce(e -> 'retired' = 'true'::jsonb, false))
  );
$$;
revoke all on function app_private.board_columns_ok(jsonb) from public, anon;
grant execute on function app_private.board_columns_ok(jsonb) to authenticated;

-- The eight of today, as the rule's DEFAULT_COLUMNS gives them.
create function app_private.default_board_columns() returns jsonb
language sql immutable set search_path = '' as $$
  select '[{"key":"todo","label":"To do","kind":"todo"},{"key":"in_progress","label":"In progress","kind":"working"},{"key":"in_review","label":"In review","kind":"working"},{"key":"testing","label":"Testing","kind":"working"},{"key":"ready_for_release","label":"Ready for release","kind":"working"},{"key":"done","label":"Done","kind":"done"},{"key":"blocked","label":"Blocked","kind":"held"},{"key":"on_hold","label":"On hold","kind":"held"}]'::jsonb;
$$;
revoke all on function app_private.default_board_columns() from public, anon;
grant execute on function app_private.default_board_columns() to authenticated;

alter table public.delivery_projects
  add column board_columns jsonb,
  add constraint delivery_projects_board_columns_ok check (app_private.board_columns_ok(board_columns));

comment on column public.delivery_projects.board_columns is
  'The board''s own status columns ({key, label, kind, retired?}); null for the eight of today (domain/workitems/columns.ts).';

-- What a status counts as on a board: its column's kind, or null for a status the board does not know. With the
-- caller's rights (a member reads their board): close_sprint calls it.
create function app_private.status_kind(project uuid, status text) returns text
language sql stable set search_path = '' as $$
  select e ->> 'kind'
    from public.delivery_projects p, jsonb_array_elements(coalesce(p.board_columns, app_private.default_board_columns())) e
   where p.id = project and e ->> 'key' = status
   limit 1;
$$;
revoke all on function app_private.status_kind(uuid, text) from public, anon;
grant execute on function app_private.status_kind(uuid, text) to authenticated;

-- Changing a board's columns: none removed, and none retired while it holds an item. Runs as the table's owner, so it
-- sees every item of the board whatever the row rules let the writer see.
create function app_private.board_columns_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  before_cols jsonb := coalesce(old.board_columns, app_private.default_board_columns());
  after_cols jsonb := coalesce(new.board_columns, app_private.default_board_columns());
  gone text;
  held text;
begin
  if new.board_columns is not distinct from old.board_columns then return new; end if;
  select b ->> 'label' into gone from jsonb_array_elements(before_cols) b
   where not exists (select 1 from jsonb_array_elements(after_cols) a where a ->> 'key' = b ->> 'key') limit 1;
  if gone is not null then
    raise exception '"%" cannot be removed, only retired: the board''s history names it.', gone using errcode = '22023';
  end if;
  select a ->> 'label' into held from jsonb_array_elements(after_cols) a
   where coalesce(a -> 'retired' = 'true'::jsonb, false)
     and exists (select 1 from public.delivery_work_items w where w.project_id = new.id and w.status = a ->> 'key') limit 1;
  if held is not null then
    raise exception '"%" still holds work. Move it to another column first.', held using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function app_private.board_columns_change() from public, anon;
create trigger delivery_projects_board_columns before update of board_columns on public.delivery_projects
  for each row execute function app_private.board_columns_change();

-- An item's status: a column its board shows. A new item written with the default 'todo' on a board whose "To do"
-- is not shown goes to the board's first column.
create function app_private.work_item_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cols jsonb;
  first_key text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.project_id is not distinct from old.project_id then return new; end if;
  select coalesce(p.board_columns, app_private.default_board_columns()) into cols from public.delivery_projects p where p.id = new.project_id;
  if cols is null then return new; end if; -- the project's own link refuses it
  if exists (select 1 from jsonb_array_elements(cols) e where e ->> 'key' = new.status and not coalesce(e -> 'retired' = 'true'::jsonb, false)) then return new; end if;
  if tg_op = 'INSERT' and new.status = 'todo' then
    select e ->> 'key' into first_key from jsonb_array_elements(cols) with ordinality x(e, i)
     where not coalesce(e -> 'retired' = 'true'::jsonb, false) order by i limit 1;
    new.status := first_key;
    return new;
  end if;
  raise exception 'That column is not on this board.' using errcode = '23514';
end $$;
revoke all on function app_private.work_item_status() from public, anon;

-- The eight statuses were a CHECK of their own; the trigger holds them now, board by board.
alter table public.delivery_work_items drop constraint delivery_work_items_status_check;
create trigger delivery_work_items_status before insert or update of status, project_id on public.delivery_work_items
  for each row execute function app_private.work_item_status();

-- Completing a sprint: what is not of a done kind on its board moves, as before; done work stays with the sprint.
create or replace function public.close_sprint(target_sprint uuid, move_to uuid default null) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  s public.delivery_sprints;
  moved integer;
begin
  select * into s from public.delivery_sprints where id = target_sprint;
  if not found then raise exception 'That sprint was not found' using errcode = 'P0002'; end if;
  if not app_private.can_edit_workspace(s.workspace_id) then
    raise exception 'Only editors and admins can complete a sprint' using errcode = '42501';
  end if;
  if s.state <> 'active' then raise exception 'Only the active sprint can be completed' using errcode = '22023'; end if;
  if move_to is not null and not exists (
    select 1 from public.delivery_sprints t where t.id = move_to and t.project_id = s.project_id and t.state = 'planned'
  ) then
    raise exception 'Open work can move to a planned sprint of this project, or to the backlog' using errcode = '22023';
  end if;
  update public.delivery_work_items set sprint_id = move_to
   where sprint_id = s.id and app_private.status_kind(project_id, status) is distinct from 'done';
  get diagnostics moved = row_count;
  update public.delivery_sprints set state = 'closed' where id = s.id;
  return moved;
end $$;
revoke all on function public.close_sprint(uuid, uuid) from public, anon;
grant execute on function public.close_sprint(uuid, uuid) to authenticated;
