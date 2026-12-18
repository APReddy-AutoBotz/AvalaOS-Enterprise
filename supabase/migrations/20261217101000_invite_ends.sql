-- An invitation ends 14 days after it was sent (the owner's word, 17 December 2026; found by the sign-in sweep of
-- 16 December, #547: an invitation sent 400 days ago was still taken up). Not applied: a rolled-back trial, then the
-- owner's yes. To be applied BEFORE the release whose screens and email say so (domain/people/inviteEnds.ts).
--
-- "Sent" is workspace_invites.created_at: when it was saved, when an admin added the same address again (as before),
-- and now also each time its email goes out ("Send again" on People).
--
-- After it:
--   1. An address whose every invitation has ended cannot make an account: it is answered as one nobody invited, so
--      nobody can learn from the answer who was invited.
--   2. Confirming an address takes up only the invitations that have not ended. An ended one stays in the admin's
--      list, where it can be sent again or cancelled.
--   3. Sending the email again starts the 14 days again. invite_send_admit does it, which the released journey-invite
--      already asks before each email, so "Send again" works from the moment this is applied. If the person has made
--      and confirmed an account meanwhile, they join at once: nothing would otherwise take the invitation up.
--   4. Someone who joins a workspace, however they join, has no invitation waiting there any more.
-- Invitations sent more than 14 days before this is applied end with it; an admin sends them again.

create function app_private.invite_open(sent timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select sent > now() - interval '14 days';
$$;
revoke all on function app_private.invite_open(timestamptz) from public, anon, authenticated;

create or replace function app_private.require_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Dashboard / admin-created users are marked by the auth admin API with an invited_at stamp.
  if new.invited_at is not null then return new; end if;
  if exists (select 1 from public.workspace_invites i where i.email = lower(coalesce(new.email, '')) and app_private.invite_open(i.created_at)) then return new; end if;
  raise exception 'Sign-up is by invitation. Ask a workspace admin to invite this email address.' using errcode = 'P0001';
end $$;

create or replace function app_private.claim_invites(uid uuid, address text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  inv record;
begin
  for inv in select * from public.workspace_invites where email = lower(coalesce(address, '')) and app_private.invite_open(created_at) loop
    insert into public.workspace_members (workspace_id, user_id, role, job, can_approve)
    values (inv.workspace_id, uid, inv.role, inv.job, inv.can_approve)
    on conflict do nothing;
    insert into public.workspace_audit (workspace_id, kind, actor, subject_user, subject_label, detail)
    values (inv.workspace_id, 'joined', null, uid, inv.email, app_private.role_label(inv.role, inv.job, inv.can_approve));
    delete from public.workspace_invites where workspace_id = inv.workspace_id and email = inv.email;
  end loop;
end $$;

create function app_private.member_has_no_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.workspace_invites i using auth.users u
  where u.id = new.user_id and i.workspace_id = new.workspace_id and i.email = lower(u.email);
  return new;
end $$;
revoke all on function app_private.member_has_no_invite() from public, anon, authenticated;
create trigger workspace_members_no_invite after insert on public.workspace_members
  for each row execute function app_private.member_has_no_invite();

-- As invite_send_limit wrote it, with the two steps after an email is admitted.
create or replace function public.invite_send_admit(target_workspace uuid, target_email text, per_address_day int, per_workspace_hour int)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  addr text := lower(trim(coalesce(target_email, '')));
  n_addr int;
  n_ws int;
  account uuid;
begin
  if not app_private.is_workspace_admin(target_workspace) then
    raise exception 'Only an admin of the workspace sends invitations.' using errcode = '42501';
  end if;
  if addr = '' or per_address_day < 1 or per_workspace_hour < 1 then
    raise exception 'Invalid request.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('invite_send:' || target_workspace::text));
  select count(*) into n_addr from app_private.invite_sends
    where workspace_id = target_workspace and email = addr and sent_at > now() - interval '24 hours';
  if n_addr >= per_address_day then return jsonb_build_object('ok', false, 'reason', 'address'); end if;
  select count(*) into n_ws from app_private.invite_sends
    where workspace_id = target_workspace and sent_at > now() - interval '1 hour';
  if n_ws >= per_workspace_hour then return jsonb_build_object('ok', false, 'reason', 'workspace'); end if;
  insert into app_private.invite_sends (workspace_id, email) values (target_workspace, addr);
  delete from app_private.invite_sends where sent_at < now() - interval '2 days';
  -- Its 14 days start again, and a person who already has a confirmed account joins now.
  update public.workspace_invites set created_at = now() where workspace_id = target_workspace and email = addr;
  if found then
    select id into account from auth.users where lower(email) = addr and email_confirmed_at is not null;
    if account is not null then perform app_private.claim_invites(account, addr); end if;
  end if;
  return jsonb_build_object('ok', true);
end
$$;
