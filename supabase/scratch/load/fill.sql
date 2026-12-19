-- A made-up organization at a real size, for the load check (supabase/scratch/load/README.md). Every name,
-- address and word in it is made up. Run as the scratch server's superuser on a scratch database built from the
-- migrations, never on the live project: load/run.sh refuses any host that is not local.
--
-- The rows are written with triggers off (session_replication_role = replica), as a restore would write them:
-- the guards that refuse a write not made by a signed-in member would refuse every row here. So the foreign
-- keys are not checked while filling; the checks at the end count every link that points nowhere and stop the
-- run if one does.
--
-- Sizes (the review's, claude/review-and-overnight-round-2-12-dec.md): 50 people, 10 workspaces, 300 processes
-- with models of 18 to 150 steps, 5,405 passages in the sources (the review asked about 5,000), 4,000 work items,
-- 20,000 rows of the models' history. Also, at the same scale: 6,000 requirements, 6,000 proposals, 12,000 rows of the board's history,
-- 3,000 comments on work items, 3,000 review comments, 6,000 recorded changes.
--
-- Ids are md5 of a label, so every run gives the same rows: md5('ws' || 1)::uuid is workspace 1.

\set ON_ERROR_STOP on
set session_replication_role = replica;
set client_min_messages = warning;

create or replace function pg_temp.id(label text) returns uuid language sql immutable as $$ select md5(label)::uuid $$;
-- Made-up text of about n characters, the same for the same seed.
create or replace function pg_temp.words(seed int, n int) returns text language sql immutable as $$
  select left(string_agg(w, ' '), n) from (
    select (array['the','clerk','checks','invoice','against','order','and','records','approval','in','ledger','when',
                  'amount','exceeds','limit','manager','reviews','exception','vendor','queue','sends','note','to',
                  'team','after','match','fails','date','field','system','update','status','made-up'])[1 + ((seed * 7 + g * 13) % 33)] as w
      from generate_series(1, n / 4 + 4) g) x
$$;

-- People: 50 accounts with made-up names and addresses (example.invalid never receives mail).
insert into auth.users (id, aud, role, email, raw_user_meta_data, created_at)
select pg_temp.id('person' || i), 'authenticated', 'authenticated', format('person-%s@example.invalid', i),
       jsonb_build_object('full_name', format('Made-up person %s', i)), now() - interval '200 days'
  from generate_series(1, 50) i;
insert into public.profiles (id, display_name)
select pg_temp.id('person' || i), format('Made-up person %s', i) from generate_series(1, 50) i;

insert into public.organizations (id, name, created_by, modules)
values (pg_temp.id('org1'), 'Made-up Holdings (made up)', pg_temp.id('person1'), '{assess,documents,board}');

insert into public.workspaces (id, organization_id, name, created_by)
select pg_temp.id('ws' || w), pg_temp.id('org1'), format('Made-up workspace %s', w), pg_temp.id('person1')
  from generate_series(1, 10) w;

-- 15 people in each workspace, so each person is in 3: person p is in workspaces p, p+1 and p+2 (mod 10), with
-- person 1 an editor of workspaces 1, 2 and 3 (the reads below are made as person 1 in workspace 1).
insert into public.workspace_members (workspace_id, user_id, role, job, can_approve)
select distinct on (w, p) pg_temp.id('ws' || w), pg_temp.id('person' || p),
       case when p % 10 = 2 then 'admin' when p % 7 = 0 then 'viewer' else 'editor' end,
       (array['business_analyst','solution_architect','developer','approver'])[1 + p % 4],
       p % 4 = 3
  from generate_series(1, 50) p, generate_series(0, 2) k, lateral (select 1 + ((p - 1 + k) % 10) as w) x;

insert into public.workspace_settings (workspace_id, assessment, updated_by)
select pg_temp.id('ws' || w), '{}'::jsonb, pg_temp.id('person1') from generate_series(1, 10) w;

-- 300 processes, 30 a workspace. Process n has 20 + (n * 37) % 131 steps (20 to 150).
create temp table proc as
select n, 1 + (n - 1) / 30 as w, pg_temp.id('proc' || n) as id, 20 + (n * 37) % 131 as steps
  from generate_series(1, 300) n;
-- A person of the process's workspace, picked by number.
create or replace function pg_temp.member(w int, k int) returns uuid language sql stable as $$
  select user_id from (select m.user_id, row_number() over (order by m.user_id) r from public.workspace_members m
                        where m.workspace_id = md5('ws' || w)::uuid) x
   where r = 1 + (k % 15)
$$;
insert into public.processes (id, workspace_id, name, description, created_by, created_at, updated_at, analyst_id, architect_id, approver_id)
select id, pg_temp.id('ws' || w), format('Made-up process %s', n), pg_temp.words(n, 200), pg_temp.id('person1'),
       now() - (n || ' days')::interval, now() - ((n % 40) || ' hours')::interval,
       pg_temp.member(w, n), pg_temp.member(w, n + 1), pg_temp.member(w, n + 2)
  from proc;

-- The model: steps with their text and passages quoted, rules, exceptions and open questions in proportion.
create or replace function pg_temp.model(n int, steps int) returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'schemaVersion', 2,
    'meta', jsonb_build_object('name', format('Made-up process %s', n), 'summary', pg_temp.words(n, 300)),
    'roles', (select jsonb_agg(jsonb_build_object('id', 'R' || r, 'name', format('Made-up role %s', r))) from generate_series(1, 3 + steps / 10) r),
    'systems', (select jsonb_agg(jsonb_build_object('id', 'S' || s, 'name', format('Made-up system %s', s))) from generate_series(1, 2 + steps / 25) s),
    'events', '[]'::jsonb,
    'steps', (select jsonb_agg(jsonb_build_object(
        'id', 'ST' || s, 'name', pg_temp.words(n + s, 50), 'description', pg_temp.words(n * s, 240),
        'roleId', 'R' || (1 + s % (3 + steps / 10)), 'systemIds', jsonb_build_array('S' || (1 + s % (2 + steps / 25))),
        'inputs', jsonb_build_array(pg_temp.words(s, 30)), 'outputs', jsonb_build_array(pg_temp.words(s + 1, 30)),
        'evidence', jsonb_build_array(jsonb_build_object('sourceKey', 'SRC' || (1 + s % 3), 'passage', s, 'quote', pg_temp.words(s * 3, 140))),
        'confidence', 'stated') order by s) from generate_series(1, steps) s),
    'gateways', '[]'::jsonb,
    'flows', (select jsonb_agg(jsonb_build_object('id', 'F' || s, 'from', 'ST' || s, 'to', 'ST' || (s + 1))) from generate_series(1, steps - 1) s),
    'rules', (select jsonb_agg(jsonb_build_object('id', 'BR' || s, 'text', pg_temp.words(n + s * 5, 160), 'stepIds', jsonb_build_array('ST' || s))) from generate_series(1, steps * 2 / 5) s),
    'exceptions', (select jsonb_agg(jsonb_build_object('id', 'EX' || s, 'text', pg_temp.words(n + s * 9, 160), 'stepId', 'ST' || s)) from generate_series(1, steps / 4) s),
    'dataObjects', '[]'::jsonb, 'painPoints', '[]'::jsonb, 'controls', '[]'::jsonb, 'risks', '[]'::jsonb,
    'openQuestions', (select jsonb_agg(jsonb_build_object('id', 'Q' || s, 'text', pg_temp.words(s, 120), 'status', case when s % 3 = 0 then 'answered' else 'open' end)) from generate_series(1, 2 + steps / 8) s),
    'conflicts', '[]'::jsonb)
