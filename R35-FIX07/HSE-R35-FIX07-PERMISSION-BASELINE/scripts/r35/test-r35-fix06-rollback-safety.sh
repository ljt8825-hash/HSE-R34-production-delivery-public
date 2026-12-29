#!/usr/bin/env bash
# R35-FIX06 rollback secret-safety regression tests.
# Uses only synthetic test values and fake docker/curl stubs; never touches production.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCAN="$ROOT/scripts/ci/secret-scan.mjs"
ROLLBACK="$ROOT/deploy/rollback.sh"
COMPOSE="$ROOT/deploy/docker-compose.production.yml"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-fix06-tests.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0; SKIP=0
ok() { PASS=$((PASS+1)); echo "ok - $1"; }
bad() { FAIL=$((FAIL+1)); echo "not ok - $1"; }
skip() { SKIP=$((SKIP+1)); echo "skip - $1"; }
supports_posix_mode() {
  local probe rc
  probe="$(mktemp "${TMPDIR:-/tmp}/r35-fix06-mode-probe.XXXXXX")" || return 1
  chmod 600 "$probe" 2>/dev/null || { rm -f "$probe"; return 1; }
  rc=0
  [ "$(stat -c '%a' "$probe" 2>/dev/null | tr -d '\r\n')" = "600" ] || rc=1
  rm -f "$probe"
  return "$rc"
}
check_eq() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected=$2 actual=$3)"; fi; }
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
check_contains() { if grep -qF -- "$2" "$3" 2>/dev/null; then ok "$1"; else bad "$1"; fi; }
check_not_file_pattern() {
  local name="$1" dir="$2" pat="$3" found
  found="$(find "$dir" -type f -name "$pat" 2>/dev/null | head -1 || true)"
  if [ -z "$found" ]; then ok "$name"; else bad "$name"; fi
}
check_absent_text() {
  local name="$1" needle="$2" dir="$3"
  if grep -R -qF -- "$needle" "$dir" 2>/dev/null; then bad "$name"; else ok "$name"; fi
}

# Synthetic values constructed dynamically so the test source has no credential literal.
SENTINEL="$(printf 'Synth%s%s' 'Secret' '7f3a9c2e4b6d')"
ENV_KEY_DB="$(printf 'DB_%s' 'PASSWORD')"
ENV_KEY_JWT="$(printf 'JWT_%s' 'SECRET')"

# ---- Stub tools ----
BIN="$TMP/bin"; mkdir -p "$BIN"
cat > "$BIN/docker" <<'STUB'
#!/usr/bin/env bash
set -uo pipefail
if [ -n "${FAKE_CALL_LOG:-}" ]; then printf '%s\n' "$*" >> "$FAKE_CALL_LOG"; fi
if [ "${1:-}" = "--version" ]; then echo "Docker version 27.0.0, build test"; exit 0; fi
if [ "${1:-}" = "info" ]; then exit 0; fi
if [ "${1:-}" = "compose" ] || [ "${1:-}" = "docker-compose" ]; then
  if [ "${2:-}" = "version" ]; then echo "2.27.0"; exit 0; fi
  exit 0
fi
if [ "${1:-}" = "ps" ]; then
  echo "hse-frontend   hse-frontend:v4.1.2   Up 1 minute   0.0.0.0:80->80/tcp"
  exit 0
fi
if [ "${1:-}" = "images" ]; then
  if [[ "$*" == *"{{.Repository}}:{{.Tag}}|{{.ID}}|{{.CreatedAt}}|{{.Size}}"* ]]; then
    printf '%s\n' \
      "hse-frontend:v4.1.2|111111111111|2026-12-29 08:00:00 +0800 CST|120MB" \
      "hse-backend:v4.1.2|222222222222|2026-12-29 08:00:00 +0800 CST|150MB" \
      "hse-frontend:v4.1.1|333333333333|2026-12-28 08:00:00 +0800 CST|119MB" \
      "hse-backend:v4.1.1|444444444444|2026-12-28 08:00:00 +0800 CST|149MB"
    exit 0
  fi
  if [[ "$*" == *"{{.Repository}}:{{.Tag}}"* ]]; then
    printf '%s\n' "hse-frontend:v4.1.2" "hse-backend:v4.1.2" "hse-frontend:v4.1.1" "hse-backend:v4.1.1"
    exit 0
  fi
  exit 0
