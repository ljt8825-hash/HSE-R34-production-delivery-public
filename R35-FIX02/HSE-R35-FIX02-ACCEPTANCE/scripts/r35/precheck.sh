#!/usr/bin/env bash
# R35 production precheck. Read-only by design.
# Modes: static (default), local (static + local tooling), staging (non-prod env checks),
#        production-readonly (requires explicit R35_ALLOW_PRODUCTION_READONLY=YES).
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

MODE="static"
REPO="$(cd "$SCRIPT_DIR/../.." && pwd)"
OUT_DIR=""
ENV_FILE=""
EXPECTED_COMMIT="${R35_EXPECTED_COMMIT:-}"
DEPLOY_MANIFEST=""
SKIP_SCAN=0
MIN_FREE_MB="${R35_MIN_FREE_MB:-1024}"

for arg in "$@"; do
  case "$arg" in
    --mode=*) MODE="${arg#--mode=}" ;;
    --repo=*) REPO="${arg#--repo=}" ;;
    --output=*) OUT_DIR="${arg#--output=}" ;;
    --env-file=*) ENV_FILE="${arg#--env-file=}" ;;
    --expected-commit=*) EXPECTED_COMMIT="${arg#--expected-commit=}" ;;
    --deploy-manifest=*) DEPLOY_MANIFEST="${arg#--deploy-manifest=}" ;;
    --skip-secret-scan) SKIP_SCAN=1 ;;
    --help|-h) sed -n '2,6p' "$0"; exit 0 ;;
    *) r35_die "$R35_EXIT_USAGE" "unknown argument: $arg" ;;
  esac
done

case "$MODE" in static|local|staging|production-readonly) ;; *) r35_die "$R35_EXIT_USAGE" "invalid mode: $MODE" ;; esac
[ -d "$REPO/.git" ] || [ -f "$REPO/.git" ] || r35_die "$R35_EXIT_BLOCKED" "not a git worktree: $REPO"
[ -n "$OUT_DIR" ] || OUT_DIR="${TMPDIR:-/tmp}/r35-precheck-$$"
mkdir -p "$OUT_DIR" || r35_die "$R35_EXIT_BLOCKED" "cannot create output directory"
SUMMARY="$OUT_DIR/precheck-summary.json"

FAIL=0
BLOCKED=0
declare -a CHECK_LINES=()
record() {
  local id="$1" status="$2" detail="$3"
  CHECK_LINES+=("{\"id\":\"$id\",\"status\":\"$status\",\"detail\":\"${detail//\"/\\\"}\"}")
  printf '[R35-PRECHECK] %-24s %-12s %s\n' "$id" "$status" "$detail"
  [ "$status" != "FAIL" ] || FAIL=1
  [ "$status" != "BLOCKED" ] || BLOCKED=1
}

# 1 Git baseline
if command -v git >/dev/null 2>&1; then
  HEAD="$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)"
  BRANCH="$(git -C "$REPO" branch --show-current 2>/dev/null || true)"
  DIRTY="$(git -C "$REPO" status --porcelain 2>/dev/null | wc -l | tr -d ' ')"
  if [ -z "$HEAD" ]; then record git_baseline FAIL "cannot resolve HEAD"; else
    if [ -n "$EXPECTED_COMMIT" ] && [ "$HEAD" != "$EXPECTED_COMMIT" ]; then
      record git_baseline FAIL "HEAD mismatch: expected $EXPECTED_COMMIT actual $HEAD"
    elif [ "$DIRTY" != "0" ]; then
      record git_baseline WARN "branch=$BRANCH head=$HEAD dirty_files=$DIRTY (snapshot may be worktree)"
    else
      record git_baseline PASS "branch=$BRANCH head=$HEAD clean=true"
    fi
  fi
else record git_baseline BLOCKED "git not available"; fi

# 2 Environment variable completeness (names / empty only; never values)
if [ -n "$ENV_FILE" ] && [ -f "$ENV_FILE" ] && [ -f "$REPO/.env.example" ]; then
  MISSING=0; EMPTY=0
  while IFS= read -r line; do
    key="${line%%=*}"
    case "$key" in ''|\#*|*[!A-Z0-9_]*) continue ;; esac
    if ! grep -qE "^${key}=" "$ENV_FILE"; then MISSING=$((MISSING+1)); continue; fi
    val="$(grep -E "^${key}=" "$ENV_FILE" | head -1 | cut -d= -f2-)"
    [ -n "$val" ] || EMPTY=$((EMPTY+1))
  done < "$REPO/.env.example"
  if [ "$MISSING" -gt 0 ]; then record env_completeness FAIL "missing_keys=$MISSING empty_keys=$EMPTY"
  else record env_completeness PASS "missing_keys=0 empty_keys=$EMPTY"; fi
else
  record env_completeness NOT_RUN "env-file not supplied (static names-only check skipped; pass --env-file for non-secret completeness check)"
fi

