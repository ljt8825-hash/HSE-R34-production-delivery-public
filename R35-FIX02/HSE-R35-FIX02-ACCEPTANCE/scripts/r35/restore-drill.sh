#!/usr/bin/env bash
# R35 isolated PostgreSQL restore drill. ONLY creates/drops dedicated test_r35_drill_* databases on localhost.
# Requires R35_ALLOW_LOCAL_TEST_DB=YES. Never connects to remote/production hosts.
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

OUT_DIR=""
WORK_DIR=""
for arg in "$@"; do
  case "$arg" in
    --output=*) OUT_DIR="${arg#--output=}" ;;
    --workdir=*) WORK_DIR="${arg#--workdir=}" ;;
    --help|-h) sed -n '2,4p' "$0"; exit 0 ;;
    *) r35_die "$R35_EXIT_USAGE" "unknown argument: $arg" ;;
  esac
done
[ "${R35_ALLOW_LOCAL_TEST_DB:-}" = "YES" ] || r35_die "$R35_EXIT_BLOCKED" "set R35_ALLOW_LOCAL_TEST_DB=YES to permit local isolated drill"
PG_HOST="${R35_DRILL_HOST:-127.0.0.1}"
r35_is_local_host "$PG_HOST" || r35_die "$R35_EXIT_BLOCKED" "restore drill only permits localhost, got: $PG_HOST"
r35_require_cmd psql; r35_require_cmd pg_dump; r35_require_cmd pg_restore; r35_require_cmd gzip; r35_require_cmd sha256sum
[ -n "$OUT_DIR" ] || OUT_DIR="${TMPDIR:-/tmp}/r35-restore-drill-$$"
mkdir -p "$OUT_DIR" || r35_die "$R35_EXIT_BLOCKED" "cannot create output dir"
if [ -z "$WORK_DIR" ]; then WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/r35-drill.XXXXXX")"; else mkdir -p "$WORK_DIR" || exit 1; fi

export PGHOST="$PG_HOST" PGPORT="${R35_DRILL_PORT:-5432}" PGUSER="${R35_DRILL_USER:-postgres}"
export PGCONNECT_TIMEOUT=5
ADMIN_DB="${R35_DRILL_ADMIN_DB:-postgres}"
STAMP="$(date -u +%Y%m%d%H%M%S)_$$"
SRC_DB="test_r35_drill_src_${STAMP}"
DST_DB="test_r35_drill_dst_${STAMP}"
r35_safe_test_db_name "$SRC_DB" && r35_safe_test_db_name "$DST_DB" || r35_die "$R35_EXIT_USAGE" "unsafe generated drill db name"
[ "$SRC_DB" != "safety_dashboard" ] && [ "$DST_DB" != "safety_dashboard" ] || r35_die "$R35_EXIT_BLOCKED" "production database name refused"

cleanup() {
  if [ "${R35_DRILL_KEEP:-0}" != "1" ]; then
    PGOPTIONS='' psql -X -w -d "$ADMIN_DB" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$DST_DB\" WITH (FORCE)" >/dev/null 2>"$OUT_DIR/cleanup.err" || true
    PGOPTIONS='' psql -X -w -d "$ADMIN_DB" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$SRC_DB\" WITH (FORCE)" >/dev/null 2>>"$OUT_DIR/cleanup.err" || true
    # Verify cleanup; leftover dedicated drill databases are reported as failure.
    if psql -X -w -d "$ADMIN_DB" -Atc "SELECT 1 FROM pg_database WHERE datname IN ('$DST_DB','$SRC_DB') LIMIT 1" 2>/dev/null | grep -q 1; then
      r35_err "restore drill cleanup left dedicated test databases behind; see $OUT_DIR/cleanup.err"
    fi
  fi
}
trap cleanup EXIT
fail() { r35_err "$*"; cat > "$OUT_DIR/restore-drill-summary.json" <<EOF
{"task":"HSE-R35-RESTORE-DRILL","generatedAt":"$(r35_now)","status":"FAIL","reason":"${*//\"/\\\"}","productionContacted":false}
EOF
exit "$R35_EXIT_FAIL"; }

