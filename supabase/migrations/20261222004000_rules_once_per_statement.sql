-- The row rules ask for the person's workspaces once per statement (long day of 12 to 13 December 2026, first chat,
-- block 5; finding 6 of the load check, #431). A FILE ONLY until the owner's yes, after a rolled-back trial with
-- supabase/tests/rules_once_per_statement.sql. Named 20261222004000, after the last file the live database recorded,
-- so files and the live record keep one order (was 20261212140000): it rewrites the rules as they are when it runs.
--
-- Every rule on a table of workspace content called app_private.is_workspace_member, can_edit_workspace or
-- is_workspace_admin with the row's workspace, so the database looked the person's membership up once per row it
-- read: about 5 microseconds a row on the load check (a board's 1,200 rows of history: 0.1 ms without the rules,
-- 5.7 ms with them). Now each rule compares the row's workspace with the person's workspaces, read once per statement:
--   app_private.member_workspaces()  every workspace the person belongs to      (as is_workspace_member)
--   app_private.edit_workspaces()    those where the person is admin or editor  (as can_edit_workspace)
--   app_private.admin_workspaces()   those where the person is admin            (as is_workspace_admin)
-- Written as (select …) in a rule, each is an InitPlan: one lookup for the statement, whatever the number of rows.
-- Same answers as the helpers, which stay as they are: the functions acting with the owner's rights still call them.
--
-- The rules are rewritten from what they are now, not retyped: each rule's condition has every call of the three
-- helpers replaced, and nothing else. A rule that calls none is left as it is. A rule added later compares the row's
-- workspace with the list in the same way: the test fails for one that calls a helper.

create function app_private.member_workspaces() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}') from public.workspace_members m where m.user_id = (select auth.uid());
$$;

create function app_private.edit_workspaces() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}') from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role in ('admin', 'editor');
$$;

create function app_private.admin_workspaces() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}') from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role = 'admin';
$$;

-- A row rule runs with the rights of the signed-in person, so they must be able to call these, as they can the
-- three helpers (the rule of 11 December 2026: never revoke EXECUTE from authenticated on a function a rule calls).
-- New functions start closed (app_private_execute); visitors get nothing, as for the helpers.
revoke all on function app_private.member_workspaces() from public, anon;
revoke all on function app_private.edit_workspaces() from public, anon;
revoke all on function app_private.admin_workspaces() from public, anon;
grant execute on function app_private.member_workspaces() to authenticated, service_role;
grant execute on function app_private.edit_workspaces() to authenticated, service_role;
grant execute on function app_private.admin_workspaces() to authenticated, service_role;

do $rules$
declare
  r record;
  q text; c text; changed int := 0;
begin
  for r in
    select pol.polname as name, cls.relname as tab, pg_get_expr(pol.polqual, pol.polrelid) as qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) as chk
    from pg_policy pol join pg_class cls on cls.oid = pol.polrelid join pg_namespace ns on ns.oid = cls.relnamespace
    where ns.nspname = 'public'
  loop
    q := r.qual; c := r.chk;
    q := regexp_replace(q, 'app_private\.is_workspace_member\(([a-z_]+)\)', '(\1 = any ((select app_private.member_workspaces())::uuid[]))', 'g');
    q := regexp_replace(q, 'app_private\.can_edit_workspace\(([a-z_]+)\)', '(\1 = any ((select app_private.edit_workspaces())::uuid[]))', 'g');
    q := regexp_replace(q, 'app_private\.is_workspace_admin\(([a-z_]+)\)', '(\1 = any ((select app_private.admin_workspaces())::uuid[]))', 'g');
    c := regexp_replace(c, 'app_private\.is_workspace_member\(([a-z_]+)\)', '(\1 = any ((select app_private.member_workspaces())::uuid[]))', 'g');
    c := regexp_replace(c, 'app_private\.can_edit_workspace\(([a-z_]+)\)', '(\1 = any ((select app_private.edit_workspaces())::uuid[]))', 'g');
    c := regexp_replace(c, 'app_private\.is_workspace_admin\(([a-z_]+)\)', '(\1 = any ((select app_private.admin_workspaces())::uuid[]))', 'g');
    if q is distinct from r.qual or c is distinct from r.chk then
      execute format('alter policy %I on public.%I', r.name, r.tab)
        -- Concatenation, not format(): format() writes a missing condition as nothing, which would give "using ()".
        || coalesce(' using (' || q || ')', '') || coalesce(' with check (' || c || ')', '');
      changed := changed + 1;
    end if;
  end loop;
  -- Nothing left calling a helper once per row; the test says the same from the catalogue.
  if exists (select 1 from pg_policies where schemaname = 'public'
             and coalesce(qual, '') || coalesce(with_check, '') ~ 'app_private\.(is_workspace_member|can_edit_workspace|is_workspace_admin)\(') then
    raise exception 'A rule still calls a membership helper once per row';
  end if;
  raise notice 'rules rewritten: %', changed;
end $rules$;
