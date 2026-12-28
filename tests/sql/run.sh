#!/bin/sh
# Applies every migration to a throwaway local Postgres and checks the access rules.
# Needs initdb, pg_ctl and psql (Homebrew: postgresql@17). Never touches the real project.
set -eu
cd "$(dirname "$0")/../.."
dir=$(mktemp -d "${TMPDIR:-/tmp}/ep-sql.XXXXXX")
export LC_ALL=C PGHOST="$dir" PGPORT=55433 PGUSER=postgres PGOPTIONS='-c client_min_messages=warning'
trap 'pg_ctl -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT
initdb -D "$dir/data" -U postgres -A trust >/dev/null
pg_ctl -D "$dir/data" -o "-p $PGPORT -k $dir -c listen_addresses=''" -l "$dir/log" -w start >/dev/null
sql() { psql -qX -v ON_ERROR_STOP=1 "$@"; }

sql -f tests/sql/supabase-stub.sql >/dev/null
for migration in supabase/migrations/*.sql; do
  case "$migration" in *_viewers.sql) sql -f tests/sql/single-family.sql >/dev/null ;; esac
  sql -1 -f "$migration" >/dev/null
done
result=$(for file in viewers cleanup extension retention; do sql -f "tests/sql/$file.sql" || echo "FAIL $file.sql stopped early"; done | grep -E '^(ok|FAIL) ')
echo "$result"
! echo "$result" | grep -q '^FAIL'
