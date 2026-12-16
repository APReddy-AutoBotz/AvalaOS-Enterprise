# The trial project

A second Supabase project, built from this repository's migrations, holding made-up content only. Previews (Netlify's addresses for pull requests) can then be pointed at it, so that:
- a database or function change can be walked before live changes;
- a mistake in a walk never writes to live data.

The plan is `claude/plan-second-supabase-project-11-dec.md` and the owner's steps are `claude/runbook-trial-project-12-dec.md`, both in the owner's project.

**Nothing here creates a project or changes a setting.** The owner creates the project and sets its secrets and the variables himself. Until the repository variable `SUPABASE_TRIAL_PROJECT_REF` is set, the workflow "Trial project" says so and does nothing.

## The files
| File | What it is |
| --- | --- |
| `trial.mjs` | `status`, `migrate` and `fill`. It talks to Supabase's Management API (`POST /v1/projects/{ref}/database/query`) with the access token GitHub already holds for deploying. With `LOCAL_DB` set, it runs the same SQL on a local Postgres instead |
| `fill.sql` | The made-up content (below) |
| `trial.test.mjs` | Its unit tests |
| `../../.github/workflows/trial-project.yml` | The workflow, run by hand: `status`, `migrate`, `fill`, `deploy-functions` |

## How a migration is applied there
The same way as on live: the file's text is recorded under its own version, the database checks the MD5 of what it recorded, then runs it, in one transaction. Every file not yet recorded is applied, in file order.

**A migration is applied to the trial project for real** (not rolled back), and a preview built from the same branch is walked against it. Live still has its own rolled-back trial and the owner's yes.

## What keeps it off live
- `refusedRef` refuses live's reference (`LIVE_REF`, held equal to `deploy-functions.yml`'s by a test).
- **The first `migrate` marks the database** (`trial.this_is_the_trial_project`). A database with migrations recorded and no mark is refused, so `migrate` and `fill` never touch a database that was not made as the trial project.
- **`fill.sql` refuses a database holding any organization that is not made up.**
- **The workflow** deploys functions with `--project-ref` set to the trial project's reference only.

## The made-up content (`fill`)
For the owner's own account on the trial project, given by its id (a uuid, never an address). The account is made from the trial project's dashboard ("Invite user"), since sign-up is by invitation. The fill makes:
- the owner a platform owner there;
- one organization, made as the app makes one (`create_organization`), with the workspace "Avala check" and a second workspace;
- five made-up people at `example.test`, with no password, in each role;
- the made-up sample process (the extraction check's hand-checked gold) as a working draft, and an empty process;
- a board with three work items.

A second fill changes nothing.

## Proven on every run of "Database tests"
- A database with only the stand-ins is built through `trial.mjs migrate`, and its shape is compared with the scratch database's: they must be the same.
- It is then filled twice for a made-up owner, and its counts checked.
- `trial.test.mjs` runs too.

## Not proven here
- The Management API itself (its endpoint is marked experimental by Supabase). The first `status` on the real trial project is the check.
- **If the endpoint ever refuses,** the fallback is the Supabase CLI with the trial project's database password as a secret of its own (`supabase db push --db-url`). That needs the owner to add the password.
