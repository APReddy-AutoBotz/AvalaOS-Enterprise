# The load check

How the database holds up at a real size, on a scratch copy built from the migrations. It never touches the live
project: `run.sh` refuses any database server that is not on this machine, as the scratch database's own
`../run.sh` does (see `../README.md` for setting up a local Postgres).

```
PGHOST=... PGPORT=... PGUSER=supabase_admin supabase/scratch/load/run.sh
OUT=reads.tsv supabase/scratch/load/run.sh      # also keep the lines, tab-separated
```

It runs by hand only; no workflow runs it. About 15 seconds.

## What it does

1. **Builds** a scratch database from the stand-ins and every migration, as `../run.sh` does.
2. **Fills it** (`fill.sql`) with one made-up organization at a real size. Every name, address and word is made up:
   - 50 people and 10 workspaces, each person in 3 workspaces;
   - 300 processes, with models of 18 to 150 steps (about 73 kB a model on average, 133 kB at most);
   - 5,405 passages in 900 sources;
   - 4,000 work items on 20 boards;
   - 20,000 rows of the models' history and 12,000 of the boards' history;
   - at the same scale: 6,000 requirements, 6,000 proposals, 3,000 review comments, 3,000 comments on work items, 6,000 recorded changes.

   The rows are written with triggers off, as a restore writes them, so the fill checks every link itself at the end.
3. **Times the reads** (`reads.sql`) of the heaviest screens:
   - My work, Processes, the Portfolio, a board and a process page;
   - the workspace download;
   - the weekday email's input.

   Each read is the statement the Supabase store or a function sends, written as PostgREST builds it, inside the `json_agg` PostgREST wraps every answer in. It runs as made-up person 1, an editor of workspace 1, with the row rules in force, or as the service role for the weekday email. A read a screen makes once per process (or per project, source, work item or version) is run for every one in workspace 1. Everything runs in one transaction that is rolled back.

## What a line says

| Column | What it is |
| --- | --- |
| requests | How many times the screen sends it, for workspace 1's 30 processes, 2 boards, 90 sources, 30 versions and 400 work items |
| ms | The database's own time, all requests together (`EXPLAIN ANALYZE`, after a warm run). It leaves out the network and PostgREST |
| kB | The size of the answers, as PostgREST would send them |
| whole | Tables the database read whole. On a table of a few rows, Postgres reads it whole on purpose, because that is faster than an index |

## Not measured

- The network between a browser and Supabase, and PostgREST's own time on each request. A screen's real time is mostly the number of requests it makes and the size of their answers, which the lines give.
- Screens other than those above, and writes.
- The browser's own work on what it reads.

## The weekday email's runs (`digest-runs.mjs`)

```
KEEP=1 supabase/scratch/load/run.sh      # build and fill avala_load, and keep it
node --experimental-strip-types supabase/scratch/load/digest-runs.mjs
```

It runs `journey-notify`'s own code under Node against copies of the filled database. The email service is stood in for, so nothing leaves this machine. The run's clock is moved on at each workspace read, or at each email, so a time budget cuts every run. Each scenario starts from the same filled copy:

- **A and B:** one run a morning, before and after `digest_resume`;
- **C:** runs again the same morning;
- **D and E:** a run cut inside a workspace with new comments added between runs, after and before.

Each line is one run: the workspaces read (W1 to W10 in id order), the emails sent and what was left. About 30 seconds.