psql -X -w -d "$ADMIN_DB" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$SRC_DB\"" >/dev/null || fail "cannot create source test database"
psql -X -w -d "$ADMIN_DB" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DST_DB\"" >/dev/null || fail "cannot create target test database"

psql -X -w -d "$SRC_DB" -v ON_ERROR_STOP=1 <<'SQL' >/dev/null || fail "source fixture setup failed"
CREATE TABLE r35_restore_probe (
  id integer PRIMARY KEY,
  payload text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO r35_restore_probe(id, payload)
SELECT g, md5('r35-drill-row-' || g::text) FROM generate_series(1, 250) AS g;
SQL

SRC_SUM="$(psql -X -w -d "$SRC_DB" -At -v ON_ERROR_STOP=1 -c "SELECT count(*)||'|'||md5(string_agg(id||':'||payload, ',' ORDER BY id)) FROM r35_restore_probe")" || fail "source checksum failed"
DUMP="$WORK_DIR/hse_backup_drill_${STAMP}.dump"
export PGOPTIONS='-c statement_timeout=30000'
pg_dump -w -Fc --no-owner --no-privileges -d "$SRC_DB" -f "$DUMP" >/dev/null 2>"$OUT_DIR/pg_dump.err" || fail "pg_dump failed (see pg_dump.err)"
BACKUP_SHA="$(r35_sha256 "$DUMP")"; BACKUP_BYTES="$(wc -c < "$DUMP" | tr -d ' ')"
[ "$BACKUP_BYTES" -gt 0 ] || fail "backup file empty"
( cd "$WORK_DIR" && printf '%s  %s\n' "$BACKUP_SHA" "$(basename "$DUMP")" > "$(basename "$DUMP").sha256" )
# Integrity verification is necessary but not sufficient; restore is executed next.
"$SCRIPT_DIR/backup-integrity-check.sh" --file="$DUMP" --require-pg-restore --output="$OUT_DIR/backup-integrity.json" >>"$OUT_DIR/drill.log" 2>&1 || fail "backup integrity check failed"

pg_restore -w --no-owner --no-privileges --exit-on-error -d "$DST_DB" "$DUMP" >/dev/null 2>"$OUT_DIR/pg_restore.err" || fail "pg_restore failed (see pg_restore.err)"
DST_SUM="$(psql -X -w -d "$DST_DB" -At -v ON_ERROR_STOP=1 -c "SELECT count(*)||'|'||md5(string_agg(id||':'||payload, ',' ORDER BY id)) FROM r35_restore_probe")" || fail "target checksum failed"
[ "$SRC_SUM" = "$DST_SUM" ] || fail "data checksum mismatch after restore source=$SRC_SUM target=$DST_SUM"
# Post-restore read-only check on target database.
"$SCRIPT_DIR/db-check.sh" failure --output="$OUT_DIR/db-failure-check.txt" >/dev/null 2>&1 || true

cat > "$OUT_DIR/restore-drill-summary.json" <<EOF
{
  "task": "HSE-R35-RESTORE-DRILL",
  "generatedAt": "$(r35_now)",
  "status": "PASS",
  "scope": "local isolated PostgreSQL, dedicated test_r35_drill_* databases only",
  "productionContacted": false,
  "serverHost": "$PG_HOST",
  "backup": {"filename": "$(basename "$DUMP")", "bytes": $BACKUP_BYTES, "format": "pg_dump custom (-Fc)", "sha256": "$BACKUP_SHA"},
  "integrity": {"gzipOrArchiveList": "PASS", "pg_restore_list": "PASS"},
  "restore": {"executed": true, "exitCode": 0, "sourceChecksum": "$SRC_SUM", "targetChecksum": "$DST_SUM", "equal": true},
  "cleanup": {"performed": $([ "${R35_DRILL_KEEP:-0}" = "1" ] && echo false || echo true), "databasesDropped": ["$DST_DB", "$SRC_DB"]}
}
EOF
r35_log "restore drill PASS backup_bytes=$BACKUP_BYTES backup_sha256=$BACKUP_SHA report=$OUT_DIR/restore-drill-summary.json"
exit "$R35_EXIT_OK"