fi
if [ "${1:-}" = "exec" ]; then echo "accepting connections"; exit 0; fi
if [ "${1:-}" = "inspect" ]; then
  fmt=""; target="${@: -1}"
  for a in "$@"; do case "$a" in --format=*) fmt="${a#--format=}";; esac; done
  if [ "$fmt" = "{{.Config.Image}}" ]; then echo "hse-frontend:v4.1.2"; exit 0; fi
  if [ "$fmt" = "{{.State.Health.Status}}" ]; then
    if [ "${FAKE_HEALTH:-healthy}" = "unhealthy" ]; then echo "unhealthy"; else echo "healthy"; fi
    exit 0
  fi
  if [[ "$fmt" == *"containerName"* ]]; then
    if [ -n "${FAKE_INSPECT_FAIL_CONTAINER:-}" ] && [ "$target" = "$FAKE_INSPECT_FAIL_CONTAINER" ]; then
      echo "RAW_INSPECT_SECRET_LEAK ${FAKE_SENTINEL:-}" >&2
      exit 1
    fi
    if [ -n "${FAKE_INSPECT_DELAY:-}" ] && [ "$target" = "${FAKE_INSPECT_DELAY_TARGET:-hse-backend}" ]; then
      sleep "$FAKE_INSPECT_DELAY"
    fi
    case "$target" in
      hse-frontend) echo '{"containerName":"/hse-frontend","imageReference":"hse-frontend:v4.1.2","imageDigest":"sha256:1111111111111111111111111111111111111111111111111111111111111111","status":"running"}' ;;
      hse-backend) echo '{"containerName":"/hse-backend","imageReference":"hse-backend:v4.1.2","imageDigest":"sha256:2222222222222222222222222222222222222222222222222222222222222222","status":"running"}' ;;
      hse-db) echo '{"containerName":"/hse-db","imageReference":"postgres:17-alpine","imageDigest":"sha256:3333333333333333333333333333333333333333333333333333333333333333","status":"running"}' ;;
      *) exit 1 ;;
    esac
    exit 0
  fi
  # Legacy/raw inspect path: includes synthetic secrets that must never be persisted.
  printf '{"Name":"%s","Config":{"Env":["%s=%s","%s=%s"]}}\n' "$target" "$FAKE_DB_KEY" "$FAKE_SENTINEL" "$FAKE_JWT_KEY" "$FAKE_SENTINEL"
  exit 0
fi
exit 0
STUB
cat > "$BIN/curl" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' '{"status":"ok"}'
STUB
chmod +x "$BIN/docker" "$BIN/curl"
export FAKE_DB_KEY="$ENV_KEY_DB" FAKE_JWT_KEY="$ENV_KEY_JWT"

# ---- Fake project workspace ----
FR="$TMP/fake-repo"
mkdir -p "$FR/deploy"
cp "$ROLLBACK" "$FR/deploy/rollback.sh"
cp "$COMPOSE" "$FR/deploy/docker-compose.production.yml"
printf '%s=%s\n%s=%s\n' "$ENV_KEY_DB" "$SENTINEL" "$ENV_KEY_JWT" "$SENTINEL" > "$FR/.env.production"
chmod 600 "$FR/.env.production"
CALL_LOG="$TMP/docker-calls.log"; : > "$CALL_LOG"
export FAKE_SENTINEL CALL_LOG

