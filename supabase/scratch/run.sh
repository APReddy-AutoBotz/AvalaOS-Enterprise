#!/usr/bin/env bash
# The scratch database (supabase/scratch/README.md): build a database from nothing with the stand-ins and the
# repository's migrations in file order, then run every file in supabase/tests/ on its own fresh copy of it.
# Never points at the live project: it uses only the Postgres it is given by PGHOST/PGPORT/PGUSER (a local
# server in CI) and refuses a host that is not local. PGUSER is the server's superuser, not named postgres;
# the stand-ins run as it, and the migrations and the tests as postgres, as on Supabase.
#
#   supabase/scratch/run.sh            build, then run every test
#   supabase/scratch/run.sh name ...   build, then run only these tests (file names without .sql)
#   SHAPE_OUT=shape.txt supabase/scratch/run.sh   also write the built database's shape (shape.sql) there
#   BUILD_ONLY=1 supabase/scratch/run.sh           build only: the database avala_scratch is left in place, with
#                                                  its shape written to SHAPE_OUT if given (the restore rehearsal)
#   MIGRATIONS_DIR=dir ONLY_VERSIONS=list.txt …    build from that folder's migrations, only the versions the list
#                                                  names (one per line, first word), each of which must have a file
#                                                  (supabase/scratch/live-reference.sh: the migrations a backup's
#                                                  database had recorded)
#
# Exit 0 when the build passes and every test that can run passes; 1 when a test fails; 2 when the build fails.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
base="avala_scratch"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
# Where the tests are read from; the workflow points it at a deliberately broken copy once, to show a failure
# is caught.
tests_dir="${TESTS_DIR:-$root/supabase/tests}"

