-- Readiness 2.3 (night 2, item 9; plan claude/keep-from-ai-plan-10-dec.md). AWAITS THE OWNER'S DECISION: written as a
-- file only, neither trialled nor applied. A workspace may keep Discovery answers and notes away from the AI: the
-- server functions then send no person's own words and no recording to a provider (domain/ai/keepFromAi.ts).
-- Off for every workspace, as today; an admin switches it on, as the other workspace settings (the rows' rules are
-- the table's own, unchanged: members read, admins write and name themselves as the writer).
alter table public.workspace_settings
  add column keep_from_ai boolean not null default false;

comment on column public.workspace_settings.keep_from_ai is
  'Keep Discovery answers and notes away from the AI (domain/ai/keepFromAi.ts). Off by default.';
