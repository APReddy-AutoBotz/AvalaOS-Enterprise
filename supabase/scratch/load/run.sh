#!/usr/bin/env bash
# The load check (supabase/scratch/load/README.md): build a scratch database from the migrations, fill it with
# the made-up organization of fill.sql, then time the heaviest screens' reads (reads.sql) as a signed-in member.
# Never points at the live project: it uses only the Postgres it is given by PGHOST/PGPORT/PGUSER and refuses a
# host that is not local, as ../run.sh does. PGUSER is the server's superuser, not named postgres.
#
#   supabase/scratch/load/run.sh               build, fill, time; prints one line per read
#   OUT=reads.tsv supabase/scratch/load/run.sh also write the lines (tab-separated) there
#   KEEP=1 supabase/scratch/load/run.sh        keep the filled database avala_load afterwards (digest-runs.mjs)
#
# Exit 0 when every step ran; 2 when the build, the fill or the reads failed.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
db="avala_load"

case "${PGHOST:-localhost}" in
  localhost|127.0.0.1|::1|/*) ;;
  *) echo "Refused: PGHOST is ${PGHOST}. The load check runs only on a local Postgres." >&2; exit 2 ;;
esac
admin="${PGUSER:-$(whoami)}"
if [ "$admin" = "postgres" ]; then
  echo "Refused: connect as a superuser that is not named postgres (initdb -U supabase_admin), as ../run.sh asks." >&2
  exit 2
fi

psql_q() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

echo "== Building $db from nothing"
dropdb --if-exists "$db" >/dev/null 2>&1
createdb "$db" || { echo "Could not create $db." >&2; exit 2; }
psql_q -d "$db" -f "$root/supabase/scratch/stand-ins.sql" >/dev/null 2>&1 || { echo "The stand-ins failed." >&2; exit 2; }
psql_q -d "$db" -c "grant create on database $db to postgres" >/dev/null || exit 2
applied=0
for file in "$root"/supabase/migrations/*.sql; do
  if ! out=$(psql_q -U postgres -d "$db" --single-transaction -f "$file" 2>&1); then
    echo "FAILED to apply $(basename "$file"):" >&2; echo "$out" | grep -E 'ERROR|DETAIL' | head -4 >&2; exit 2
  fi
  applied=$((applied + 1))
done
echo "   $applied migrations applied"

echo "== Filling it with the made-up organization"
start=$(date +%s)
psql_q -d "$db" -f "$here/fill.sql" >/dev/null || { echo "The fill failed." >&2; exit 2; }
echo "   filled in $(( $(date +%s) - start )) s:"
psql -X -At -F ' ' -d "$db" -c "
  select '     ' || to_char(count, 'FM999,999') || ' ' || what from (
    select 'people' what, count(*) from public.profiles union all
    select 'workspaces', count(*) from public.workspaces union all
    select 'processes', count(*) from public.processes union all
    select 'steps in the largest model', max(jsonb_array_length(model -> 'steps')) from public.process_model_revisions union all
    select 'passages in the sources', sum(jsonb_array_length(segments)) from public.process_sources union all
    select 'work items', count(*) from public.delivery_work_items union all
    select 'rows of the model''s history', count(*) from public.process_model_edits union all
    select 'rows of the board''s history', count(*) from public.delivery_work_item_events) x"

echo "== Timing the reads as made-up person 1 in workspace 1"
lines=$(psql_q -d "$db" -f "$here/reads.sql" 2>&1) || { echo "The reads failed:" >&2; echo "$lines" | grep -E 'ERROR|DETAIL' | head -4 >&2; exit 2; }
[ -n "${OUT:-}" ] && printf '%s\n' "$lines" > "$OUT"
# Screen, read, how many requests, the database's time in all, the answer's size, any table read whole.
printf '%s\n' "$lines" | awk -F '\t' 'NR == 1 { next } {
  kb = $9 / 1024; printf "   %-18s %-30s %5d requests %9.2f ms %10.0f kB  %s\n", $1, $3, $5, $6, kb, ($10 == "" ? "" : "whole: " $10) }'

# KEEP=1 keeps the filled database for digest-runs.mjs.
[ -n "${KEEP:-}" ] || dropdb --if-exists "$db" >/dev/null 2>&1
exit 0