case "${PGHOST:-localhost}" in
  localhost|127.0.0.1|::1|/*) ;;
  *) echo "Refused: PGHOST is ${PGHOST}. The scratch database runs only on a local Postgres." >&2; exit 2 ;;
esac

psql_q() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

# The stand-ins need the server's superuser; the migrations and tests run as postgres, which on Supabase is not
# a superuser. So the superuser must have another name (supabase_admin, as on Supabase).
admin="${PGUSER:-$(whoami)}"
if [ "$admin" = "postgres" ]; then
  echo "Refused: connect as a superuser that is not named postgres (initdb -U supabase_admin). Our migrations" >&2
  echo "run as postgres, which on Supabase is not a superuser, and must run so here too." >&2
  exit 2
fi
is_super=$(psql -X -At -d postgres -c "select rolsuper from pg_roles where rolname = current_user" 2>/dev/null)
[ "$is_super" = "t" ] || { echo "Refused: $admin is not a superuser on this server." >&2; exit 2; }

# Tests that cannot run on the scratch database, with the reason (one per line: name<TAB>reason).
declare -A skip=()
if [ -f "$here/not-runnable.tsv" ]; then
  while IFS=$'\t' read -r name reason; do
    [ -z "$name" ] || [ "${name:0:1}" = "#" ] && continue
    skip["$name"]="$reason"
  done < "$here/not-runnable.tsv"
fi

echo "== Building $base from nothing"
dropdb --if-exists "$base" >/dev/null 2>&1
createdb "$base" || { echo "Could not create $base." >&2; exit 2; }
if ! out=$(psql_q -d "$base" -f "$here/stand-ins.sql" 2>&1); then
  echo "The stand-ins failed:" >&2; echo "$out" >&2; exit 2
fi
# As on Supabase: postgres may create schemas and extensions in the database, but does not own it.
psql_q -d "$base" -c "grant create on database $base to postgres" >/dev/null || exit 2

migrations_dir="${MIGRATIONS_DIR:-$root/supabase/migrations}"
only=""
if [ -n "${ONLY_VERSIONS:-}" ]; then
  only="$(awk 'NF {print $1}' "$ONLY_VERSIONS" | sort -u)"
  missing=""
  for v in $only; do
    ls "$migrations_dir"/"${v}"_*.sql >/dev/null 2>&1 || missing="$missing $v"
  done
  if [ -n "$missing" ]; then
    echo "::error::No migration file for the recorded version(s):$missing" >&2
    echo "The list names migrations this repository does not hold:$missing" >> "$summary"
    exit 2
  fi
fi

applied=0
for file in "$migrations_dir"/*.sql; do
  name="$(basename "$file")"
  if [ -n "$only" ] && ! grep -qx "${name%%_*}" <<< "$only"; then continue; fi
  if ! out=$(psql_q -U postgres -d "$base" --single-transaction -f "$file" 2>&1); then
    echo "FAILED to apply $name:" >&2
    echo "$out" | grep -E 'ERROR|LINE|DETAIL|HINT' | head -8 >&2
    {
      echo "### The scratch database could not be built"
      echo
      echo "Migration \`$name\` failed after $applied applied:"
      echo
      echo '```'
      echo "$out" | grep -E 'ERROR|LINE|DETAIL|HINT' | head -8
      echo '```'
    } >> "$summary"
    exit 2
  fi
  applied=$((applied + 1))
done
echo "   $applied migrations applied"

if [ "${BUILD_ONLY:-}" = "1" ]; then
  if [ -n "${SHAPE_OUT:-}" ]; then
    psql -X -At -v ON_ERROR_STOP=1 -d "$base" -f "$here/shape.sql" > "$SHAPE_OUT" || { echo "Could not read the shape." >&2; exit 2; }
    echo "== The shape: $(wc -l < "$SHAPE_OUT") lines in $SHAPE_OUT"
  fi
  echo "== Built only: $base is left in place"
  exit 0
fi

# The built database becomes a template, so each test starts from the same state and nothing one test leaves
# behind can reach another.
psql_q -d postgres -c "alter database $base with is_template true" >/dev/null || exit 2

if [ "$#" -gt 0 ]; then
  tests=(); for n in "$@"; do tests+=("$tests_dir/$n.sql"); done
else
  tests=("$tests_dir"/*.sql)
fi

pass=0; fail=0; skipped=0
rows=()
for file in "${tests[@]}"; do
  name="$(basename "$file" .sql)"
  if [ ! -f "$file" ]; then
    rows+=("| \`$name\` | not found | |"); fail=$((fail + 1)); echo "   $name: not found"; continue
  fi
  if [ -n "${skip[$name]:-}" ]; then
    rows+=("| \`$name\` | not runnable here | ${skip[$name]} |"); skipped=$((skipped + 1))
    echo "   $name: not runnable here (${skip[$name]})"; continue
  fi
  db="avala_t_$name"
  dropdb --if-exists "$db" >/dev/null 2>&1
  createdb -T "$base" "$db" || { echo "Could not copy $base." >&2; exit 2; }
  # Each test ends with the error ALL_TESTS_PASSED, which rolls everything back; any other error names the
  # failed check. psql stops at the first error, so what follows a failure is not run.
  out=$(psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$db" -f "$file" 2>&1)
  dropdb "$db" >/dev/null 2>&1
  first=$(echo "$out" | grep -m1 -E '^(psql:.*)?ERROR:' | sed -E 's/^psql:[^ ]* ERROR:  /ERROR:  /')
  if echo "$first" | grep -q 'ALL_TESTS_PASSED'; then
    groups=$(echo "$first" | sed -nE 's/.*ALL_TESTS_PASSED ?\(?([^)]*)\)?.*/\1/p')
    rows+=("| \`$name\` | passed | ${groups:-} |"); pass=$((pass + 1)); echo "   $name: passed ${groups:+($groups)}"
  else
    [ -z "$first" ] && first="ended without ALL_TESTS_PASSED"
    reason=$(echo "$first" | sed -E 's/^ERROR:  //' | cut -c1-200 | sed 's/|/\\|/g')
    rows+=("| \`$name\` | **failed** | $reason |"); fail=$((fail + 1)); echo "   $name: FAILED: $reason"
  fi
done

psql_q -d postgres -c "alter database $base with is_template false" >/dev/null
# The built database's shape, to compare with another database's (compare-shape.mjs), before it goes.
if [ -n "${SHAPE_OUT:-}" ]; then
  psql -X -At -v ON_ERROR_STOP=1 -d "$base" -f "$here/shape.sql" > "$SHAPE_OUT" || { echo "Could not read the shape." >&2; exit 2; }
  echo "== The shape: $(wc -l < "$SHAPE_OUT") lines in $SHAPE_OUT"
fi
dropdb --if-exists "$base" >/dev/null 2>&1

{
  echo "### Database tests on a scratch database"
  echo
  echo "$applied migrations applied from nothing. $pass passed, $fail failed, $skipped not runnable here."
  echo
  echo "| Test | Result | Groups, or why |"
  echo "| --- | --- | --- |"
  printf '%s\n' "${rows[@]}"
} >> "$summary"

echo "== $pass passed, $fail failed, $skipped not runnable here"
[ "$fail" -eq 0 ]
