-- Security read S4 (claude/security-read-10-dec.md; first chat, overnight plan of 10 December 2026, block 3).
-- Not applied: a rolled-back trial, then the owner's yes. Rename the file to the version the live database
-- records when it is applied.
--
-- The schema app_private has no default that keeps a new function from being called, so four functions added after
-- the baseline can be called by any signed-in person: role_label, check_role, labels_ok and aliases_ok. All four are
-- plain checks with no raised rights that read no table, so nothing leaks; this takes away a right nobody needs.
--
-- Only two of the four are revoked. labels_ok and aliases_ok are called by CHECK constraints on
-- delivery_work_items.labels and workspace_applications.aliases, and a check runs with the rights of the person
-- who writes the row: revoking them stops every signed-in person saving a work item or an application. The scratch
-- database showed it (supabase/scratch, 11 December 2026): with all four revoked, five database tests failed with
-- "permission denied for function labels_ok" or "aliases_ok"; with these two only, all pass.
-- role_label and check_role are called only inside functions owned by postgres (invite_member, change_member and the
-- sign-up triggers), which run with postgres's rights, so a signed-in person never calls them directly.
revoke execute on function app_private.role_label(text, text, boolean) from public, anon, authenticated;
revoke execute on function app_private.check_role(text, text, boolean) from public, anon, authenticated;

-- Not here, for the owner to decide (the first chat's report of 11 December 2026, block 3): a default that keeps
-- functions made later from being callable by everyone. Postgres gives EXECUTE on a new function to PUBLIC by a
-- default for the whole database, which a default set for one schema cannot take away, so `ai_usage`'s line for the
-- schema public does not close new functions to anon. Every function that exists today revokes it itself.
-- The whole-database line, `alter default privileges for role postgres revoke execute on functions from public`,
-- reaches every schema, including the helpers the database tests make for themselves.
