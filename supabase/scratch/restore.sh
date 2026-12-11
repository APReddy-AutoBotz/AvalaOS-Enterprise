#!/usr/bin/env bash
# The restore rehearsal (overnight plan of 11 December 2026, first chat, block 2): opens a backup as the nightly
# job writes it (.github/workflows/backup.yml), restores it into a database of its own on a local Postgres with the
# scratch stand-ins for Supabase's own parts, and checks it against a database built from the repository's
# migrations (run.sh). Never points at the live project.
#
#   PASSPHRASE=… REF_SHAPE=ref.txt supabase/scratch/restore.sh avala-<date>.tar.gpg
#
# REF_SHAPE is the shape of a database built from the migrations: BUILD_ONLY=1 SHAPE_OUT=ref.txt run.sh.
# The checks, each one line in the log and in the job's summary:
#   1. the restore finished with no error (pg_restore stops at the first);
#   2. every table holds the number of rows the backup recorded;
#   3. the same tables, columns, constraints, indexes, views, row rules, functions and triggers as the reference
#      (compare-shape.mjs --restore), with what a restore does not bring back named, not compared;
#   4. the sign-up triggers on the accounts are there; the scheduled jobs are named as not brought back.
# The log shows names and counts only, never a row: the repository and its logs are public.
# Exit 0 when every check passes, 1 when one fails, 2 when it could not run.
set -uo pipefail

