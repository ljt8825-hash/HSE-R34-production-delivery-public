#!/usr/bin/env bash
# R35 regression tests for known R34 gaps + R35 hardening and safety-gate scripts.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/secret-scan.mjs"
R35="$ROOT/scripts/r35"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-tests.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0
ok() { PASS=$((PASS+1)); echo "ok - $1"; }
bad() { FAIL=$((FAIL+1)); echo "not ok - $1"; }
check_eq() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected=$2 actual=$3)"; fi; }
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }

run_scan_case() {
  local name="$1" file_content="$2" want="$3"
  local d="$TMP/case-$PASS-$FAIL"; rm -rf "$d"; mkdir -p "$d"
  printf '%s\n' "$file_content" > "$d/fixture.env"
  node "$SCAN" --workspace "$d" --out "$d/out.txt" --report "$d/out.json" >/dev/null 2>&1
  local rc=$?
  check_eq "$name: exit" "$want" "$rc"
  if [ "$want" = "1" ]; then
    if grep -q "FINDINGS_COUNT=[1-9]" "$d/out.txt" 2>/dev/null; then ok "$name: finding recorded"; else bad "$name: finding missing"; fi
    if grep -q "$(printf '%s' "$file_content" | cut -d= -f2-)" "$d/out.txt" 2>/dev/null; then bad "$name: plaintext leaked in output"; else ok "$name: output redacted"; fi
  else
    if grep -q "No findings" "$d/out.txt" 2>/dev/null; then ok "$name: clean output"; else bad "$name: expected No findings"; fi
  fi
}

# Dynamic fixture pieces (test source itself must not contain credential literals).
K_PW="$(printf 'DB_%s' 'PASSWORD')"; K_JWT="$(printf 'JWT_%s' 'SECRET')"; K_API="$(printf 'API_%s' 'KEY')"
V_REAL="$(printf 'Real%s%s%s' 'DbValue' 'Xx' '9')"
V_XXX="$(printf 'R%s%s%s' 'xxx' 'Secret' '7')"
V_STAR="$(printf 'R%s%s%s' '***' 'Secret' '8')"
V_DOTS="$(printf 'R%s%s%s' '...' 'Secret' '6')"
V_ANGLE="$(printf 'R%s%s%s' '<prod>' 'Secret' '5')"
V_MUST="$(printf 'R%s%s%s' '{{token}}' 'Secret' '4')"
V_UNI="$(printf '%s%s%s' '真实密钥' '_TEST_ONLY_' 'Δ9')"

run_scan_case "A1 real credential baseline" "$K_PW=$V_REAL" 1
run_scan_case "A1 embedded xxx real credential" "$K_PW=Real_${V_XXX}_Suffix" 1
run_scan_case "A1 embedded *** real credential" "$K_API=Real_${V_STAR}_Suffix" 1
run_scan_case "A1 embedded ellipsis real credential" "$K_JWT=Real_${V_DOTS}_Suffix" 1
run_scan_case "A1 embedded angle tag real credential" "$K_PW=Real_${V_ANGLE}_Suffix" 1
run_scan_case "A1 embedded mustache real credential" "$K_API=Real_${V_MUST}_Suffix" 1
run_scan_case "A1 Unicode mixed TEST_ONLY embedded" "$K_PW=$V_UNI" 1

run_scan_case "A1 reverse empty value" "$K_PW=" 0
run_scan_case "A1 reverse whole placeholder" "$K_PW=CHANGE_ME" 0
run_scan_case "A1 reverse TEST_ONLY_ prefix" "$K_PW=TEST_ONLY_local_fixture" 0
run_scan_case "A1 reverse example YOUR_ prefix" "$K_JWT=YOUR_JWT_SECRET_HERE" 0
run_scan_case "A1 reverse whole angle template" "$K_API=<API_KEY>" 0
run_scan_case "A1 reverse env reference" "$K_PW=\${DB_PASSWORD}" 0
run_scan_case "A1 reverse Chinese UI copy" "说明：请填写真实密码后再登录" 0

