-- A workspace's AI key leaves Vault when its row goes (first chat, round 2 of 11 December 2026, block 2).
--
-- app_private.workspace_ai_keys names the Vault secret that holds a workspace's own AI key. The row goes with its
-- workspace (on delete cascade), and so with its organization, but the secret it named stayed in vault.secrets:
-- found when deleting a workspace was rehearsed on the scratch database (claude/runbook-deleting-a-workspace-11-dec.md,
-- step 2). clear_workspace_ai removed the secret itself; every other way the row goes left it behind.
--
-- Now a trigger removes the secret whenever the row goes, however it goes: clear_workspace_ai, a workspace or an
-- organization deleted, or a row deleted by hand. clear_workspace_ai is unchanged: its own delete of the secret
-- then finds nothing left to delete.
--
-- Secrets left behind before this migration are not touched here: see the report for a read-only count.

create function app_private.forget_workspace_key()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets v where v.id = old.secret_id;
  return old;
end $$;

-- A trigger function, never called directly.
revoke all on function app_private.forget_workspace_key() from public, anon, authenticated;

create trigger workspace_ai_keys_forget_secret
  after delete on app_private.workspace_ai_keys
  for each row execute function app_private.forget_workspace_key();
