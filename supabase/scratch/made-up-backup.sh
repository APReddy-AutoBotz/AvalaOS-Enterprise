#!/usr/bin/env bash
# Writes made-up backups for the restore rehearsal (supabase/scratch/restore.sh), with the nightly backup's own
# steps (.github/workflows/backup.yml): pg_dump of public and app_private, pg_dump of auth, the row counts of every
# table, a tar of the three, encrypted with gpg (AES-256) under PASSPHRASE. Run on the database run.sh built
# (BUILD_ONLY=1) and made-up-rows.sql filled: every row in it is made up.
#
#   PASSPHRASE=… supabase/scratch/made-up-backup.sh <out folder>
#
# Writes three files:
#   good.tar.gpg             the database as it is
#   missing-table.tar.gpg    the app dump without one table (public.ai_usage), its count still recorded
#   missing-trigger.tar.gpg  a copy of the database with one trigger dropped, dumped as it is
# Refuses any host but a local one, as run.sh does.
set -euo pipefail
out="${1:?Give the folder to write the backups to.}"
: "${PASSPHRASE:?Set PASSPHRASE (a throwaway one: these backups are made up).}"
case "${PGHOST:-localhost}" in
  localhost|127.0.0.1|::1|/*) ;;
  *) echo "Refused: PGHOST is ${PGHOST}. Made-up backups are written only from a local Postgres." >&2; exit 2 ;;
esac
db="avala_scratch"
mkdir -p "$out"

# One backup, as the nightly job writes it. $1 database, $2 file to write, the rest extra pg_dump options for the app dump.
write_backup() {
  local from="$1" file="$2"; shift 2
  local work; work="$(mktemp -d)"
  pg_dump -d "$from" --format=custom --no-owner --no-privileges --schema=public --schema=app_private "$@" --file="$work/app.dump"
  pg_dump -d "$from" --format=custom --no-owner --no-privileges --schema=auth --file="$work/auth.dump"
  psql -X -At -v ON_ERROR_STOP=1 -d "$from" -c "
    select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname in ('public', 'app_private') order by 1" > "$work/tables.txt"
  : > "$work/live-counts.txt"
  while read -r t; do
    echo "$t $(psql -X -At -v ON_ERROR_STOP=1 -d "$from" -c "select count(*) from $t")" >> "$work/live-counts.txt"
  done < "$work/tables.txt"
  tar -C "$work" -cf "$work/backup.tar" app.dump auth.dump live-counts.txt
  printf '%s' "$PASSPHRASE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
    --symmetric --cipher-algo AES256 --output "$file" "$work/backup.tar"
  echo "Wrote $(basename "$file"): $(wc -l < "$work/tables.txt") tables, $(awk '{s+=$2} END {print s}' "$work/live-counts.txt") rows."
  rm -rf "$work"
}

write_backup "$db" "$out/good.tar.gpg"
write_backup "$db" "$out/missing-table.tar.gpg" --exclude-table=public.ai_usage
# A copy with one trigger of our own dropped: the first on public.processes, by name.
dropdb --if-exists avala_damaged >/dev/null 2>&1
createdb -T "$db" avala_damaged
trigger=$(psql -X -At -d avala_damaged -c "select tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'processes' and not t.tgisinternal order by tgname limit 1")
[ -n "$trigger" ] || { echo "No trigger on public.processes to drop." >&2; exit 2; }
psql -X -q -v ON_ERROR_STOP=1 -d avala_damaged -c "drop trigger \"$trigger\" on public.processes"
echo "Dropped the trigger $trigger from a copy."
write_backup avala_damaged "$out/missing-trigger.tar.gpg"
dropdb avala_damaged
