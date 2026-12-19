-- Inviting an address whose account is not yet confirmed waits for the confirmation (the owner's word, 17 December
-- 2026; found by the sign-in sweep of 16 December, #547). Not applied: a rolled-back trial, then the owner's yes.
--
-- Before it, invite_member added any account with the address to the workspace at once, confirmed or not, while a
-- new account already joined only once its address was confirmed (invite_claim_on_confirmed_email). So an account
-- made by someone who had not shown that the address is theirs became a member by being invited.
--
-- After it:
--   * an account whose address is confirmed joins at once, as before;
--   * one whose address is not confirmed gets an open invitation, as a person with no account does, and joins when
--     the address is confirmed (handle_email_confirmed, unchanged);
--   * inviting someone already in the workspace is refused, as before, whether their address is confirmed or not.
--     Nobody already in a workspace is moved out of it.
-- The rest of the function is as people_and_roles wrote it. Works with the released screens and server functions: they
-- read the same two answers, "member" and "invited".

create or replace function public.invite_member(target_workspace uuid, member_email text, member_role text, member_job text default null, member_can_approve boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  addr text := lower(trim(coalesce(member_email, '')));
  existing uuid;
  label text := app_private.role_label(member_role, member_job, member_can_approve);
begin
  if caller is null or not app_private.is_workspace_admin(target_workspace) then
    raise exception 'FORBIDDEN: only an admin can add people' using errcode = '42501';
  end if;
  if addr !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' or length(addr) > 254 then
    raise exception 'Enter a work email address, like name@company.com.' using errcode = '22023';
  end if;
  perform app_private.check_role(member_role, member_job, member_can_approve);

  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = target_workspace and lower(u.email) = addr) then
    raise exception 'CONFLICT: % is already in this workspace' , addr using errcode = '23505';
  end if;
  -- Only an address its owner has confirmed joins at once. The account is locked first, so a confirmation at this very
  -- moment is either seen here or comes after this and finds the invitation.
  perform 1 from auth.users where lower(email) = addr for share;
  select id into existing from auth.users where lower(email) = addr and email_confirmed_at is not null;
  if existing is not null then
    insert into public.workspace_members (workspace_id, user_id, role, job, can_approve)
    values (target_workspace, existing, member_role, member_job, member_can_approve or member_role = 'admin');
    insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label, detail)
    values (target_workspace, 'joined', caller, existing, addr, label);
    return jsonb_build_object('state', 'member');
  end if;

  insert into public.workspace_invites (workspace_id, email, role, job, can_approve, invited_by)
  values (target_workspace, addr, member_role, member_job, member_can_approve or member_role = 'admin', caller)
  on conflict (workspace_id, email) do update set role = excluded.role, job = excluded.job, can_approve = excluded.can_approve, invited_by = excluded.invited_by, created_at = now();
  insert into public.workspace_audit (workspace_id, kind, actor, subject_label, detail)
  values (target_workspace, 'invited', caller, addr, label);
  return jsonb_build_object('state', 'invited');
end $$;
