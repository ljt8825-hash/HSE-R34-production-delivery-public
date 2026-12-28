#!/usr/bin/env bash
# R35 deployment preflight: static gate evaluator only. It never deploys or restarts services.
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

REPO="$(cd "$SCRIPT_DIR/../.." && pwd)"
APPROVED_COMMIT=""
ARTIFACT=""
AUTH_FILE=""
BACKUP_REPORT=""
MIGRATION_REPORT=""
OUT=""
for arg in "$@"; do
  case "$arg" in
    --repo=*) REPO="${arg#--repo=}" ;;
    --approved-commit=*) APPROVED_COMMIT="${arg#--approved-commit=}" ;;
    --artifact=*) ARTIFACT="${arg#--artifact=}" ;;
    --authorization-file=*) AUTH_FILE="${arg#--authorization-file=}" ;;
    --backup-report=*) BACKUP_REPORT="${arg#--backup-report=}" ;;
    --migration-report=*) MIGRATION_REPORT="${arg#--migration-report=}" ;;
    --output=*) OUT="${arg#--output=}" ;;
    --help|-h) sed -n '2,3p' "$0"; exit 0 ;;
    *) r35_die "$R35_EXIT_USAGE" "unknown argument: $arg" ;;
  esac
done
[ -n "$OUT" ] || OUT="${TMPDIR:-/tmp}/r35-deploy-preflight-$$.json"
FAIL=0; BLOCKED=0; declare -a ROWS=()
row() { ROWS+=("{\"check\":\"$1\",\"status\":\"$2\",\"detail\":\"${3//\"/\\\"}\"}"); printf '[R35-PREFLIGHT] %-24s %-8s %s\n' "$1" "$2" "$3"; [ "$2" != "FAIL" ] || FAIL=1; [ "$2" != "BLOCKED" ] || BLOCKED=1; }

if command -v git >/dev/null 2>&1 && [ -n "$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)" ]; then
  HEAD="$(git -C "$REPO" rev-parse HEAD)"
  if [ -n "$APPROVED_COMMIT" ] && [ "$HEAD" = "$APPROVED_COMMIT" ]; then row approved_version PASS "HEAD matches approved commit $HEAD"
  elif [ -n "$APPROVED_COMMIT" ]; then row approved_version FAIL "HEAD $HEAD != approved $APPROVED_COMMIT"
  else row approved_version BLOCKED "no --approved-commit supplied"; fi
  DIRTY="$(git -C "$REPO" status --porcelain | wc -l | tr -d ' ')"
  if [ "$DIRTY" = "0" ]; then row clean_worktree PASS "clean"; else row clean_worktree FAIL "dirty files=$DIRTY"; fi
else row approved_version BLOCKED "git/repo unavailable"; fi

if [ -n "$ARTIFACT" ] && [ -f "$ARTIFACT" ] && [ -f "$ARTIFACT.sha256" ]; then
  want="$(awk '{print $1}' "$ARTIFACT.sha256" | head -1)"; got="$(r35_sha256 "$ARTIFACT")"
  if [ "$want" = "$got" ]; then row artifact_integrity PASS "sha256=$got"; else row artifact_integrity FAIL "artifact sha256 mismatch"; fi
else row artifact_integrity BLOCKED "verified artifact + .sha256 sidecar required"; fi

if [ -n "$AUTH_FILE" ] && [ -f "$AUTH_FILE" ] && grep -qE '^production_deploy_authorized=YES$' "$AUTH_FILE"; then
  row production_authorization PASS "explicit authorization marker present (human approval still required)"
else row production_authorization BLOCKED "production authorization file absent or not YES"; fi

if [ -n "$BACKUP_REPORT" ] && [ -f "$BACKUP_REPORT" ] && grep -qE '"status"[[:space:]]*:[[:space:]]*"PASS"' "$BACKUP_REPORT"; then
  row backup_verified PASS "backup/restore evidence PASS"
else row backup_verified BLOCKED "verified backup/restore report required"; fi

if [ -n "$MIGRATION_REPORT" ] && [ -f "$MIGRATION_REPORT" ] && grep -qE '"status"[[:space:]]*:[[:space:]]*"PASS"' "$MIGRATION_REPORT"; then
  row migration_gate PASS "migration pre/post/consistency evidence PASS"
else row migration_gate BLOCKED "migration gate report required (or explicit no-migration approval)"; fi

if command -v bash >/dev/null 2>&1 && bash -n "$REPO/deploy/deploy.sh" 2>/dev/null && bash -n "$REPO/deploy/rollback.sh" 2>/dev/null; then
  row deploy_scripts_syntax PASS "deploy.sh/rollback.sh bash -n ok"
else row deploy_scripts_syntax FAIL "deploy/rollback script syntax check failed"; fi

JOINED="$(printf '    %s,\n' "${ROWS[@]}")"; JOINED="${JOINED%,}"
cat > "$OUT" <<EOF
{"task":"HSE-R35-DEPLOY-PREFLIGHT","generatedAt":"$(r35_now)","deployed":false,"allOk":$([ "$FAIL" = "0" ] && [ "$BLOCKED" = "0" ] && echo true || echo false),"checks":[
${JOINED}
]}
EOF
r35_log "preflight report=$OUT"
[ "$BLOCKED" != "0" ] && exit "$R35_EXIT_BLOCKED"
[ "$FAIL" != "0" ] && exit "$R35_EXIT_FAIL"
exit "$R35_EXIT_OK"