backup="${1:?Give the backup file (.tar.gpg).}"
: "${PASSPHRASE:?Set PASSPHRASE to open the backup.}"
: "${REF_SHAPE:?Set REF_SHAPE to the shape of a database built from the migrations.}"
here="$(cd "$(dirname "$0")" && pwd)"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
db="${RESTORE_DB:-avala_restored}"
case "${PGHOST:-localhost}" in
  localhost|127.0.0.1|::1|/*) ;;
  *) echo "Refused: PGHOST is ${PGHOST}. The rehearsal restores only into a local Postgres." >&2; exit 2 ;;
esac

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
fail=0; lines=()
say() { echo "$1"; lines+=("$1"); }
bad() { echo "::error::$1"; lines+=("**$1**"); fail=1; }

# 0. Open it, as the nightly check does.
if ! printf '%s' "$PASSPHRASE" | gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 --decrypt "$backup" 2>/dev/null | tar -C "$work" -xf - 2>/dev/null; then
  echo "::error::The backup could not be opened with this passphrase." >&2; exit 2
fi
for f in app.dump auth.dump live-counts.txt; do [ -f "$work/$f" ] || { echo "::error::The backup holds no $f." >&2; exit 2; }; done

# A database of its own, with the stand-ins for Supabase's roles, extensions, Vault and scheduler, but not its
# accounts schema: the backup brings its own (the real one has many more tables than the stand-in).
dropdb --if-exists "$db" >/dev/null 2>&1
createdb "$db" || exit 2
psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f "$here/stand-ins.sql" >/dev/null || { echo "The stand-ins failed." >&2; exit 2; }
psql -X -q -v ON_ERROR_STOP=1 -d "$db" -c "grant create on database $db to postgres; drop schema auth cascade" >/dev/null 2>&1 || exit 2
# A Supabase project has the scheduler and pg_net already; a backup carries no extension, so they are put here as
# a new project would have them (the stand-ins of supabase/scratch/extensions).
psql -X -q -v ON_ERROR_STOP=1 -d "$db" -c "create extension if not exists pg_cron; create extension if not exists pg_net" >/dev/null 2>&1 || { echo "The scheduler's stand-ins could not be added." >&2; exit 2; }

# 1. The restore, as postgres (on Supabase not a superuser), in the order that lets everything land: the accounts
# whole but for their triggers (the app's links need their key), then the app whole, then the accounts' triggers,
# which call the app's functions. Within each dump, tables and rows come before triggers, so no trigger fires on a
# restored row.
pg_restore -l "$work/app.dump" | grep -vE ' SCHEMA - public | COMMENT - SCHEMA public ' > "$work/app.list"
pg_restore -l "$work/auth.dump" | grep -v ' TRIGGER ' > "$work/auth.list"
pg_restore -l "$work/auth.dump" | grep -E '^;|^$| TRIGGER ' > "$work/auth-triggers.list"
restore() { pg_restore -U postgres --no-owner --no-privileges --exit-on-error -d "$db" "$@" 2> "$work/restore.err"; }
step_failed() {
  # The failed entry's kind and name only: pg_restore's own error text can quote a row.
  local entry; entry=$(grep -m1 -oE 'from TOC entry [0-9]+; [0-9]+ [0-9]+ .*' "$work/restore.err" | sed -E 's/from TOC entry [0-9]+; [0-9]+ [0-9]+ //; s/ [^ ]+$//')
  bad "1. The restore stopped at $1: ${entry:-an entry it did not name}."
}
if restore -L "$work/auth.list" "$work/auth.dump"; then
  if restore -L "$work/app.list" "$work/app.dump"; then
    if restore -L "$work/auth-triggers.list" "$work/auth.dump"; then say "1. The restore finished with no error."
    else step_failed "the accounts' triggers"; fi
  else step_failed "the app's schemas"; fi
else step_failed "the accounts"; fi

# 2. Every table holds the rows the backup recorded.
tables=0; rows=0; wrong=0
while read -r t n; do
  [ -z "$t" ] && continue
  tables=$((tables + 1)); rows=$((rows + n))
  got=$(psql -X -At -d "$db" -c "select count(*) from $t" 2>/dev/null || echo missing)
  if [ "$got" != "$n" ]; then bad "2. $t: $n rows in the backup, ${got} after the restore."; wrong=$((wrong + 1)); fi
done < "$work/live-counts.txt"
[ "$wrong" -eq 0 ] && say "2. Every table is back with its rows: $tables tables, $rows rows."

# 3. The shape, against a database built from the migrations.
psql -X -At -v ON_ERROR_STOP=1 -d "$db" -f "$here/shape.sql" > "$work/restored-shape.txt" 2>/dev/null || { echo "Could not read the restored shape." >&2; exit 2; }
if node "$here/compare-shape.mjs" --restore "$REF_SHAPE" "$work/restored-shape.txt" > "$work/compare.txt"; then
  say "3. The same shape as a database built from the migrations: $(grep -c . "$work/restored-shape.txt") lines compared."
else
  bad "3. The shape differs from a database built from the migrations:"
  cat "$work/compare.txt"; lines+=("$(cat "$work/compare.txt")")
fi
grep -E '^Not brought back' "$work/compare.txt" | while read -r l; do echo "   $l"; done
nb=$(grep -E '^Not brought back' "$work/compare.txt" || true); [ -n "$nb" ] && lines+=("$nb")

# 4. The sign-up triggers on the accounts, and the scheduled jobs.
want=$(grep -E '^trigger auth\.users\.' "$REF_SHAPE" | sed -E 's/^trigger auth\.users\.([^ ]+) .*/\1/' | sort)
have=$(grep -E '^trigger auth\.users\.' "$work/restored-shape.txt" | sed -E 's/^trigger auth\.users\.([^ ]+) .*/\1/' | sort)
missing=$(comm -23 <(echo "$want") <(echo "$have") | grep . || true)
if [ -z "$missing" ]; then say "4. The triggers on the accounts are back: $(echo "$want" | grep -c .) ($(echo "$want" | paste -sd, -))."
else bad "4. Triggers on the accounts not brought back: $(echo "$missing" | paste -sd, -)."; fi
jobs=$(grep -cE '^job ' "$REF_SHAPE" || true)
say "4. Scheduled jobs: $jobs in a database built from the migrations; a restore does not bring them back (the scheduler is not in the backup). Run the schedule part of the migrations needs_email and walkthrough_requests again."

{
  echo "### Restore rehearsal: $(basename "$backup")"
  echo
  printf '%s\n\n' "${lines[@]}"
} >> "$summary"
dropdb --if-exists "$db" >/dev/null 2>&1
[ "$fail" -eq 0 ] && echo "== The restore rehearsal passed." || echo "== The restore rehearsal FAILED."
exit "$fail"