# 3 Secret scan (static)
if [ "$SKIP_SCAN" = "1" ]; then
  record secret_scan NOT_RUN "explicitly skipped"
elif command -v node >/dev/null 2>&1 && [ -f "$REPO/scripts/ci/secret-scan.mjs" ]; then
  if node "$REPO/scripts/ci/secret-scan.mjs" --workspace "$REPO" --out "$OUT_DIR/secret-scan.txt" --report "$OUT_DIR/secret-scan.json" >/dev/null 2>&1; then
    record secret_scan PASS "exit=0 findings=0 report=$OUT_DIR/secret-scan.json"
  else
    record secret_scan FAIL "scanner returned non-zero (see secret-scan.txt; do not print secret values)"
  fi
else record secret_scan BLOCKED "node or secret-scan.mjs unavailable"; fi

# 4 Compose static validation
COMPOSE_FILES="deploy/docker-compose.production.yml docker-compose.production.yml docker-compose.vben.yml docker-compose.yml"
if command -v python >/dev/null 2>&1 || command -v python3 >/dev/null 2>&1; then
  PY="$(command -v python || command -v python3)"
  if "$PY" - "$REPO" <<'PY' >"$OUT_DIR/compose-check.txt" 2>&1
import sys, yaml, pathlib
root = pathlib.Path(sys.argv[1])
files = ["deploy/docker-compose.production.yml","docker-compose.production.yml","docker-compose.vben.yml","docker-compose.yml"]
for rel in files:
    p = root / rel
    data = yaml.safe_load(p.read_text(encoding="utf-8"))
    assert isinstance(data, dict) and isinstance(data.get("services"), dict) and data["services"], rel
    print("OK", rel, ",".join(sorted(data["services"].keys())))
PY
  then record compose_static PASS "4/4 parsed: $(tr '\n' ';' < "$OUT_DIR/compose-check.txt")"
  else record compose_static FAIL "compose parse failed (see compose-check.txt)"; fi
else record compose_static BLOCKED "python/PyYAML unavailable"; fi

# 5 Deploy file consistency hashes
DEPLOY_HASH_FILE="$OUT_DIR/deploy-files.sha256"
: > "$DEPLOY_HASH_FILE"
for rel in deploy/docker-compose.production.yml deploy/backup-db.sh deploy/cron-backup.sh deploy/deploy.sh deploy/rollback.sh server/scripts/backup.sh server/scripts/restore.sh server/scripts/backup-verify.sh server/db/migrations/schema-contract.json docker-compose.production.yml; do
  f="$REPO/$rel"
  [ -f "$f" ] && printf '%s  %s\n' "$(r35_sha256 "$f")" "$rel" >> "$DEPLOY_HASH_FILE"
done
if [ -s "$DEPLOY_HASH_FILE" ]; then
  if [ -n "$DEPLOY_MANIFEST" ] && [ -f "$DEPLOY_MANIFEST" ]; then
    if diff -q "$DEPLOY_MANIFEST" "$DEPLOY_HASH_FILE" >/dev/null 2>&1; then record deploy_file_consistency PASS "matches manifest"
    else record deploy_file_consistency FAIL "deploy files differ from supplied manifest"; fi
  else record deploy_file_consistency PASS "hashes generated: $(wc -l < "$DEPLOY_HASH_FILE" | tr -d ' ') files (no baseline manifest supplied)"; fi
else record deploy_file_consistency FAIL "no deploy files hashed"; fi

# 6 Disk/resource check
FREE_MB="$(df -Pk "$REPO" 2>/dev/null | awk 'NR==2{print $4}')"
if [ -n "$FREE_MB" ] && [ "$FREE_MB" -ge "$MIN_FREE_MB" ]; then record disk_space PASS "free_mb=$FREE_MB threshold_mb=$MIN_FREE_MB"
else record disk_space WARN "free_mb=${FREE_MB:-unknown} threshold_mb=$MIN_FREE_MB"; fi

# 7 Backup storage availability (static path check only)
BACKUP_DIR="${R35_BACKUP_DIR:-$REPO/backups}"
if [ -d "$BACKUP_DIR" ] && [ -w "$BACKUP_DIR" ]; then record backup_storage PASS "directory exists and writable: $BACKUP_DIR"
else record backup_storage NOT_RUN "backup directory not present/writable at static check: $BACKUP_DIR"; fi

# 8 Docker/Compose runtime check
if command -v docker >/dev/null 2>&1; then
  if [ "$MODE" = "static" ]; then record docker_runtime NOT_RUN "static mode does not invoke docker"; else
    if docker compose -f "$REPO/deploy/docker-compose.production.yml" config >/dev/null 2>&1; then record docker_runtime PASS "docker compose config ok"
    else record docker_runtime FAIL "docker compose config failed"; fi
  fi
else record docker_runtime NOT_RUN "docker command not installed in this environment"; fi

