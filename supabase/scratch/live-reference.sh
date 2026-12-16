#!/usr/bin/env bash
# The reference for a nightly restore rehearsal: the shape of a database built from exactly the migrations the
# backed-up database had recorded (the backup's migrations.txt, written by .github/workflows/backup.yml when the
# rehearsal after the backup is switched on). The live database can be ahead of the checked-out branch (a migration
# applied before its release) and behind `next` (one merged but not applied), so neither branch's folder is right
# on its own: the files come from this checkout, and from OTHER_DIR (`next`'s migrations) for any version this
# checkout lacks. A recorded version with no file in either stops the build and is named.
#
#   OTHER_DIR=next-tree/supabase/migrations SHAPE_OUT=ref.txt supabase/scratch/live-reference.sh migrations.txt
#
# Leaves avala_scratch built, as run.sh BUILD_ONLY=1 does. Local Postgres only (run.sh refuses any other host).
set -euo pipefail
list="${1:?Give the migrations.txt from the backup.}"
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
dir="$(mktemp -d)"
cp "$root"/supabase/migrations/*.sql "$dir"/
from_other=0
if [ -n "${OTHER_DIR:-}" ] && [ -d "$OTHER_DIR" ]; then
  for f in "$OTHER_DIR"/*.sql; do
    v="$(basename "$f")"; v="${v%%_*}"
    if ! ls "$dir"/"${v}"_*.sql >/dev/null 2>&1; then cp "$f" "$dir"/; from_other=$((from_other + 1)); fi
  done
fi
# Three live records have no file of their own: each was folded into the file before it when the files took their
# recorded versions (#414), and the live shape comparison (#392) showed they build the same. They are left out of the
# build by name; any other recorded version with no file still stops it.
folded="process_sources_segment_count confirm_proposals_snapshot workspace_audit_clock"
wanted="$dir/recorded.txt"
awk -v f="$folded" 'BEGIN { n = split(f, a, " "); for (i = 1; i <= n; i++) skip[a[i]] = 1 } NF && !($2 in skip)' "$list" > "$wanted"
left_out=$(awk -v f="$folded" 'BEGIN { n = split(f, a, " "); for (i = 1; i <= n; i++) skip[a[i]] = 1 } NF && ($2 in skip) { printf "%s%s", sep, $2; sep = ", " }' "$list")
[ -z "$left_out" ] || echo "Left out as folded into the file before each: $left_out."
recorded=$(awk 'NF' "$list" | wc -l)
echo "The backup's database had recorded $recorded migrations; $from_other files are taken from ${OTHER_DIR:-nowhere} as this checkout lacks them."
MIGRATIONS_DIR="$dir" ONLY_VERSIONS="$wanted" BUILD_ONLY=1 "$here/run.sh"
