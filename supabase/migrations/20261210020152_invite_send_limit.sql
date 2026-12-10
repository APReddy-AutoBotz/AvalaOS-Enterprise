-- A limit on sending invitation emails (security read of 10 December 2026, finding S1). Trialled rolled back on the
-- live database and applied on the owner's yes on 10 December 2026, recorded as 20261210020152 (this file's name).
-- Before it, an admin could have Avala OS email the same invited address again and again. journey-invite asks this
-- function before each send, as the caller, and goes on as before while the function does not exist
-- (domain/people/inviteLimit.ts).
--
-- One row per email sent: the workspace, the address (lower-cased and trimmed) and when. Rows older than two days
-- are deleted by the same call, so the table never holds more than the last two days. The address is already in
-- workspace_invites; nothing else about the person is kept.

create table app_private.invite_sends (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (length(email) between 3 and 320),
  sent_at timestamptz not null default now()
);
create index invite_sends_workspace_sent on app_private.invite_sends (workspace_id, sent_at);
alter table app_private.invite_sends enable row level security;
revoke all on app_private.invite_sends from public, anon, authenticated;

-- Called by journey-invite as the caller: only an admin of the workspace may ask, as only an admin may send.
-- The workspace is locked for the count and the insert, so two presses at once cannot both pass.
create function public.invite_send_admit(target_workspace uuid, target_email text, per_address_day int, per_workspace_hour int)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  addr text := lower(trim(coalesce(target_email, '')));
  n_addr int;
  n_ws int;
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
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.invite_send_admit(uuid, text, int, int) from public, anon;
grant execute on function public.invite_send_admit(uuid, text, int, int) to authenticated;