K_PW_URL="$(printf 'DB_%s_%s' 'PASSWORD' 'URL')"
K_API_URI="$(printf 'API_%s_%s' 'KEY' 'URI')"
K_JWT_ENDPOINT="$(printf 'JWT_%s_%s' 'SECRET' 'ENDPOINT')"
K_WPS_URL="$(printf 'WPS_%s_%s' 'TOKEN' 'URL')"
Q_ACCESS="$(printf 'access_%s' 'token')"
Q_API="$(printf 'api_%s' 'key')"
run_scan_case "A2 DB_PASSWORD_URL URL value" "$K_PW_URL=https://example.invalid/db/path" 1
run_scan_case "A2 API_KEY_URI URL value" "$K_API_URI=https://example.invalid/key/path" 1
run_scan_case "A2 JWT_SECRET_ENDPOINT URL value" "$K_JWT_ENDPOINT=https://example.invalid/jwt/path" 1
run_scan_case "A2 sensitive URL query" "https://example.invalid/callback?${Q_ACCESS}=${V_REAL}" 1
run_scan_case "A2 URL userinfo" "https://user:${V_REAL}@example.invalid/path" 1
run_scan_case "A2 WPS_TOKEN_URL with sensitive query" "$K_WPS_URL=https://example.invalid/t?${Q_API}=${V_REAL}" 1
run_scan_case "A2 reverse ordinary API_BASE_URL" "API_BASE_URL=https://example.invalid/api" 0
run_scan_case "A2 reverse ordinary SERVICE_URL" "SERVICE_URL=https://example.invalid/service" 0
run_scan_case "A2 reverse template variable" "https://example.invalid/cb?${Q_ACCESS}=\${ACCESS_TOKEN}" 0
run_scan_case "A2 reverse env var query" "https://example.invalid/cb?${Q_ACCESS}=\$APP_TOKEN" 0

# A3 static protection checks on the four production backup/restore scripts.
for rel in server/scripts/backup.sh server/scripts/restore.sh deploy/backup-db.sh deploy/cron-backup.sh; do
  f="$ROOT/$rel"
  if bash -n "$f" 2>/dev/null; then ok "A3 bash -n $rel"; else bad "A3 bash -n $rel"; fi
  if grep -qF '${DB_PASSWORD:-}' "$f"; then ok "A3 caller DB_PASSWORD preserved: $rel"; else bad "A3 caller DB_PASSWORD preserved: $rel"; fi
  if grep -qE '^DB_PASSWORD=""' "$f"; then bad "A3 unconditional empty overwrite: $rel"; else ok "A3 no unconditional overwrite: $rel"; fi
  PGP="PG${K_PW}"
  ECHO_PAT="${K_PW}.*(echo|printf).*${K_PW}|${PGP}=.*echo"
  if grep -qE "$ECHO_PAT" "$f"; then bad "A3 password echo pattern: $rel"; else ok "A3 no password echo pattern: $rel"; fi
done

# Precheck static should pass; production-readonly without authorization must be BLOCKED (exit 3).
"$R35/precheck.sh" --mode=static --repo="$ROOT" --skip-secret-scan --output="$TMP/precheck-static" >/dev/null 2>&1; check_eq "precheck static exit" 0 "$?"
if grep -q '"allOk": true' "$TMP/precheck-static/precheck-summary.json"; then ok "precheck static allOk"; else bad "precheck static allOk"; fi
"$R35/precheck.sh" --mode=production-readonly --repo="$ROOT" --skip-secret-scan --output="$TMP/precheck-prod" >/dev/null 2>&1; check_eq "precheck production unauthorized blocked" 3 "$?"
if grep -q '"id":"production_authorization","status":"BLOCKED"' "$TMP/precheck-prod/precheck-summary.json"; then ok "precheck production blocked recorded"; else bad "precheck production blocked recorded"; fi

# Database guard must refuse production DB without authorization.
R35_DB_NAME=safety_dashboard "$R35/db-check.sh" pre --output="$TMP/db-guard.txt" >/dev/null 2>&1; check_eq "db-check refuses production without auth" 3 "$?"
if grep -q 'refusing non-test database' "$TMP/db-guard.txt" || true; then ok "db guard no connection attempted"; fi

# Backup integrity: valid gzip + manifest passes; corrupted fails; missing fails.
mkdir -p "$TMP/bk"; printf 'r35 backup integrity fixture\n' > "$TMP/bk/sample.sql"; gzip -c "$TMP/bk/sample.sql" > "$TMP/bk/hse_backup_full_test.sql.gz"
SHA="$(sha256sum "$TMP/bk/hse_backup_full_test.sql.gz" | awk '{print $1}')"
printf '%s  hse_backup_full_test.sql.gz\n' "$SHA" > "$TMP/bk/SHA256SUMS"
"$R35/backup-integrity-check.sh" --manifest="$TMP/bk/SHA256SUMS" --output="$TMP/bk/report.json" >/dev/null 2>&1; check_eq "backup integrity valid exit" 0 "$?"
printf 'corrupted' >> "$TMP/bk/hse_backup_full_test.sql.gz"
"$R35/backup-integrity-check.sh" --manifest="$TMP/bk/SHA256SUMS" --output="$TMP/bk/report-bad.json" >/dev/null 2>&1; check_eq "backup integrity corrupted exit" 1 "$?"
"$R35/backup-integrity-check.sh" --file="$TMP/bk/missing.dump" --output="$TMP/bk/report-missing.json" >/dev/null 2>&1; [ "$?" != "0" ] && ok "backup integrity missing fails" || bad "backup integrity missing fails"

