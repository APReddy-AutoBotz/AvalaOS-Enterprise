-- The heaviest screens' reads, timed on the made-up organization of fill.sql (supabase/scratch/load/README.md).
--
-- Each read is the statement the Supabase store (journey/store/supabaseStore.ts) or a function sends, written as
-- PostgREST builds it from the store's call: the same table, columns, filters and order, inside the json_agg that
-- PostgREST wraps every answer in. A list call (`.from(t).select(...)`) becomes a select; an `.rpc(f)` becomes a
-- call of f. Each runs as made-up person 1, an editor of workspace 1, with the row rules in force (role
-- authenticated and the session's claims, as PostgREST sets them); the weekday email's input runs as the service
-- role, as journey-notify calls it.
--
-- A read the screen makes once per process (or per project, source, work item or version) is run for every one
-- in workspace 1, so its time is the screen's. Each statement runs once to warm, then is timed with
-- EXPLAIN (ANALYZE): the database's own time, without the network. Everything runs in one transaction that is
-- rolled back, so the weekday email's input (which writes settings for people who have none) leaves nothing.
--
-- Placeholders: {w} the workspace, {p} a process, {r} its current revision (the working draft, else the approved
-- one), {a} its approved revision, {j} a project, {s} a source, {i} a work item, {v} an approved version, {me} person 1.

\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;

create temp table reads (screen text, ord int, label text, per text, as_service boolean default false, q text);
insert into reads (screen, ord, label, per, q) values
-- My work (journey/pages/MyWorkPage.tsx, loadProcessFacts in journey/processFacts.ts)
('My work', 1, 'listProcesses', 'once', $q$select id, workspace_id, name, description, updated_at, analyst_id, architect_id, approver_id from public.processes where workspace_id = '{w}' and archived_at is null order by updated_at desc$q$),
('My work', 2, 'listProjects', 'once', $q$select id, name, description from public.delivery_projects where workspace_id = '{w}' and archived_at is null order by created_at$q$),
('My work', 3, 'listMembers (members)', 'once', $q$select user_id, role from public.workspace_members where workspace_id = '{w}'$q$),
('My work', 4, 'listMembers (names)', 'once', $q$select id, display_name from public.profiles where id in (select user_id from public.workspace_members where workspace_id = '{w}')$q$),
('My work', 5, 'getSettings', 'once', $q$select assessment, updated_at from public.workspace_settings where workspace_id = '{w}'$q$),
('My work', 6, 'listWorkItems', 'project', $q$select id, project_id, parent_id, item_type, title, description, acceptance_criteria, status, priority, owner_id, estimate_hours, start_date, due_date, process_id, step_ids, details, updated_at, sort_order, labels, sprint_id from public.delivery_work_items where project_id = '{j}' order by sort_order$q$),
('My work', 7, 'version_states', 'once', $q$select * from public.version_states('{w}', null)$q$),
('My work', 8, 'listRevisions', 'process', $q$select id, rev_no, state, edit_seq, model_hash, based_on, created_at, updated_at, approved_at, approved_by from public.process_model_revisions where process_id = '{p}' order by rev_no desc$q$),
('My work', 9, 'getModel', 'process', $q$select model from public.process_model_revisions where id = '{r}'$q$),
('My work', 10, 'listProposals', 'process', $q$select derivation_key, item_type, parent_key, title, description, acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order, confirmed_work_item_id, base_hash, updated_at from public.work_item_proposals where process_id = '{p}' and derivation_key is not null order by sort_order$q$),
('My work', 11, 'getAssessmentDecisions', 'process', $q$select overrides from public.assessments where process_id = '{p}' order by updated_at desc limit 1$q$),
('My work', 12, 'getSourceLook', 'process', $q$select look, dismissed, version from public.process_source_looks where process_id = '{p}'$q$),
('My work', 13, 'listSectionComments', 'process', $q$select id, doc_type, section_key, section_title, author_id, body, created_at, edited_at, resolved_at, resolved_by from public.document_comments where process_id = '{p}' order by created_at$q$),
-- Processes (journey/pages/ProcessesPage.tsx): the list, then loadProcessFacts for every process, as My work.
('Processes', 1, 'listProcesses', 'once', $q$select id, workspace_id, name, description, updated_at, analyst_id, architect_id, approver_id from public.processes where workspace_id = '{w}' and archived_at is null order by updated_at desc$q$),
('Processes', 2, 'version_states', 'once', $q$select * from public.version_states('{w}', null)$q$),
('Processes', 3, 'listMembers (members)', 'once', $q$select user_id, role from public.workspace_members where workspace_id = '{w}'$q$),
('Processes', 4, 'listMembers (names)', 'once', $q$select id, display_name from public.profiles where id in (select user_id from public.workspace_members where workspace_id = '{w}')$q$),
('Processes', 5, 'getSettings', 'once', $q$select assessment, updated_at from public.workspace_settings where workspace_id = '{w}'$q$),
('Processes', 6, 'listRevisions', 'process', $q$select id, rev_no, state, edit_seq, model_hash, based_on, created_at, updated_at, approved_at, approved_by from public.process_model_revisions where process_id = '{p}' order by rev_no desc$q$),
('Processes', 7, 'getModel', 'process', $q$select model from public.process_model_revisions where id = '{r}'$q$),
('Processes', 8, 'listProposals', 'process', $q$select derivation_key, item_type, parent_key, title, description, acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order, confirmed_work_item_id, base_hash, updated_at from public.work_item_proposals where process_id = '{p}' and derivation_key is not null order by sort_order$q$),
('Processes', 9, 'getAssessmentDecisions', 'process', $q$select overrides from public.assessments where process_id = '{p}' order by updated_at desc limit 1$q$),
('Processes', 10, 'getSourceLook', 'process', $q$select look, dismissed, version from public.process_source_looks where process_id = '{p}'$q$),
('Processes', 11, 'listSectionComments', 'process', $q$select id, doc_type, section_key, section_title, author_id, body, created_at, edited_at, resolved_at, resolved_by from public.document_comments where process_id = '{p}' order by created_at$q$),
-- The Portfolio (journey/pages/Portfolio.tsx)
('Portfolio', 1, 'getSettings', 'once', $q$select assessment, updated_at from public.workspace_settings where workspace_id = '{w}'$q$),
('Portfolio', 2, 'listRevisions', 'process', $q$select id, rev_no, state, edit_seq, model_hash, based_on, created_at, updated_at, approved_at, approved_by from public.process_model_revisions where process_id = '{p}' order by rev_no desc$q$),
('Portfolio', 3, 'getModel (latest revision)', 'process', $q$select model from public.process_model_revisions where process_id = '{p}' and rev_no = (select max(rev_no) from public.process_model_revisions where process_id = '{p}')$q$),
('Portfolio', 4, 'getAssessmentDecisions', 'process', $q$select overrides from public.assessments where process_id = '{p}' order by updated_at desc limit 1$q$),
('Portfolio', 5, 'model_history', 'process', $q$select public.model_history('{p}')$q$),
('Portfolio', 6, 'listSources', 'process', $q$select id, source_key, title, file_name, format, kind, inferred, warnings, segment_count, created_at, archived_at from public.process_sources where process_id = '{p}' order by created_at$q$),
('Portfolio', 7, 'getSourceLook', 'process', $q$select look, dismissed, version from public.process_source_looks where process_id = '{p}'$q$),
-- A board (journey/pages/BoardPage.tsx), project 1 of workspace 1
('A board', 1, 'listProjects', 'once', $q$select id, name, description from public.delivery_projects where workspace_id = '{w}' and archived_at is null order by created_at$q$),
('A board', 2, 'listMembers (members)', 'once', $q$select user_id, role from public.workspace_members where workspace_id = '{w}'$q$),
('A board', 3, 'listMembers (names)', 'once', $q$select id, display_name from public.profiles where id in (select user_id from public.workspace_members where workspace_id = '{w}')$q$),
('A board', 4, 'listSprints', 'board', $q$select id, project_id, name, goal, starts_on, ends_on, state, started_at, closed_at from public.delivery_sprints where project_id = '{j}' order by created_at$q$),
('A board', 5, 'listWorkItems', 'board', $q$select id, project_id, parent_id, item_type, title, description, acceptance_criteria, status, priority, owner_id, estimate_hours, start_date, due_date, process_id, step_ids, details, updated_at, sort_order, labels, sprint_id from public.delivery_work_items where project_id = '{j}' order by sort_order$q$),
('A board', 6, 'listRequirements', 'board process', $q$select code, requirement_type, statement, rationale, priority, acceptance_criteria, links, origin, derivation_key, state, user_edited, sort_order from public.requirements where process_id = '{p}' order by sort_order$q$),
-- A process page (journey/pages/ProcessWorkspace.tsx), opening the largest process of workspace 1
('A process page', 1, 'listWorkspaces', 'once', $q$select m.role, m.job, m.can_approve, w.id, w.name, w.organization_id, o.name, o.modules, o.created_by from public.workspace_members m left join public.workspaces w on w.id = m.workspace_id left join public.organizations o on o.id = w.organization_id where m.user_id = '{me}'$q$),
('A process page', 2, 'getProcess', 'big process', $q$select id, workspace_id, name, description, updated_at, analyst_id, architect_id, approver_id from public.processes where id = '{p}'$q$),
('A process page', 3, 'listRevisions', 'big process', $q$select id, rev_no, state, edit_seq, model_hash, based_on, created_at, updated_at, approved_at, approved_by from public.process_model_revisions where process_id = '{p}' order by rev_no desc$q$),
('A process page', 4, 'getModel', 'big process', $q$select model from public.process_model_revisions where id = '{r}'$q$),
('A process page', 5, 'listSources', 'big process', $q$select id, source_key, title, file_name, format, kind, inferred, warnings, segment_count, created_at, archived_at from public.process_sources where process_id = '{p}' order by created_at$q$),
('A process page', 6, 'listRequirements', 'big process', $q$select code, requirement_type, statement, rationale, priority, acceptance_criteria, links, origin, derivation_key, state, user_edited, sort_order from public.requirements where process_id = '{p}' order by sort_order$q$),
('A process page', 7, 'listApplications', 'once', $q$select id, name, aliases, kind, access, ui_allowed, remote, notes, updated_at, updated_by from public.workspace_applications where workspace_id = '{w}' order by name$q$),
('A process page', 8, 'listMembers (members)', 'once', $q$select user_id, role from public.workspace_members where workspace_id = '{w}'$q$),
('A process page', 9, 'listMembers (names)', 'once', $q$select id, display_name from public.profiles where id in (select user_id from public.workspace_members where workspace_id = '{w}')$q$),
('A process page', 10, 'version_states (one process)', 'big process', $q$select * from public.version_states('{w}', '{p}')$q$),
-- The workspace download (journey/pages/workspaceContent.ts): every process, source, version, board item.
('Workspace download', 1, 'listProcesses', 'once', $q$select id, workspace_id, name, description, updated_at, analyst_id, architect_id, approver_id from public.processes where workspace_id = '{w}' and archived_at is null order by updated_at desc$q$),
('Workspace download', 2, 'listSources', 'process', $q$select id, source_key, title, file_name, format, kind, inferred, warnings, segment_count, created_at, archived_at from public.process_sources where process_id = '{p}' order by created_at$q$),
('Workspace download', 3, 'listRevisions', 'process', $q$select id, rev_no, state, edit_seq, model_hash, based_on, created_at, updated_at, approved_at, approved_by from public.process_model_revisions where process_id = '{p}' order by rev_no desc$q$),
('Workspace download', 4, 'listVersions', 'process', $q$select id, number, model_revision_id, approved_at, approved_by, approved_by_name, reason, changes, kept_at, kept_by_name from public.approved_versions where process_id = '{p}' order by number desc$q$),
('Workspace download', 5, 'listRequirements', 'process', $q$select code, requirement_type, statement, rationale, priority, acceptance_criteria, links, origin, derivation_key, state, user_edited, sort_order from public.requirements where process_id = '{p}' order by sort_order$q$),
('Workspace download', 6, 'listProposals', 'process', $q$select derivation_key, item_type, parent_key, title, description, acceptance_criteria, step_ids, requirement_codes, state, rejected_reason, user_edited, sort_order, confirmed_work_item_id, base_hash, updated_at from public.work_item_proposals where process_id = '{p}' and derivation_key is not null order by sort_order$q$),
('Workspace download', 7, 'listSectionComments', 'process', $q$select id, doc_type, section_key, section_title, author_id, body, created_at, edited_at, resolved_at, resolved_by from public.document_comments where process_id = '{p}' order by created_at$q$),
('Workspace download', 8, 'listTestEdits', 'process', $q$select case_code, fields, set_aside, base_hash, updated_by, updated_at from public.test_case_edits where process_id = '{p}'$q$),
('Workspace download', 9, 'getAssessmentDecisions', 'process', $q$select overrides from public.assessments where process_id = '{p}' order by updated_at desc limit 1$q$),
('Workspace download', 10, 'model_history', 'process', $q$select public.model_history('{p}')$q$),
('Workspace download', 11, 'getSourceSegments', 'source', $q$select segments from public.process_sources where id = '{s}'$q$),
('Workspace download', 12, 'getModel (working draft)', 'process', $q$select model from public.process_model_revisions where id = '{r}'$q$),
('Workspace download', 13, 'getVersion', 'version', $q$select id, number, model_revision_id, approved_at, approved_by, approved_by_name, reason, changes, kept_at, kept_by_name, workspace_id, documents, look_fingerprint from public.approved_versions where id = '{v}'$q$),
('Workspace download', 14, 'getModel (approved version)', 'version', $q$select model from public.process_model_revisions where id = (select model_revision_id from public.approved_versions where id = '{v}')$q$),
('Workspace download', 15, 'listSprints', 'project', $q$select id, project_id, name, goal, starts_on, ends_on, state, started_at, closed_at from public.delivery_sprints where project_id = '{j}' order by created_at$q$),
('Workspace download', 16, 'listWorkItems', 'project', $q$select id, project_id, parent_id, item_type, title, description, acceptance_criteria, status, priority, owner_id, estimate_hours, start_date, due_date, process_id, step_ids, details, updated_at, sort_order, labels, sprint_id from public.delivery_work_items where project_id = '{j}' order by sort_order$q$),
('Workspace download', 17, 'listComments', 'item', $q$select id, work_item_id, author_id, body, created_at, edited_at from public.delivery_work_item_comments where work_item_id = '{i}' order by created_at$q$),
('Workspace download', 18, 'listItemHistory', 'item', $q$select id, work_item_id, actor_id, kind, field, old_value, new_value, created_at from public.delivery_work_item_events where work_item_id = '{i}' order by id desc limit 200$q$);
-- The weekday email's input (journey-notify), every workspace of every organization at once, as the service role.
insert into reads (screen, ord, label, per, as_service, q) values
('Weekday email', 1, 'needs_digest_input', 'once', true, $q$select public.needs_digest_input()$q$);
-- My work, Processes and the Portfolio in one read (migration process_list_facts; third chat, block 2 of 12 to 13 December 2026).
insert into reads (screen, ord, label, per, q) values ('The three lists, in one read', 1, 'process_list_facts', 'once', $q$select * from public.process_list_facts('{w}')$q$);

-- What each kind of read runs over, in workspace 1.
create temp table targets as
select 'process'::text as per, p.id::text as p, coalesce(w.id, a.id)::text as r, null::text as j, null::text as s, null::text as i, null::text as v
  from public.processes p
  left join lateral (select id from public.process_model_revisions where process_id = p.id and state = 'working' order by rev_no desc limit 1) w on true
  left join lateral (select id from public.process_model_revisions where process_id = p.id and state = 'approved' order by rev_no desc limit 1) a on true
 where p.workspace_id = md5('ws1')::uuid;
insert into targets (per, p, r)
select 'big process', p, r from targets t
 where per = 'process' and p = (select p.id::text from public.processes p join public.process_model_revisions m on m.process_id = p.id
                                 where p.workspace_id = md5('ws1')::uuid order by octet_length(m.model::text) desc limit 1);
insert into targets (per, j) select 'project', id::text from public.delivery_projects where workspace_id = md5('ws1')::uuid;
insert into targets (per, j) select 'board', id::text from public.delivery_projects where id = md5('prj1-1')::uuid;
insert into targets (per, p) select distinct 'board process', process_id::text from public.delivery_work_items where project_id = md5('prj1-1')::uuid and process_id is not null;
insert into targets (per, s) select 'source', s.id::text from public.process_sources s where s.workspace_id = md5('ws1')::uuid;
insert into targets (per, v) select 'version', v.id::text from public.approved_versions v where v.workspace_id = md5('ws1')::uuid;
insert into targets (per, i) select 'item', i.id::text from public.delivery_work_items i where i.workspace_id = md5('ws1')::uuid;
insert into targets (per) values ('once');

create temp table timed (screen text, ord int, label text, per text, ms numeric, rows bigint, bytes bigint, seq text[]);

-- Run one read as person 1 (or the service role): its answer's size and rows first (which also warms it), then
-- its time. Returns its time, rows, the size of the answer PostgREST would send, and the tables it read whole.
create or replace function pg_temp.measure(sql text, as_service boolean) returns table (ms numeric, rows bigint, bytes bigint, seq text[])
language plpgsql as $$
declare plan jsonb; wrapped text := format('select coalesce(json_agg(t), %L) from (%s) t', '[]', sql); size bigint; n bigint;
begin
  if as_service then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    execute 'set local role service_role';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', md5('person1')::uuid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  execute format('select octet_length((%s)::text)', wrapped) into size;
  execute format('select count(*) from (%s) t', sql) into n;
  execute 'explain (analyze, format json) ' || wrapped into plan;
  execute 'reset role';
  return query select round((plan -> 0 ->> 'Execution Time')::numeric, 2),
    n,
    size,
    array(select distinct x #>> '{}' from jsonb_path_query(plan, '$.** ? (@."Node Type" == "Seq Scan")."Relation Name"') x);
end $$;

do $$
declare rd record; tg record; m record; sql text;
begin
  for rd in select * from reads order by screen, ord loop
    for tg in select * from targets where per = rd.per loop
      sql := replace(replace(replace(replace(replace(replace(replace(replace(rd.q,
        '{w}', md5('ws1')::uuid::text), '{me}', md5('person1')::uuid::text),
        '{p}', coalesce(tg.p, '')), '{r}', coalesce(tg.r, '')), '{j}', coalesce(tg.j, '')),
        '{s}', coalesce(tg.s, '')), '{i}', coalesce(tg.i, '')), '{v}', coalesce(tg.v, ''));
      select * into m from pg_temp.measure(sql, rd.as_service);
      insert into timed values (rd.screen, rd.ord, rd.label, rd.per, m.ms, m.rows, m.bytes, m.seq);
    end loop;
  end loop;
end $$;

-- One line per read: how many requests, the database's time in all and at most, rows, the answer's size, and any
-- table read whole.
\pset format unaligned
\pset fieldsep '\t'
\pset footer off
select screen, ord, label, per, count(*) as requests, sum(ms) as total_ms, max(ms) as max_ms,
       sum(rows) as rows, sum(bytes) as bytes, (select string_agg(distinct x, ', ') from timed t2, unnest(t2.seq) x where t2.screen = t.screen and t2.ord = t.ord) as read_whole
  from timed t group by screen, ord, label, per order by screen, ord;

rollback;