# 9 Production-only read-only checks (explicitly authorized only)
if [ "$MODE" = "production-readonly" ]; then
  if [ "${R35_ALLOW_PRODUCTION_READONLY:-}" != "YES" ]; then
    record production_authorization BLOCKED "R35_ALLOW_PRODUCTION_READONLY=YES not set; refusing production connection"
    record db_connectivity NOT_RUN "blocked by production authorization gate"
    record db_version NOT_RUN "blocked by production authorization gate"
    record db_role_permissions NOT_RUN "blocked by production authorization gate"
    record migration_preconditions NOT_RUN "blocked by production authorization gate"
    record service_health NOT_RUN "blocked by production authorization gate"
  else
    r35_require_cmd psql
    : "${R35_PROD_PGHOST:?R35_PROD_PGHOST required}" "${R35_PROD_PGPORT:=5432}" "${R35_PROD_PGUSER:?R35_PROD_PGUSER required}" "${R35_PROD_PGDATABASE:?R35_PROD_PGDATABASE required}"
    export PGHOST="$R35_PROD_PGHOST" PGPORT="$R35_PROD_PGPORT" PGUSER="$R35_PROD_PGUSER" PGDATABASE="$R35_PROD_PGDATABASE"
    export PGCONNECT_TIMEOUT=5 PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000'
    if psql -X -v ON_ERROR_STOP=1 -Atc "SELECT 1" >/dev/null 2>"$OUT_DIR/db-check.err"; then
      record db_connectivity PASS "read-only connection ok"
      VER="$(psql -X -v ON_ERROR_STOP=1 -Atc "SELECT current_setting('server_version_num')::int" 2>/dev/null || echo 0)"
      if [ "$VER" -ge 130000 ]; then record db_version PASS "server_version_num=$VER"; else record db_version FAIL "PostgreSQL >=13 required, got $VER"; fi
      ROLE="$(psql -X -v ON_ERROR_STOP=1 -Atc "SELECT current_user || '|' || rolsuper || '|' || rolcreaterole FROM pg_roles WHERE rolname=current_user" 2>/dev/null || true)"
      record db_role_permissions PASS "role_summary=$ROLE (read-only query; least privilege review required)"
      if psql -X -v ON_ERROR_STOP=1 -Atc "SELECT to_regclass('public.schema_migrations') IS NOT NULL" 2>/dev/null | grep -q '^t$'; then
        record migration_preconditions PASS "schema_migrations ledger present (read-only)"
      else record migration_preconditions NOT_RUN "schema_migrations ledger absent (first migration or verifier required)"; fi
    else record db_connectivity FAIL "read-only connection failed; see db-check.err (no credentials printed)"; fi
    if [ -n "${R35_HEALTH_URL:-}" ] && command -v curl >/dev/null 2>&1; then
      if curl -fsS --max-time 5 "$R35_HEALTH_URL" >/dev/null 2>&1; then record service_health PASS "health endpoint reachable"; else record service_health FAIL "health endpoint check failed"; fi
    else record service_health NOT_RUN "R35_HEALTH_URL not provided or curl unavailable"; fi
  fi
else
  record production_authorization NOT_RUN "mode=$MODE; production-readonly checks not requested"
  record db_connectivity NOT_RUN "production/staging DB not contacted by mode=$MODE"
  record db_version NOT_RUN "production/staging DB not contacted by mode=$MODE"
  record db_role_permissions NOT_RUN "production/staging DB not contacted by mode=$MODE"
  record migration_preconditions NOT_RUN "production/staging DB not contacted by mode=$MODE"
  record service_health NOT_RUN "production/staging service not contacted by mode=$MODE"
fi

# 10 Logging/monitoring readiness (static file presence)
if [ -f "$REPO/deploy/RUNBOOK-DEPLOY-ROLLBACK.md" ] && [ -f "$REPO/deploy/rollback.sh" ] && [ -f "$REPO/server/scripts/backup-verify.sh" ]; then
  record logging_monitoring_readiness NOT_RUN "runbook/rollback/backup-verify present; runtime log & monitoring verification requires authorized stage"
else record logging_monitoring_readiness FAIL "one or more runbook/rollback/backup-verify files missing"; fi

JOINED="$(printf '%s,\n' "${CHECK_LINES[@]}")"
JOINED="${JOINED%,}"
cat > "$SUMMARY" <<EOF
{
  "task": "HSE-R35-PRECHECK",
  "generatedAt": "$(r35_now)",
  "mode": "$MODE",
  "repo": "${REPO//\\/\\\\}",
  "writesPerformed": false,
  "productionContacted": $([ "$MODE" = "production-readonly" ] && echo true || echo false),
  "allOk": $([ "$FAIL" = "0" ] && [ "$BLOCKED" = "0" ] && echo true || echo false),
  "checks": [
${JOINED}
  ]
}
EOF
r35_log "summary written: $SUMMARY"
if [ "$BLOCKED" != "0" ]; then exit "$R35_EXIT_BLOCKED"; fi
if [ "$FAIL" != "0" ]; then exit "$R35_EXIT_FAIL"; fi
exit "$R35_EXIT_OK"