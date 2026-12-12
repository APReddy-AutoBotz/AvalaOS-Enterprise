-- Behaviour checks for where the weekday email's runs are (migration digest_resume). Rolls back: success ends with
-- the error "ALL_TESTS_PASSED (6 groups)"; any other error names the failed check. The ids are made up.

do $test$
declare
  w1 uuid := gen_random_uuid(); w2 uuid := gen_random_uuid(); w3 uuid := gen_random_uuid(); w4 uuid := gen_random_uuid();
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  s jsonb; n int; passed int := 0;
begin
  delete from app_private.needs_digest_run;

  -- 1. Only the service role may call the two functions; nobody signed in, and no visitor, may read the row.
  if has_function_privilege('authenticated', 'public.needs_digest_run_state()', 'execute')
     or has_function_privilege('anon', 'public.needs_digest_run_state()', 'execute')
     or has_function_privilege('authenticated', 'public.needs_digest_run_note(uuid, boolean, uuid[])', 'execute')
     or has_function_privilege('anon', 'public.needs_digest_run_note(uuid, boolean, uuid[])', 'execute') then
    raise exception 'FAILED 1a: a signed-in person or a visitor can call them'; end if;
  if not has_function_privilege('service_role', 'public.needs_digest_run_state()', 'execute')
     or not has_function_privilege('service_role', 'public.needs_digest_run_note(uuid, boolean, uuid[])', 'execute') then
    raise exception 'FAILED 1b: the service role cannot call them'; end if;
  if has_table_privilege('authenticated', 'app_private.needs_digest_run', 'select')
     or has_table_privilege('anon', 'app_private.needs_digest_run', 'select') then
    raise exception 'FAILED 1c: the row can be read by a signed-in person or a visitor'; end if;
  passed := passed + 1;

  -- 2. Nothing stored yet: start at the first workspace, nothing finished, nothing partial.
  s := public.needs_digest_run_state();
  if s <> jsonb_build_object('lastFinished', null, 'finished', '[]'::jsonb, 'partial', null) then
    raise exception 'FAILED 2: an empty start reads %', s; end if;
  passed := passed + 1;

  -- 3. A run finishes w1, stops inside w2 twice (people kept with them), then a later run finishes w2.
  perform public.needs_digest_run_note(w1, true, array[a]);
  perform public.needs_digest_run_note(w2, false, array[a]);
  perform public.needs_digest_run_note(w2, false, array[b]);
  s := public.needs_digest_run_state();
  if s ->> 'lastFinished' <> w1::text then raise exception 'FAILED 3a: last finished is %, not w1', s ->> 'lastFinished'; end if;
  if s -> 'finished' <> to_jsonb(array[w1]) then raise exception 'FAILED 3b: finished today is %', s -> 'finished'; end if;
  if s -> 'partial' ->> 'workspace' <> w2::text or jsonb_array_length(s -> 'partial' -> 'people') <> 2
     or not (s -> 'partial' -> 'people' @> to_jsonb(array[a, b])) then
    raise exception 'FAILED 3c: the people done inside w2 are not both kept: %', s -> 'partial'; end if;
  perform public.needs_digest_run_note(w2, true, array[]::uuid[]);
  s := public.needs_digest_run_state();
  if s ->> 'lastFinished' <> w2::text or s -> 'partial' <> 'null'::jsonb
     or jsonb_array_length(s -> 'finished') <> 2 or not (s -> 'finished' @> to_jsonb(array[w1, w2])) then
    raise exception 'FAILED 3d: after w2 is finished the state is %', s; end if;
  passed := passed + 1;

  -- 4. Stopping inside another workspace starts its own list of people: w3's are not carried into w4.
  perform public.needs_digest_run_note(w3, false, array[a]);
  perform public.needs_digest_run_note(w4, false, array[b]);
  s := public.needs_digest_run_state();
  if s -> 'partial' ->> 'workspace' <> w4::text or s -> 'partial' -> 'people' <> to_jsonb(array[b]) then
    raise exception 'FAILED 4: the partial workspace is %', s -> 'partial'; end if;
  passed := passed + 1;

  -- 5. A new morning: nothing finished or partial yet, and the turn goes on after the last finished.
  update app_private.needs_digest_run set day = day - 1;
  s := public.needs_digest_run_state();
  if s -> 'finished' <> '[]'::jsonb or s -> 'partial' <> 'null'::jsonb or s ->> 'lastFinished' <> w2::text then
    raise exception 'FAILED 5a: on a new day the state is %', s; end if;
  perform public.needs_digest_run_note(w3, true, array[a]);
  s := public.needs_digest_run_state();
  if s -> 'finished' <> to_jsonb(array[w3]) or s ->> 'lastFinished' <> w3::text then
    raise exception 'FAILED 5b: the first note of a new day kept yesterday''s: %', s; end if;
  passed := passed + 1;

  -- 6. One row only, whatever is noted.
  select count(*) into n from app_private.needs_digest_run;
  if n <> 1 then raise exception 'FAILED 6: % rows, not 1', n; end if;
  passed := passed + 1;

  raise exception 'ALL_TESTS_PASSED (% groups)', passed;
end $test$;