$$;

-- Revision 1 approved for every process; revision 2 a working draft for two in three, with edits on it.
insert into public.process_model_revisions (id, workspace_id, process_id, rev_no, state, model, model_hash, edit_seq, created_by, created_at, updated_at, approved_by, approved_at)
select pg_temp.id('rev1-' || n), pg_temp.id('ws' || w), id, 1, case when n % 3 = 0 then 'approved' else 'superseded' end,
       pg_temp.model(n, greatest(20, steps - 5)), md5('m1' || n), 30, pg_temp.id('person1'),
       now() - ((n + 30) || ' days')::interval, now() - ((n + 20) || ' days')::interval,
       pg_temp.id('person1'), now() - ((n + 20) || ' days')::interval
  from proc;
-- A superseded revision 1 was followed by an approved revision 2 and a working revision 3 for two in three.
insert into public.process_model_revisions (id, workspace_id, process_id, rev_no, state, model, model_hash, edit_seq, based_on, created_by, created_at, updated_at, approved_by, approved_at)
select pg_temp.id('rev2-' || n), pg_temp.id('ws' || w), id, 2, 'approved', pg_temp.model(n, steps - 2), md5('m2' || n), 25,
       pg_temp.id('rev1-' || n), pg_temp.id('person1'), now() - ((n + 19) || ' days')::interval, now() - ((n + 10) || ' days')::interval,
       pg_temp.id('person1'), now() - ((n + 10) || ' days')::interval
  from proc where n % 3 <> 0;
