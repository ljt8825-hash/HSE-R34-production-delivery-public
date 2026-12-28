#!/usr/bin/env bash
# R35 unified validation entry. Fail-fast; explicit exit codes (0 pass/PASS_WITH_GAPS, 1 validation failure, 2 usage, 3 blocked).
# Local destructive checks (isolated test DBs only) run ONLY when R35_ALLOW_LOCAL_TEST_DB=YES and host is localhost.
# Never uses production env vars: local checks force 127.0.0.1 and test_* databases. No secret values are logged.
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

OUT_DIR=""
for arg in "$@"; do
  case "$arg" in
    --output-dir=*) OUT_DIR="${arg#--output-dir=}" ;;
    --help|-h) sed -n '2,5p' "$0"; exit 0 ;;
    *) r35_die "$R35_EXIT_USAGE" "unknown argument: $arg" ;;
  esac
done
STAMP="$(date -u '+%Y%m%dT%H%M%SZ')"
[ -n "$OUT_DIR" ] || OUT_DIR="${TMPDIR:-/tmp}/r35-validation-$STAMP"
mkdir -p "$OUT_DIR" || r35_die "$R35_EXIT_BLOCKED" "cannot create output directory"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"
TMPBASE="${TMPDIR:-/tmp}"
export TMPDIR="$TMPBASE"
RESULTS_TSV="$OUT_DIR/steps.tsv"
: > "$RESULTS_TSV"
FAILED=0
SKIPPED=0
LOCAL_ALLOWED=0
if [ "${R35_ALLOW_LOCAL_TEST_DB:-}" = "YES" ]; then LOCAL_ALLOWED=1; fi
LOCAL_HOST="127.0.0.1"
LOCAL_PORT="5432"
LOCAL_USER="postgres"

record() { printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" >> "$RESULTS_TSV"; }

run_step() {
  local name="$1"; shift
  local log="$OUT_DIR/$name.log"
  r35_log "STEP $name"
  "$@" >"$log" 2>&1
  local rc=$?
  if [ "$rc" = "0" ]; then
    record "$name" "PASS" "$rc" "$log"
  else
    record "$name" "FAIL" "$rc" "$log"
    FAILED=1
  fi
  return "$rc"
}

skip_step() { record "$1" "NOT_RUN" "0" "$2"; r35_log "STEP $1 NOT_RUN: $2"; SKIPPED=$((SKIPPED+1)); }

run_optional() {
  local name="$1"; shift
  if [ "$LOCAL_ALLOWED" != "1" ]; then
    skip_step "$name" "R35_ALLOW_LOCAL_TEST_DB!=YES; local isolated PG check not executed (prepared only)"
    return 0
  fi
  if ! r35_is_local_host "$LOCAL_HOST"; then r35_die "$R35_EXIT_BLOCKED" "non-local host refused"; fi
  run_step "$name" "$@"
}

# 0. R35-FIX01 dedicated documentation unquoted credential scanner regression tests.
run_step "r35-fix01-scanner-tests" bash "$ROOT/scripts/r35/test-r35-fix01-scanner.sh" || true
# 0b. R35-FIX02 dedicated generic-prefix pseudo-code boundary regression tests.
[ "$FAILED" = "0" ] && { run_step "r35-fix02-scanner-tests" bash "$ROOT/scripts/r35/test-r35-fix02-scanner.sh" || true; }
# 0c. R35-FIX03 dedicated generic whitespace boundary regression tests.
[ "$FAILED" = "0" ] && { run_step "r35-fix03-scanner-tests" bash "$ROOT/scripts/r35/test-r35-fix03-scanner.sh" || true; }
# 0d. R35-FIX04 dedicated generic delimiter boundary regression tests.
[ "$FAILED" = "0" ] && { run_step "r35-fix04-scanner-tests" bash "$ROOT/scripts/r35/test-r35-fix04-scanner.sh" || true; }
# 0e. R35-FIX05 dedicated TypeScript declaration-context boundary regression tests.
[ "$FAILED" = "0" ] && { run_step "r35-fix05-scanner-tests" bash "$ROOT/scripts/r35/test-r35-fix05-scanner.sh" || true; }
# 1. R34 known defects regression (A1 placeholder, A2 sensitive URL, A3 backup env protection, plus R35 scripts).
[ "$FAILED" = "0" ] && { run_step "r34-known-defects-regression" bash "$ROOT/scripts/r35/test-r35-hardening.sh" || true; }

# 2. Credential security scanner full regression (includes R34 168 + R35 additions).
[ "$FAILED" = "0" ] && { run_step "credential-security-scan-tests" bash "$ROOT/scripts/ci/test-security-scan.sh" || true; }

# 3. DB_PASSWORD env protection isolated tests (PATH stubs, no real DB).
[ "$FAILED" = "0" ] && { run_step "backup-env-protection-tests" bash "$ROOT/scripts/ci/test-backup-script-env.sh" || true; }

# 4. URL sensitive info assertions are part of step 1; record them explicitly without duplicating the run.
if [ "$FAILED" = "0" ]; then
  if grep -q "R35-A2 sensitive URL" "$OUT_DIR/r34-known-defects-regression.log" 2>/dev/null || grep -q "sensitive" "$OUT_DIR/r34-known-defects-regression.log" 2>/dev/null; then
    record "url-sensitive-info" "PASS" "0" "$OUT_DIR/r34-known-defects-regression.log"
  else
    record "url-sensitive-info" "FAIL" "1" "$OUT_DIR/r34-known-defects-regression.log"; FAILED=1
  fi
fi

# 5. Backup/restore scripts static syntax + password assignment guard.
if [ "$FAILED" = "0" ]; then
  run_step "backup-scripts-static" bash -c "
    set -e
    cd '$ROOT'
    for f in server/scripts/backup.sh server/scripts/restore.sh deploy/backup-db.sh deploy/cron-backup.sh; do bash -n \"\$f\"; done
    ! grep -nE '(^|[[:space:]])(DB_PASSWORD|PGPASSWORD)=(\"\"|\x27\x27)' server/scripts/backup.sh server/scripts/restore.sh deploy/backup-db.sh deploy/cron-backup.sh
    echo 'bash -n OK for 4 scripts; no unconditional empty password assignment'
  " || true
fi

# 6. Compose static parse (precheck static also runs secret scan, deploy hash, disk, static env checks).
[ "$FAILED" = "0" ] && { run_step "compose-and-precheck-static" bash "$ROOT/scripts/r35/precheck.sh" --mode=static --output="$OUT_DIR/precheck-static" || true; }

# 7/8. PG compatibility + migration static/local dry-run (isolated test_ database only).
if [ "$FAILED" = "0" ]; then
  if [ "$LOCAL_ALLOWED" != "1" ]; then
    skip_step "pg-compatibility-migration-isolated" "R35_ALLOW_LOCAL_TEST_DB!=YES; prepared only"
  else
    log="$OUT_DIR/pg-compatibility-migration-isolated.log"
    (
      set -euo pipefail
      cd "$ROOT"
      r35_require_cmd psql
      command -v node >/dev/null 2>&1 || r35_die 1 "node missing"
      export PGHOST="$LOCAL_HOST" PGPORT="$LOCAL_PORT" PGUSER="$LOCAL_USER" PGCONNECT_TIMEOUT=5
      TDB="test_r35_validation_${STAMP}_$$"
      cleanup() { psql -X -w -d postgres -c "DROP DATABASE IF EXISTS \"$TDB\" WITH (FORCE)" >/dev/null 2>&1 || true; }
      trap cleanup EXIT
      psql -X -w -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$TDB\"" >/dev/null
      echo "psql_version=$(psql -X -w -d postgres -Atc 'SHOW server_version')"
      echo "server_version_num=$(psql -X -w -d postgres -Atc 'SHOW server_version_num')"
      psql -X -w -d "$TDB" -v ON_ERROR_STOP=1 -c "CREATE TABLE public.users (id serial PRIMARY KEY); CREATE TABLE public.employee (id bigint PRIMARY KEY);" >/dev/null
      DB_HOST="$LOCAL_HOST" DB_PORT="$LOCAL_PORT" DB_USER="$LOCAL_USER" DB_NAME="$TDB" \
        node scripts/deploy/r07-r04-baseline-precheck.cjs --db "$TDB" --report "$OUT_DIR/migration-precheck-isolated.json"
      DB_HOST="$LOCAL_HOST" DB_PORT="$LOCAL_PORT" DB_USER="$LOCAL_USER" DB_NAME="$TDB" \
        node scripts/deploy/db-migrate.cjs --db "$TDB" --with-base --with-r04-baseline --dry-run --report "$OUT_DIR/migration-dryrun-isolated.json"
      R35_DB_HOST="$LOCAL_HOST" R35_DB_PORT="$LOCAL_PORT" R35_DB_USER="$LOCAL_USER" R35_DB_NAME="$TDB" \
        bash scripts/r35/db-check.sh pre --output="$OUT_DIR/db-check-pre-isolated.txt"
      R35_DB_HOST="$LOCAL_HOST" R35_DB_PORT="$LOCAL_PORT" R35_DB_USER="$LOCAL_USER" R35_DB_NAME="$TDB" \
        bash scripts/r35/db-check.sh failure --output="$OUT_DIR/db-check-failure-isolated.txt"
      echo "isolated_migration_dryrun=PASS database=$TDB"
    ) >"$log" 2>&1
    rc=$?
    if [ "$rc" = "0" ]; then record "pg-compatibility-migration-isolated" "PASS" "$rc" "$log";
    else record "pg-compatibility-migration-isolated" "FAIL" "$rc" "$log"; FAILED=1; fi
  fi
fi

# 9. Backup integrity: non-DB config/app backup archive + SHA256 + archive structural verification.
if [ "$FAILED" = "0" ]; then
  run_step "config-app-backup-integrity" bash -c "
    set -e
    cd '$ROOT'
    bash scripts/r35/config-app-backup.sh --backup-root='$OUT_DIR/config-app-backup' --label=validation
    arch=\$(find '$OUT_DIR/config-app-backup' -type f -name 'config-app-*.tar.gz' | head -1)
    [ -n \"\$arch\" ] || { echo 'config/app backup archive not found' >&2; exit 1; }
    bash scripts/r35/backup-integrity-check.sh --file=\"\$arch\" --output='$OUT_DIR/config-app-backup-integrity.json'
  " || true
fi

# 10. Isolated real restore drill (creates/drops dedicated local test_r35_drill_* DBs).
[ "$FAILED" = "0" ] && { run_optional "isolated-restore-drill" bash "$ROOT/scripts/r35/restore-drill.sh" --output="$OUT_DIR/restore-drill" || true; }

# 11/12. Deploy preflight + rollback gate are asserted in hardening; record explicit prepared/executed gate status.
if [ "$FAILED" = "0" ]; then
  for pair in "deploy-preflight:deploy preflight" "rollback-gate:rollback gate"; do
    n="${pair%%:*}"; needle="${pair#*:}"
    if grep -q "$needle" "$OUT_DIR/r34-known-defects-regression.log" 2>/dev/null; then
      record "$n" "PASS" "0" "$OUT_DIR/r34-known-defects-regression.log"
    else
      record "$n" "FAIL" "1" "$OUT_DIR/r34-known-defects-regression.log"; FAILED=1
    fi
  done
fi

if [ "$FAILED" != "0" ]; then RESULT="FAIL"; EXIT=1; elif [ "$SKIPPED" != "0" ]; then RESULT="PASS_WITH_GAPS"; EXIT=0; else RESULT="PASS"; EXIT=0; fi

node - "$RESULTS_TSV" "$OUT_DIR/validation-summary.json" "$RESULT" "$EXIT" <<'NODE'
const fs = require('fs');
const [tsv, out, result, exitCode] = process.argv.slice(2);
const steps = fs.readFileSync(tsv, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
  const [name, status, code, log] = line.split('\t');
  return { name, status, exitCode: Number(code), log };
});
fs.writeFileSync(out, JSON.stringify({
  task: 'HSE-R35-UNIFIED-VALIDATION',
  generatedAt: new Date().toISOString(),
  result,
  exitCode: Number(exitCode),
  steps,
  note: 'Local isolated DB tests only run with R35_ALLOW_LOCAL_TEST_DB=YES on localhost/test_* databases. No production operations.'
}, null, 2) + '\n');
NODE
r35_log "validation result=$RESULT exit=$EXIT summary=$OUT_DIR/validation-summary.json"
exit "$EXIT"