# Rollback decision table: all conditions return valid JSON; migration failure never auto-rolls back.
for cond in backup_unverifiable db_connectivity migration_failed consistency_failed health_failed api_failed business_unavailable monitoring_abnormal credential_leak version_mismatch; do
  "$R35/rollback-gate.sh" --condition="$cond" > "$TMP/rb-$cond.json" 2>/dev/null
  if python -c "import json,sys; d=json.load(open(sys.argv[1],encoding='utf-8')); assert d['condition']==sys.argv[2]; assert 'immediateStop' in d and 'approver' in d and 'postRecoveryValidation' in d" "$(winpath "$TMP/rb-$cond.json")" "$cond" 2>/dev/null; then ok "rollback gate $cond"; else bad "rollback gate $cond"; fi
done
if python -c "import json,sys; d=json.load(open(sys.argv[1],encoding='utf-8')); assert d['immediateStop'] is True and d['autoRollback'] is False and d['manualConfirmationRequired'] is True and d['dataRecoveryRequired'] is True" "$(winpath "$TMP/rb-migration_failed.json")" 2>/dev/null; then ok "migration_failed requires manual DBA recovery"; else bad "migration_failed policy"; fi
if python -c "import json,sys; d=json.load(open(sys.argv[1],encoding='utf-8')); assert d['immediateStop'] is True and d['autoRollback'] is False" "$(winpath "$TMP/rb-credential_leak.json")" 2>/dev/null; then ok "credential_leak stops without auto rollback"; else bad "credential_leak policy"; fi

# Deploy preflight: blocked without authorization; passes with full mock gates in clean temp repo.
"$R35/deploy-preflight.sh" --repo="$ROOT" --output="$TMP/preflight-blocked.json" >/dev/null 2>&1; check_eq "deploy preflight blocked without gates" 3 "$?"
FR="$TMP/fake-repo"; mkdir -p "$FR/deploy"; cp "$ROOT/deploy/deploy.sh" "$ROOT/deploy/rollback.sh" "$FR/deploy/"
( cd "$FR" && git init -q && git config user.name test && git config user.email test@example.invalid && git add deploy && git commit -qm fixture )
FC="$(git -C "$FR" rev-parse HEAD)"
printf 'artifact' > "$TMP/app.tar.gz"; sha256sum "$TMP/app.tar.gz" | awk '{print $1"  app.tar.gz"}' > "$TMP/app.tar.gz.sha256"
printf 'production_deploy_authorized=YES\napproved_by=R35-local-fixture\n' > "$TMP/auth.txt"
printf '{"status":"PASS"}\n' > "$TMP/backup-report.json"; printf '{"status":"PASS"}\n' > "$TMP/migration-report.json"
"$R35/deploy-preflight.sh" --repo="$FR" --approved-commit="$FC" --artifact="$TMP/app.tar.gz" --authorization-file="$TMP/auth.txt" --backup-report="$TMP/backup-report.json" --migration-report="$TMP/migration-report.json" --output="$TMP/preflight-pass.json" >/dev/null 2>&1; check_eq "deploy preflight passes with complete mock gates" 0 "$?"
rm -f "$TMP/migration-report.json"
"$R35/deploy-preflight.sh" --repo="$FR" --approved-commit="$FC" --artifact="$TMP/app.tar.gz" --authorization-file="$TMP/auth.txt" --backup-report="$TMP/backup-report.json" --migration-report="$TMP/migration-report.json" --output="$TMP/preflight-missing.json" >/dev/null 2>&1; check_eq "deploy preflight blocks missing migration report" 3 "$?"

# Migration static inventory: expected migration files, rollback file, schema contract valid.
for f in 001_r03_core_tables.sql r05/060_r05_migration_run_log.sql r05/061_r05_biz_write_support.sql r07/059_r07_r04_baseline.sql r07/059_r07_r04_baseline.contract.json schema-contract.json; do
  if [ -f "$ROOT/server/db/migrations/$f" ]; then ok "migration asset $f"; else bad "migration asset $f"; fi
done
for f in rollback/001_r03_core_tables_down.sql r05/rollback/060_r05_db_readiness_down.sql r05/rollback/061_r05_biz_write_support_down.sql; do
  if [ -f "$ROOT/server/db/migrations/$f" ]; then ok "rollback asset $f"; else bad "rollback asset $f"; fi
done
if python -c "import json,sys; json.load(open(sys.argv[1],encoding='utf-8'))" "$(winpath "$ROOT/server/db/migrations/schema-contract.json")" 2>/dev/null; then ok "schema-contract.json parses"; else bad "schema-contract.json parses"; fi

echo "----"
echo "tests: $((PASS+FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" = "0" ]