insert into public.process_model_revisions (id, workspace_id, process_id, rev_no, state, model, model_hash, edit_seq, based_on, created_by, created_at, updated_at)
select pg_temp.id('rev3-' || n), pg_temp.id('ws' || w), id, 3, 'working', pg_temp.model(n, steps), null, 12,
       pg_temp.id('rev2-' || n), pg_temp.id('person1'), now() - ((n + 9) || ' days')::interval, now() - ((n % 40) || ' hours')::interval
  from proc where n % 3 <> 0;

-- 20,000 rows of the model's history, spread over the revisions.
insert into public.process_model_edits (workspace_id, process_id, revision_id, seq, patch, origin, summary, actor, created_at)
select pg_temp.id('ws' || p.w), p.id,
       case when p.n % 3 = 0 then pg_temp.id('rev1-' || p.n) when e % 3 = 0 then pg_temp.id('rev1-' || p.n) when e % 3 = 1 then pg_temp.id('rev2-' || p.n) else pg_temp.id('rev3-' || p.n) end,
       e, jsonb_build_array(jsonb_build_object('op', 'replace', 'path', '/steps/' || (e % p.steps) || '/description', 'value', pg_temp.words(e, 120))),
       (array['user','user','user','extraction','diagram'])[1 + e % 5], pg_temp.words(e + p.n, 60), pg_temp.member(p.w, e),
       now() - ((p.n + 30) || ' days')::interval + (e || ' hours')::interval
  from proc p, generate_series(1, 67) e
 where (p.n - 1) * 67 + e <= 20000;

insert into public.approved_versions (id, workspace_id, process_id, number, model_revision_id, model_hash, format, documents, fingerprints, look_fingerprint, inputs, reason, changes, approved_by, approved_by_name, approved_at, change_mark)
select pg_temp.id('ver1-' || n), pg_temp.id('ws' || w), id, 1, case when n % 3 = 0 then pg_temp.id('rev1-' || n) else pg_temp.id('rev2-' || n) end,
       md5('v' || n), 1, jsonb_build_object('format', 1, 'documents', '{}'::jsonb), '{}'::jsonb, md5('look' || w), '{}'::jsonb, null, '{}'::jsonb,
       pg_temp.id('person1'), 'Made-up person 1', now() - ((n + 10) || ' days')::interval, 0
  from proc;

-- 900 sources, three a process, holding 5,000 passages between them (1 to 11 a source), each about 400 characters.
insert into public.process_sources (id, workspace_id, process_id, source_key, title, file_name, format, kind, segments, inferred, warnings, byte_size, created_by, created_at)
select pg_temp.id('src' || p.n || '-' || s), pg_temp.id('ws' || p.w), p.id, 'SRC' || s, format('Made-up source %s of process %s', s, p.n),
       format('made-up-%s-%s.docx', p.n, s), 'docx', 'document',
       (select jsonb_agg(jsonb_build_object('id', 'P' || g, 'text', pg_temp.words(p.n * s + g, 400))) from generate_series(1, 1 + ((p.n * 3 + s) % 11)) g),
       false, '[]'::jsonb, 20000, pg_temp.id('person1'), now() - ((p.n + 40) || ' days')::interval
  from proc p, generate_series(1, 3) s;

insert into public.process_source_looks (process_id, workspace_id, look, dismissed, version, updated_by)
select id, pg_temp.id('ws' || w),
       jsonb_build_object('sources', md5('s' || n), 'questions', (select jsonb_agg(jsonb_build_object('key', 'K' || q, 'text', pg_temp.words(q + n, 160))) from generate_series(1, 20) q)),
       '[]'::jsonb, 1, pg_temp.id('person1')
  from proc;