run_rb() {
  local out="$1"; shift
  ( cd "$FR" && exec env PATH="$BIN:$PATH" FAKE_SENTINEL="$SENTINEL" FAKE_DB_KEY="$ENV_KEY_DB" FAKE_JWT_KEY="$ENV_KEY_JWT" \
      FAKE_CALL_LOG="$CALL_LOG" \
      bash "$FR/deploy/rollback.sh" --version=v4.1.1 --force "$@" ) >"$out" 2>&1
}
reset_fixture() {
  rm -rf "$FR/backups" "$FR/logs"
  : > "$CALL_LOG"
}

# ---- Static guard checks ----
if bash -n "$ROLLBACK" 2>/dev/null; then ok "bash -n rollback.sh"; else bad "bash -n rollback.sh"; fi
if grep -qE 'docker compose[^\n]*(down[^\n]*-v|down[^\n]*--volumes)|docker-compose[^\n]*(down[^\n]*-v|down[^\n]*--volumes)' "$ROLLBACK"; then
  bad "no docker compose down -v/--volumes in rollback.sh"
else ok "no docker compose down -v/--volumes in rollback.sh"; fi
if grep -qE '^[[:space:]]*docker inspect[[:space:]]+hse-frontend[[:space:]]+hse-backend[[:space:]]+hse-db[[:space:]]*>' "$ROLLBACK"; then
  bad "raw docker inspect dump removed"
else ok "raw docker inspect dump removed"; fi
if grep -qE '^[[:space:]]*cp[[:space:]]+"\$ENV_FILE"' "$ROLLBACK"; then
  bad "direct .env.production copy removed"
else ok "direct .env.production copy removed"; fi
if grep -q '^umask 077' "$ROLLBACK"; then ok "umask 077 present for rollback files"; else bad "umask 077 present for rollback files"; fi
if grep -q 'enforce_private_mode "\$ROLLBACK_BACKUP_DIR" 700' "$ROLLBACK"; then ok "backup directory private-mode hardening present"; else bad "backup directory private-mode hardening present"; fi
if grep -q 'enforce_private_mode "\$ROLLBACK_METADATA_TMP" 600' "$ROLLBACK"; then ok "metadata file private-mode hardening present"; else bad "metadata file private-mode hardening present"; fi

# ---- Test 1: dry-run creates no metadata/env copies ----
reset_fixture
run_rb "$TMP/dry.out" --dry-run; rc=$?
check_eq "dry-run exit" 0 "$rc"
if [ ! -d "$FR/backups/rollback" ] || [ -z "$(find "$FR/backups/rollback" -type f 2>/dev/null | head -1)" ]; then ok "dry-run no backup files"; else bad "dry-run no backup files"; fi
if grep -qF "$SENTINEL" "$TMP/dry.out" "$FR/logs/rollback.log" 2>/dev/null; then bad "dry-run output/log no synthetic secret"; else ok "dry-run output/log no synthetic secret"; fi

# ---- Test 2: normal rollback saves only sanitized metadata, never env/raw inspect ----
reset_fixture
run_rb "$TMP/normal.out"; rc=$?
check_eq "normal rollback exit" 0 "$rc"
META="$(find "$FR/backups/rollback" -maxdepth 1 -type f -name 'rollback_metadata_*.json' 2>/dev/null | head -1 || true)"
if [ -n "$META" ]; then ok "sanitized metadata file created"; else bad "sanitized metadata file created"; fi
check_not_file_pattern "no env_production backup file" "$FR/backups/rollback" 'env_production_*.bak'
check_not_file_pattern "no raw pre_rollback inspect JSON" "$FR/backups/rollback" 'pre_rollback_*.json'
check_absent_text "synthetic secret absent from backups" "$SENTINEL" "$FR/backups"
check_absent_text "synthetic secret absent from logs" "$SENTINEL" "$FR/logs"
check_absent_text "synthetic secret absent from stdout/stderr" "$SENTINEL" "$TMP/normal.out"
if [ -n "$META" ] && python -c "import json,sys; d=json.load(open(sys.argv[1],encoding='utf-8')); assert d['schemaVersion']==1; assert d['sensitiveConfigBackup'] is False; assert d['capturedAt']; assert d['targetVersion']=='v4.1.1'; cs=d['containers']; assert len(cs)==3; assert {c['containerName'] for c in cs}=={'/hse-frontend','/hse-backend','/hse-db'}; assert all(c.get('imageReference') and c.get('imageDigest') and c.get('status') for c in cs); assert 'Env' not in d and 'Config' not in d" "$(winpath "$META")" 2>/dev/null; then ok "metadata schema/fields valid and sanitized"; else bad "metadata schema/fields valid and sanitized"; fi
if [ -n "$META" ]; then
  if supports_posix_mode; then
    MODE="$(stat -c '%a' "$META" 2>/dev/null | tr -d '\r\n' || echo unknown)"
    DIRMODE="$(stat -c '%a' "$FR/backups/rollback" 2>/dev/null | tr -d '\r\n' || echo unknown)"
    check_eq "metadata file mode 600" "600" "$MODE"
    check_eq "backup directory mode 700" "700" "$DIRMODE"
  else
    skip "metadata file mode 600 runtime check (filesystem does not persist POSIX mode; static hardening verified)"
    skip "backup directory mode 700 runtime check (filesystem does not persist POSIX mode; static hardening verified)"
  fi
