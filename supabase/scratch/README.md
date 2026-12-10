# The scratch database

Builds a database from nothing, then runs every database test in `supabase/tests/` against it. It never
reaches the live project. The workflow "Database tests" (`.github/workflows/database-tests.yml`) runs it on a
pull request that changes `supabase/**`, and by hand.

1. `run.sh` takes an empty Postgres (16 in CI). It refuses any host but a local one.
2. It runs `stand-ins.sql` as the server's superuser, `supabase_admin`.
3. It applies every file in `supabase/migrations/` in file order, each in one transaction, as `postgres`. On
   Supabase that role is not a superuser either, so a migration that needs one fails here too.
4. It makes the result a template and runs each test file on its own fresh copy, so nothing one test leaves
   behind reaches another.

A test passes when it ends with the error `ALL_TESTS_PASSED`, the convention every file in `supabase/tests/`
follows. Any other error fails it, and the summary shows that error.

Run it on your own machine with a Postgres whose superuser is not named `postgres`:

```
initdb -D /tmp/pgdata -U supabase_admin --auth=trust
pg_ctl -D /tmp/pgdata -o "-k /tmp/pgsock -c listen_addresses=" start
sudo cp supabase/scratch/extensions/* "$(pg_config --sharedir)/extension/"
PGHOST=/tmp/pgsock PGUSER=supabase_admin supabase/scratch/run.sh            # every test
PGHOST=/tmp/pgsock PGUSER=supabase_admin supabase/scratch/run.sh needs_email  # one
```

## What is stood in, and what that means

| Supabase provides | Stood in by | What a test cannot show here |
| --- | --- | --- |
| The roles `anon`, `authenticated`, `service_role`, `supabase_auth_admin` and a `postgres` that is not a superuser | The same roles, with the memberships and the default rights Supabase gives on `public` (`stand-ins.sql`) | Rights given by `supabase_admin`'s own defaults, which `revoke_truncate` says it cannot reach |
| `auth.users`, owned by the sign-in service, and `auth.uid()` | A table with the columns our migrations and tests use, owned by `supabase_auth_admin`; `auth.uid()` as Supabase defines it, from `request.jwt.claims` | Supabase's sign-in itself: no real sign-up, email or session |
| `pgcrypto` in the schema `extensions` | The real `pgcrypto`, in `extensions` | Nothing |
| Vault (`vault.secrets`, `vault.decrypted_secrets`, `create_secret`, `update_secret`) | The same names, with the secret kept as plain text | That a secret is encrypted at rest |
| `pg_cron` | A trusted extension of our own (`extensions/pg_cron*`): `cron.schedule` records the job in `cron.job` and runs nothing | That a job runs at its hour (`needs_email`, `walkthrough_requests` check only that it is scheduled) |
| `pg_net` | A trusted extension of our own (`extensions/pg_net*`): `net.http_post` records the request and sends nothing | That a request is sent |

Every test in `supabase/tests/` runs here. If a test cannot run here, list it in `not-runnable.tsv` (its name,
a tab, and the reason). `run.sh` then shows it as not runnable, with the reason, and does not count it as passed.

## A database's shape, and comparing two

`shape.sql` prints a database's shape in one fixed form: one line per table, column, constraint, index, view,
row rule, right of `anon`, `authenticated` and `service_role` on a table, function, trigger and scheduled job,
for our schemas `public` and `app_private` (and our triggers on `auth.users`). It reads the catalogue only, never
a row of a table, so it can be run read-only on the live project. A function's line carries two hashes of its
body: `code=` without comments and spacing, `text=` as written.

`compare-shape.mjs` compares two shapes and prints every difference as a table: what, where, which side, and
whether it matters (a function that differs in its comments alone does not). It exits 1 when a difference may
matter.

```
SHAPE_OUT=/tmp/scratch-shape.txt supabase/scratch/run.sh      # the files' shape, from the scratch build
psql -X -At -f supabase/scratch/shape.sql > /tmp/other.txt     # any other database's, read-only
node supabase/scratch/compare-shape.mjs /tmp/scratch-shape.txt /tmp/other.txt
```

Where the full shape is too long to carry (about 1,300 lines), `compare-shape.mjs --groups-query` prints a query
that gives one hash per kind and table instead; the comparison then names the groups that differ, and only their
lines need reading on both sides.

**Compared on 11 December 2026** with the live project, read-only: the same 1,294 lines in 388 groups, except
three functions whose bodies differ only in comment lines (the files carry comments the live functions were
applied without): `app_private.require_invite`, `public.confirm_proposals` and `public.model_save_patch`. Their
owner, settings, rights and code are the same. Three live migration records have no file of their own
(`process_sources_segment_count`, `confirm_proposals_snapshot`, `workspace_audit_clock`): each change is folded
into the file before it, and the comparison confirms the result is the same.

Not compared: the schemas Supabase owns (`auth`, `storage`, `vault`, `extensions`), extension versions, and
column-level rights. We have no types, domains or publications of our own.