insert into public.assessments (workspace_id, process_id, model_revision_id, model_hash, rules_version, result, overrides, computed_by)
select pg_temp.id('ws' || w), id, case when n % 3 = 0 then pg_temp.id('rev1-' || n) else pg_temp.id('rev3-' || n) end, md5('a' || n), '1',
       '{}'::jsonb, (select jsonb_agg(jsonb_build_object('key', 'D' || d, 'value', d)) from generate_series(1, 6) d), pg_temp.id('person1')
  from proc;

-- 20 requirements and 20 proposals a process.
insert into public.requirements (workspace_id, process_id, code, requirement_type, statement, rationale, priority, acceptance_criteria, links, origin, derivation_key, state, user_edited, sort_order)
select pg_temp.id('ws' || p.w), p.id, format('FR-%s', lpad(r::text, 3, '0')), 'functional', pg_temp.words(p.n + r, 200), pg_temp.words(r, 120), 'should',
       jsonb_build_array(pg_temp.words(r, 100), pg_temp.words(r + 1, 100)), jsonb_build_object('stepIds', jsonb_build_array('ST' || r)),
       'derived', 'req-' || r, 'active', false, r
  from proc p, generate_series(1, 20) r;
insert into public.work_item_proposals (workspace_id, process_id, batch_id, item_type, title, description, acceptance_criteria, step_ids, derivation_key, state, sort_order, user_edited, requirement_codes)
select pg_temp.id('ws' || p.w), p.id, pg_temp.id('batch' || p.n), case when k = 1 then 'epic' else 'story' end, pg_temp.words(p.n + k, 80),
       pg_temp.words(p.n * k, 300), jsonb_build_array(pg_temp.words(k, 100)), array['ST' || k], 'wi-' || k,
       (array['proposed','selected','edited','rejected','confirmed'])[1 + k % 4], k, false, array[format('FR-%s', lpad(k::text, 3, '0'))]
  from proc p, generate_series(1, 20) k;

-- The board: 2 projects a workspace, 200 work items a project (4,000), 6 sprints a project.
insert into public.delivery_projects (id, workspace_id, name, description, created_by, created_at)
select pg_temp.id('prj' || w || '-' || j), pg_temp.id('ws' || w), format('Made-up project %s.%s', w, j), pg_temp.words(w + j, 100), pg_temp.id('person1'), now() - '90 days'::interval
  from generate_series(1, 10) w, generate_series(1, 2) j;
insert into public.delivery_sprints (id, workspace_id, project_id, name, goal, state, created_by, created_at)
select pg_temp.id('spr' || w || '-' || j || '-' || s), pg_temp.id('ws' || w), pg_temp.id('prj' || w || '-' || j), format('Sprint %s', s), pg_temp.words(s, 80),
       case when s < 5 then 'closed' when s = 5 then 'active' else 'planned' end, pg_temp.id('person1'), now() - ((90 - s * 14) || ' days')::interval
  from generate_series(1, 10) w, generate_series(1, 2) j, generate_series(1, 6) s;
insert into public.delivery_work_items (id, workspace_id, project_id, item_type, title, description, acceptance_criteria, status, priority, owner_id, estimate_hours, process_id, step_ids, sort_order, details, created_by, created_at, updated_at, sprint_id, labels)
select pg_temp.id('wi' || w || '-' || j || '-' || i), pg_temp.id('ws' || w), pg_temp.id('prj' || w || '-' || j),
       case when i % 20 = 1 then 'epic' when i % 7 = 0 then 'bug' else 'story' end, pg_temp.words(w * j + i, 80), pg_temp.words(i, 400),
       jsonb_build_array(pg_temp.words(i, 100), pg_temp.words(i + 2, 100)),
       (array['todo','in_progress','in_review','testing','done','done','blocked'])[1 + i % 7], (array['high','medium','low'])[1 + i % 3],
       pg_temp.member(w, i), 4 + i % 12, pg_temp.id('proc' || ((w - 1) * 30 + 1 + i % 30)), array['ST' || (1 + i % 20)], i,
       '{}'::jsonb, pg_temp.id('person1'), now() - ((200 - i / 2) || ' days')::interval, now() - ((i % 30) || ' days')::interval,
       pg_temp.id('spr' || w || '-' || j || '-' || (1 + i % 6)), array['made-up']
  from generate_series(1, 10) w, generate_series(1, 2) j, generate_series(1, 200) i;