fi
if grep -qE '(^|[[:space:]])(-v|--volumes)([[:space:]]|$)' "$CALL_LOG"; then bad "compose calls never use -v/--volumes"; else ok "compose calls never use -v/--volumes"; fi
if grep -q 'compose.*down' "$CALL_LOG" && grep -q 'compose.*up' "$CALL_LOG"; then ok "rollback compose down/up executed in stub"; else bad "rollback compose down/up executed in stub"; fi
if find "$FR/backups/rollback" -maxdepth 1 -type f -name '.rollback_metadata_*' 2>/dev/null | grep -q .; then bad "no temp metadata file remains after success"; else ok "no temp metadata file remains after success"; fi

# ---- Test 3: metadata collection failure stops rollback, cleans temp, sanitized error ----
reset_fixture
( cd "$FR" && exec env PATH="$BIN:$PATH" FAKE_SENTINEL="$SENTINEL" FAKE_DB_KEY="$ENV_KEY_DB" FAKE_JWT_KEY="$ENV_KEY_JWT" \
    FAKE_CALL_LOG="$CALL_LOG" FAKE_INSPECT_FAIL_CONTAINER=hse-backend \
    bash "$FR/deploy/rollback.sh" --version=v4.1.1 --force ) >"$TMP/fail.out" 2>&1; rc=$?
if [ "$rc" -ne 0 ]; then ok "metadata read failure exits non-zero"; else bad "metadata read failure exits non-zero"; fi
check_not_file_pattern "failure leaves no final metadata" "$FR/backups/rollback" 'rollback_metadata_*.json'
if find "$FR/backups/rollback" -maxdepth 1 -type f -name '.rollback_metadata_*' 2>/dev/null | grep -q .; then bad "failure cleans temp metadata file"; else ok "failure cleans temp metadata file"; fi
check_not_file_pattern "failure leaves no env backup" "$FR/backups/rollback" 'env_production_*.bak'
check_absent_text "failure output/log does not leak raw inspect secret" "$SENTINEL" "$FR/logs"
check_absent_text "failure stdout/stderr does not leak raw inspect secret" "$SENTINEL" "$TMP/fail.out"
check_contains "failure emits sanitized metadata error" "无法读取容器配置元数据（hse-backend）" "$TMP/fail.out"
if grep -q 'compose.*down' "$CALL_LOG"; then bad "metadata read failure stops before stopping services"; else ok "metadata read failure stops before stopping services"; fi

# ---- Test 4: interrupted metadata write cleans temp and does not continue ----
reset_fixture
( cd "$FR" && exec env PATH="$BIN:$PATH" FAKE_SENTINEL="$SENTINEL" FAKE_DB_KEY="$ENV_KEY_DB" FAKE_JWT_KEY="$ENV_KEY_JWT" \
    FAKE_CALL_LOG="$CALL_LOG" FAKE_INSPECT_DELAY=4 FAKE_INSPECT_DELAY_TARGET=hse-backend \
    bash "$FR/deploy/rollback.sh" --version=v4.1.1 --force ) >"$TMP/int.out" 2>&1 &
