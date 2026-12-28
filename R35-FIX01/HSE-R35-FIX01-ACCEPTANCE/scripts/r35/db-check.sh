#!/usr/bin/env bash
# R35 database readiness checks (read-only SQL only; never applies DDL/DML).
# Usage: db-check.sh pre|post|consistency|failure [--output=FILE]
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

ACTION="${1:-}"
[ -x "$SCRIPT_DIR/r35-common.sh" ] || true
case "$ACTION" in pre|post|consistency|failure) ;; *) echo "usage: $0 pre|post|consistency|failure [--output=FILE]" >&2; exit "$R35_EXIT_USAGE" ;; esac
shift || true
OUT=""
for arg in "$@"; do
  case "$arg" in --output=*) OUT="${arg#--output=}";; *) r35_die "$R35_EXIT_USAGE" "unknown argument: $arg";; esac
done
[ -n "$OUT" ] || OUT="${TMPDIR:-/tmp}/r35-db-${ACTION}-$$.txt"
: > "$OUT"

r35_require_cmd psql
DB_HOST="${R35_DB_HOST:-127.0.0.1}"
DB_PORT="${R35_DB_PORT:-5432}"
DB_USER="${R35_DB_USER:-postgres}"
DB_NAME="${R35_DB_NAME:-}"
[ -n "$DB_NAME" ] || r35_die "$R35_EXIT_USAGE" "R35_DB_NAME is required (never defaulted to a production database)"
if ! r35_safe_test_db_name "$DB_NAME"; then
  if [ "${R35_DB_MODE:-}" = "readonly" ] && [ "${R35_ALLOW_PRODUCTION_READONLY:-}" = "YES" ]; then
    r35_warn "production read-only database authorized for read-only check: $DB_NAME"
  else
    r35_die "$R35_EXIT_BLOCKED" "refusing non-test database '$DB_NAME' without R35_DB_MODE=readonly and R35_ALLOW_PRODUCTION_READONLY=YES"
  fi
fi
export PGHOST="$DB_HOST" PGPORT="$DB_PORT" PGUSER="$DB_USER" PGDATABASE="$DB_NAME"
export PGCONNECT_TIMEOUT="${R35_DB_CONNECT_TIMEOUT:-5}"
export PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000'
PSQL=(psql -X -w -v ON_ERROR_STOP=1 -At)

sql() { "${PSQL[@]}" -c "$1" | tr -d '\r'; }
say() { printf '%s\n' "$*" | tee -a "$OUT"; }

if ! sql "SELECT 1" >/dev/null 2>"${OUT}.err"; then
  say "STATUS=FAIL action=$ACTION reason=connection_or_auth_failure"
  r35_die "$R35_EXIT_FAIL" "DB check failed (read-only); see ${OUT}.err (no credentials printed)"
fi
SERVER_NUM="$(sql "SELECT current_setting('server_version_num')::int")"
DB_ACTUAL="$(sql "SELECT current_database()")"
USER_ACTUAL="$(sql "SELECT current_user")"
say "STATUS=OK action=$ACTION server_version_num=$SERVER_NUM database=$DB_ACTUAL user=$USER_ACTUAL"
if [ "$SERVER_NUM" -lt 130000 ]; then say "CHECK version=FAIL required>=130000 actual=$SERVER_NUM"; r35_die "$R35_EXIT_FAIL" "PostgreSQL version too old"; fi
say "CHECK version=PASS actual=$SERVER_NUM"

LEDGER_EXISTS="$(sql "SELECT (to_regclass('public.schema_migrations') IS NOT NULL)::text")"
say "CHECK migration_ledger_exists=$LEDGER_EXISTS"

case "$ACTION" in
  pre)
    if [ "$LEDGER_EXISTS" = "true" ]; then
      say "CHECK ledger_readable=PASS"
      sql "SELECT 'applied='||version||':'||left(sha256,12) FROM public.schema_migrations ORDER BY version" | sed 's/^/LEDGER /' | tee -a "$OUT" >/dev/null
      say "applied_count=$(sql "SELECT count(*) FROM public.schema_migrations")"
    else
      say "CHECK ledger_readable=NOT_RUN (fresh database; ledger created by migration runner)"
    fi
    say "CHECK lock_available=$(sql "SELECT (count(*) = 0)::text FROM pg_locks WHERE locktype='advisory' AND objid=781003001")"
    say "CHECK active_write_tx=$(sql "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid <> pg_backend_pid() AND query ILIKE '%INSERT%'")"
    ;;
  post)
    REQUIRED_TABLES="${R35_REQUIRED_TABLES:-schema_migrations}"
    MISSING=0
    for t in $REQUIRED_TABLES; do
      ok="$(sql "SELECT (to_regclass('public.$t') IS NOT NULL)::text")"
      say "CHECK table:$t=$ok"; [ "$ok" = "true" ] || MISSING=$((MISSING+1))
    done
    [ "$LEDGER_EXISTS" = "true" ] || { say "CHECK ledger_required=FAIL"; exit "$R35_EXIT_FAIL"; }
    say "CHECK tables_missing=$MISSING"
    [ "$MISSING" = "0" ] || exit "$R35_EXIT_FAIL"
    ;;
  consistency)
    # Verify migration ledger SHA256 values match repository SQL files (read-only).
    if [ "$LEDGER_EXISTS" != "true" ]; then say "CHECK consistency=FAIL reason=ledger_missing"; exit "$R35_EXIT_FAIL"; fi
    MIG_DIR="${R35_MIGRATION_DIR:-$(cd "$SCRIPT_DIR/../../server/db/migrations" && pwd)}"
    BAD=0; CHECKED=0
    while IFS='|' read -r ver name sha; do
      [ -n "$ver" ] || continue
      candidate="$(find "$MIG_DIR" -type f -name "${ver}_*.sql" ! -path "*/rollback/*" 2>/dev/null | sort | head -1)"
      if [ -z "$candidate" ]; then say "CHECK ledger_sha:$ver=FAIL(reason=file_missing)"; BAD=$((BAD+1)); continue; fi
      actual="$(r35_sha256 "$candidate")"
      if [ "$actual" != "$sha" ]; then say "CHECK ledger_sha:$ver=FAIL"; BAD=$((BAD+1)); else say "CHECK ledger_sha:$ver=PASS"; fi
      CHECKED=$((CHECKED+1))
    done < <(sql "SELECT version||'|'||name||'|'||sha256 FROM public.schema_migrations ORDER BY version")
    say "CHECK consistency_checked=$CHECKED mismatched=$BAD"
    [ "$BAD" = "0" ] || exit "$R35_EXIT_FAIL"
    ;;
  failure)
    say "CHECK lock_held=$(sql "SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND objid=781003001")"
    say "CHECK invalid_or_unlogged_indexes=$(sql "SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE NOT i.indisvalid")"
    if [ "$LEDGER_EXISTS" = "true" ]; then
      say "CHECK failed_migration_markers=$(sql "SELECT count(*) FROM public.schema_migrations WHERE sha256 !~ '^[0-9a-f]{64}$'")"
    else
      say "CHECK failed_migration_markers=NOT_RUN ledger_missing=true"
    fi
    ;;
esac
say "FINAL=OK action=$ACTION output=$OUT"
exit "$R35_EXIT_OK"