-- The board's history: a "created" row for every item and two changes for every item (12,000).
insert into public.delivery_work_item_events (workspace_id, work_item_id, actor_id, kind, field, old_value, new_value, created_at)
select pg_temp.id('ws' || w), pg_temp.id('wi' || w || '-' || j || '-' || i), pg_temp.member(w, i + 5), 'created', null, null, null, now() - ((200 - i / 2) || ' days')::interval
  from generate_series(1, 10) w, generate_series(1, 2) j, generate_series(1, 200) i
union all
select pg_temp.id('ws' || w), pg_temp.id('wi' || w || '-' || j || '-' || i), pg_temp.member(w, i + 6), 'changed', f, 'todo', 'in_progress', now() - ((100 - i / 4) || ' days')::interval
  from generate_series(1, 10) w, generate_series(1, 2) j, generate_series(1, 200) i, unnest(array['status','owner']) f;
insert into public.delivery_work_item_comments (workspace_id, work_item_id, author_id, body, created_at)
select pg_temp.id('ws' || w), pg_temp.id('wi' || w || '-' || j || '-' || (1 + (c * 7) % 200)), pg_temp.member(w, c), pg_temp.words(c, 200), now() - ((c % 90) || ' days')::interval
  from generate_series(1, 10) w, generate_series(1, 2) j, generate_series(1, 150) c;

-- 10 review comments a process, half resolved (3,000), and 20 recorded changes a process (6,000).
insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, author_id, body, created_at, resolved_at, resolved_by)
select pg_temp.id('ws' || p.w), p.id, (array['brd','pdd','frd','sdd'])[1 + c % 4], 'section-' || c, format('Made-up section %s', c), pg_temp.member(p.w, c),
       pg_temp.words(p.n + c, 200), now() - ((c + p.n % 20) || ' days')::interval,
       case when c % 2 = 0 then now() - (c || ' days')::interval end, case when c % 2 = 0 then pg_temp.member(p.w, c + 1) end
  from proc p, generate_series(1, 10) c;
insert into public.draft_changes (workspace_id, process_id, kind, change, origin, items, item_count, actor, created_at, txid, started_at)
select pg_temp.id('ws' || p.w), p.id, (array['section_edit','requirement','test_edit','source'])[1 + d % 4], 'changed', case when d % 5 = 0 then 'follows' else 'person' end,
       jsonb_build_array(pg_temp.words(d, 40)), 1, pg_temp.member(p.w, d), now() - ((d + p.n % 10) || ' days')::interval, p.n * 100 + d, now() - ((d + p.n % 10) || ' days')::interval
  from proc p, generate_series(1, 20) d;

reset session_replication_role;

-- Every link points somewhere (the foreign keys were not checked while filling).
do $$
declare bad bigint;
begin
  select count(*) into bad from (
    select 1 from public.processes p left join public.workspaces w on w.id = p.workspace_id where w.id is null
    union all select 1 from public.process_model_revisions r left join public.processes p on p.id = r.process_id where p.id is null
    union all select 1 from public.process_model_edits e left join public.process_model_revisions r on r.id = e.revision_id where r.id is null
    union all select 1 from public.process_sources s left join public.processes p on p.id = s.process_id where p.id is null
    union all select 1 from public.delivery_work_items i left join public.delivery_projects j on j.id = i.project_id where j.id is null
    union all select 1 from public.delivery_work_items i left join public.delivery_sprints s on s.id = i.sprint_id where s.id is null
    union all select 1 from public.delivery_work_items i left join public.processes p on p.id = i.process_id where p.id is null
    union all select 1 from public.delivery_work_item_events e left join public.delivery_work_items i on i.id = e.work_item_id where i.id is null
    union all select 1 from public.delivery_work_items i where i.owner_id is null
    union all select 1 from public.processes p where p.analyst_id is null or p.architect_id is null or p.approver_id is null
  ) x;
  if bad > 0 then raise exception 'The fill left % links pointing nowhere', bad; end if;
end $$;

analyze;