pid=$!
seen=0
for _ in $(seq 1 60); do
  if find "$FR/backups/rollback" -maxdepth 1 -type f -name '.rollback_metadata_*' 2>/dev/null | grep -q .; then seen=1; break; fi
  sleep 0.1
done
if [ "$seen" = "1" ]; then kill -TERM "$pid" 2>/dev/null || true; else kill -TERM "$pid" 2>/dev/null || true; fi
wait "$pid" 2>/dev/null; rc=$?
if [ "$seen" = "1" ]; then ok "interrupt test observed temp metadata before signal"; else bad "interrupt test observed temp metadata before signal"; fi
if [ "$rc" -ne 0 ]; then ok "interrupted rollback exits non-zero"; else bad "interrupted rollback exits non-zero"; fi
if find "$FR/backups/rollback" -maxdepth 1 -type f -name '.rollback_metadata_*' 2>/dev/null | grep -q .; then bad "interrupt cleans temp metadata file"; else ok "interrupt cleans temp metadata file"; fi
check_not_file_pattern "interrupt leaves no final metadata" "$FR/backups/rollback" 'rollback_metadata_*.json'
check_not_file_pattern "interrupt leaves no env backup" "$FR/backups/rollback" 'env_production_*.bak'
check_absent_text "interrupt output/log no synthetic secret" "$SENTINEL" "$FR/logs"
check_absent_text "interrupt stdout/stderr no synthetic secret" "$SENTINEL" "$TMP/int.out"

# ---- Test 5: health-check failure stops and auto-recovery stays sanitized/no volume deletion ----
reset_fixture
( cd "$FR" && exec env PATH="$BIN:$PATH" FAKE_SENTINEL="$SENTINEL" FAKE_DB_KEY="$ENV_KEY_DB" FAKE_JWT_KEY="$ENV_KEY_JWT" \
    FAKE_CALL_LOG="$CALL_LOG" FAKE_HEALTH=unhealthy \
    bash "$FR/deploy/rollback.sh" --version=v4.1.1 --force ) >"$TMP/health.out" 2>&1; rc=$?
if [ "$rc" -ne 0 ]; then ok "health failure rollback exits non-zero"; else bad "health failure rollback exits non-zero"; fi
check_absent_text "health failure stdout/stderr no synthetic secret" "$SENTINEL" "$TMP/health.out"
check_absent_text "health failure logs no synthetic secret" "$SENTINEL" "$FR/logs"
if grep -qE '(^|[[:space:]])(-v|--volumes)([[:space:]]|$)' "$CALL_LOG"; then bad "health recovery compose calls never use -v/--volumes"; else ok "health recovery compose calls never use -v/--volumes"; fi

# ---- Test 6: secret scanner still detects raw leak, and logs/backups scan clean ----
RAW="$TMP/raw-leak"; mkdir -p "$RAW"
printf '%s=%s\n' "$ENV_KEY_DB" "$SENTINEL" > "$RAW/leak.env"
node "$SCAN" --workspace "$RAW" --out "$TMP/raw-scan.txt" --report "$TMP/raw-scan.json" >/dev/null 2>&1
check_eq "scanner positive control detects raw synthetic credential" 1 "$?"
rm -f "$FR/.env.production"
node "$SCAN" --workspace "$FR" --out "$TMP/after-scan.txt" --report "$TMP/after-scan.json" >/dev/null 2>&1
check_eq "scanner clean on logs/backups and sanitized rollback files" 0 "$?"
if grep -q 'No findings' "$TMP/after-scan.txt"; then ok "scanner clean output"; else bad "scanner clean output"; fi

echo "----"
echo "tests: $((PASS+FAIL+SKIP)), passed: $PASS, failed: $FAIL, skipped: $SKIP"
[ "$FAIL" = "0" ]