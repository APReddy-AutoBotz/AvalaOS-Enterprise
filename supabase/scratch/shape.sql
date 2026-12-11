-- A database's shape in one fixed form: one line per object, "<kind> <name> | <details>", sorted, so two
-- databases compare with supabase/scratch/compare-shape.mjs. It reads the catalogue only, never a row of a
-- table, so it is safe to run read-only on the live project (first chat, round 2 of 11 December 2026, block 1).
--
--   psql -X -At -f supabase/scratch/shape.sql > shape.txt
--
-- Covered, for our schemas public and app_private:
--   table       row security on, and forced
--   column      type, null or not, default; generated and identity marked
--   constraint  its definition
--   index       its definition
--   view        a hash of its definition
--   policy      (a row rule) permissive or not, command, roles, using and check
--   grant       what anon, authenticated and service_role may do on each table
--   function    arguments, result, owner, security definer, settings, which of the three roles may execute,
--               code= a hash of the body without comments and spacing, text= a hash of the body as written
--   trigger     ours, and those we put on auth.users
--   job         a scheduled job's name and hours (pg_cron; on the scratch database, its stand-in)
-- Not covered: the schemas Supabase owns (auth, storage, vault, extensions), extension versions, and column-level
-- rights. We have no types, domains or publications of our own; sequences are identity columns, marked above.
with ours as (select oid, nspname from pg_namespace where nspname in ('public', 'app_private')),
lines as (
  select format('table %s.%s | rls=%s force=%s', n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity) as line
  from pg_class c join ours n on n.oid = c.relnamespace where c.relkind in ('r', 'p')
  union all
  select format('column %s.%s.%s | %s null=%s default=%s%s', n.nspname, c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
    not a.attnotnull, coalesce(pg_get_expr(d.adbin, d.adrelid), '-'),
    case when a.attgenerated = 's' then ' generated' when a.attidentity in ('a', 'd') then ' identity' else '' end)
  from pg_attribute a join pg_class c on c.oid = a.attrelid join ours n on n.oid = c.relnamespace
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
  union all
  select format('constraint %s.%s.%s | %s', n.nspname, c.relname, k.conname, pg_get_constraintdef(k.oid))
  from pg_constraint k join pg_class c on c.oid = k.conrelid join ours n on n.oid = c.relnamespace
  union all
  select format('index %s.%s.%s | %s', n.nspname, c.relname, i.relname, pg_get_indexdef(i.oid))
  from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class c on c.oid = x.indrelid join ours n on n.oid = c.relnamespace
  union all
  select format('view %s.%s | %s', n.nspname, c.relname, md5(pg_get_viewdef(c.oid)))
  from pg_class c join ours n on n.oid = c.relnamespace where c.relkind in ('v', 'm')
  union all
  select format('policy %s.%s.%s | %s %s to=%s using=%s check=%s', p.schemaname, p.tablename, p.policyname, p.permissive, p.cmd,
    array_to_string(array(select unnest(p.roles) order by 1), ','), coalesce(p.qual, '-'), coalesce(p.with_check, '-'))
  from pg_policies p where p.schemaname in ('public', 'app_private')
  union all
  select format('grant %s.%s.%s | %s', n.nspname, c.relname, r.rolname,
    coalesce(nullif(concat_ws(',', case when has_table_privilege(r.oid, c.oid, 'select') then 'select' end,
      case when has_table_privilege(r.oid, c.oid, 'insert') then 'insert' end,
      case when has_table_privilege(r.oid, c.oid, 'update') then 'update' end,
      case when has_table_privilege(r.oid, c.oid, 'delete') then 'delete' end,
      case when has_table_privilege(r.oid, c.oid, 'truncate') then 'truncate' end), ''), '-'))
  from pg_class c join ours n on n.oid = c.relnamespace
  cross join (select oid, rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) r
  where c.relkind in ('r', 'p', 'v', 'm')
  union all
  select format('function %s.%s(%s) | returns %s owner=%s definer=%s config=%s execute=%s code=%s text=%s', n.nspname, p.proname,
    pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid), pg_get_userbyid(p.proowner), p.prosecdef,
    coalesce(array_to_string(array(select unnest(p.proconfig) order by 1), ';'), '-'),
    coalesce(nullif(concat_ws(',',
      case when has_function_privilege('anon', p.oid, 'execute') then 'anon' end,
      case when has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated' end,
      case when has_function_privilege('service_role', p.oid, 'execute') then 'service_role' end), ''), '-'),
    md5(btrim(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))), md5(p.prosrc))
  from pg_proc p join ours n on n.oid = p.pronamespace where p.prokind in ('f', 'p')
  union all
  select format('trigger %s.%s.%s | %s', n.nspname, c.relname, t.tgname, pg_get_triggerdef(t.oid))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal and (n.nspname in ('public', 'app_private') or (n.nspname = 'auth' and c.relname = 'users'))
  union all
  select format('job %s | %s', j.jobname, j.schedule) from cron.job j
)
select line from lines order by line collate "C";
