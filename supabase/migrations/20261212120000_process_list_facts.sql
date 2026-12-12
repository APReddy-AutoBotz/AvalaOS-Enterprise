-- My work, Processes and the Portfolio in one read (third chat, block 2 of claude/plan-12-to-13-dec.md; the load
-- check's finding 1, #431). Today those three lists read every process one at a time: its revisions, its current model,
-- its work proposals, its assessment's choices, the look in its sources and its review comments, and for the Portfolio
-- its sources and its history too, six to seven requests a process and every model downloaded alone. This function
-- returns, for every process of a workspace, what those reads return, cut to what the lists use, one row a process.
-- It runs with the caller's own rights (security invoker), so the row rules decide exactly as for each read: a member
-- reads, anyone else gets no row. A FILE ONLY until the owner's yes: the browser uses it when it is there and reads
-- each process as before when it is not (journey/processFacts.ts, `loadWorkspaceFacts`).
--
-- Each part is the statement the store sends for that read, with the same columns, filters and order:
--   revisions        listRevisions: every revision, newest first
--   model            getModel of the working draft, else of the latest approved revision (null with neither)
--   latest_model     the Portfolio's: the latest revision's model, null when it is the revision `model` came from
--   model_revision, latest_revision
--                    the revisions those two models are of (latest_revision null when it is model_revision's)
--   model_kept, latest_kept
--                    true when the browser said it holds that revision's model with the same hash (`kept`): the
--                    model is then left out (null), as it has not changed since the browser last read it
--   proposal_states  listProposals: the state of each work proposal with a derivation key, in their order
--   assessment       getAssessmentDecisions: the latest assessment's choices ({"overrides": …}), null with none
--   look             getSourceLook: the look, the set-asides and the write counter, null with none
--   comments         listSectionComments: every review comment, oldest first
--   sources          the Portfolio's listSources, cut to each source's key and when it was added, oldest first
--   first_edits      the Portfolio's model_history, cut to what the effort counts read (domain/work/effort.ts): the
--                    first start from a typical process, the first reading and the first edit by a person, each the
--                    earliest of its kind, as domain/store/processList.ts `firstEdits` picks them
-- Rows come in the order of the process's id, so a page of them never misses or repeats one.
--
-- Models kept in the browser by their hash (third chat, block 1 of the review of 12 December 2026): `kept` is an object
-- of revision id to model hash, the models the browser already holds. A model whose revision is there with the same
-- hash is not sent again. The hash is md5 of the model's own text (app_private.model_hash), written with the model in
-- the same statement, so the same hash is the same model. A revision with no hash always sends its model.
create function public.process_list_facts(target_workspace uuid, kept jsonb default '{}'::jsonb)
returns table (id uuid, facts jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, jsonb_build_object(
    'revisions', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.rev_no desc)
      from (select r.id, r.rev_no, r.state, r.edit_seq, r.model_hash, r.based_on, r.created_at, r.updated_at, r.approved_at, r.approved_by
            from public.process_model_revisions r where r.process_id = p.id) r), '[]'::jsonb),
    'model', case when not cur.same then cur.model end,
    'latest_model', case when last.id is distinct from cur.id and not last.same then last.model end,
    'model_revision', cur.id,
    'latest_revision', case when last.id is distinct from cur.id then last.id end,
    'model_kept', coalesce(cur.same, false),
    'latest_kept', last.id is distinct from cur.id and coalesce(last.same, false),
    'proposal_states', coalesce((
      select jsonb_agg(w.state order by w.sort_order)
      from public.work_item_proposals w where w.process_id = p.id and w.derivation_key is not null), '[]'::jsonb),
    'assessment', (
      select jsonb_build_object('overrides', a.overrides)
      from public.assessments a where a.process_id = p.id order by a.updated_at desc limit 1),
    'look', (
      select jsonb_build_object('look', l.look, 'dismissed', l.dismissed, 'version', l.version)
      from public.process_source_looks l where l.process_id = p.id),
    'comments', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.created_at)
      from (select c.id, c.doc_type, c.section_key, c.section_title, c.author_id, c.body, c.created_at, c.edited_at, c.resolved_at, c.resolved_by
            from public.document_comments c where c.process_id = p.id) c), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source_key', s.source_key, 'created_at', s.created_at) order by s.created_at)
      from public.process_sources s where s.process_id = p.id), '[]'::jsonb),
    'first_edits', coalesce((
      select jsonb_agg(f.e order by f.n)
      from (
        (select 1 as n, jsonb_build_object('origin', e.origin, 'summary', e.summary, 'createdAt', e.created_at) as e
           from public.process_model_edits e where e.process_id = p.id and e.summary like 'Started from a typical%'
           order by e.created_at, e.seq desc limit 1)
        union all
        (select 2, jsonb_build_object('origin', e.origin, 'summary', e.summary, 'createdAt', e.created_at)
           from public.process_model_edits e where e.process_id = p.id and e.origin in ('extraction', 'import', 'diagram')
           order by e.created_at, e.seq desc limit 1)
        union all
        (select 3, jsonb_build_object('origin', e.origin, 'summary', e.summary, 'createdAt', e.created_at)
           from public.process_model_edits e where e.process_id = p.id and e.origin = 'user'
           order by e.created_at, e.seq desc limit 1)
      ) f), '[]'::jsonb)
  )
  from public.processes p
  -- The working draft, else the latest approved revision, as the lists choose it. `same`: the browser holds its model
  -- with this hash (never with no hash, nor when `kept` is null).
  left join lateral (
    select r.id, r.model, coalesce(r.model_hash = (kept ->> r.id::text), false) as same from public.process_model_revisions r
    where r.process_id = p.id and r.state in ('working', 'approved')
    order by (r.state = 'working') desc, r.rev_no desc limit 1) cur on true
  -- The latest revision, as the Portfolio chooses it.
  left join lateral (
    select r.id, r.model, coalesce(r.model_hash = (kept ->> r.id::text), false) as same from public.process_model_revisions r
    where r.process_id = p.id order by r.rev_no desc limit 1) last on true
  where p.workspace_id = target_workspace and p.archived_at is null
  order by p.id
$$;

comment on function public.process_list_facts(uuid, jsonb) is
  'What My work, Processes and the Portfolio read of every process of a workspace, in one read (third chat, block 2 of 12 to 13 December 2026); models the browser holds with the same hash are left out.';

-- Signed-in people call it from the browser; visitors never (the rule under "Working with the owner" in AGENTS.md).
revoke all on function public.process_list_facts(uuid, jsonb) from public, anon;
grant execute on function public.process_list_facts(uuid, jsonb) to authenticated;
