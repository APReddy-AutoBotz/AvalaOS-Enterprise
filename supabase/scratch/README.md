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
