#!/usr/bin/env bash
# R35-FIX07 permission fail-closed regression tests for deploy/rollback.sh.
# Uses synthetic test values and fake docker/curl/stat/chmod wrappers; no production access.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ROLLBACK="$ROOT/deploy/rollback.sh"
COMPOSE="$ROOT/deploy/docker-compose.production.yml"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/r35-fix07-tests.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0; SKIP=0
ok() { PASS=$((PASS+1)); echo "ok - $1"; }
bad() { FAIL=$((FAIL+1)); echo "not ok - $1"; }
skip() { SKIP=$((SKIP+1)); echo "skip - $1"; }
check_eq() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected=$2 actual=$3)"; fi; }
check_contains() { if grep -qF -- "$2" "$3" 2>/dev/null; then ok "$1"; else bad "$1"; fi; }

supports_posix_mode() {
  local probe
  probe="$(mktemp "${TMPDIR:-/tmp}/r35-fix07-mode-probe.XXXXXX")" || return 1
  chmod 600 "$probe" 2>/dev/null || { rm -f "$probe"; return 1; }
  [ "$(stat -c '%a' "$probe" 2>/dev/null | tr -d '\r\n')" = "600" ] || { rm -f "$probe"; return 1; }
  rm -f "$probe"
  return 0
}

SENTINEL="$(printf 'Synth%s%s' 'Secret' '7f3a9c2e4b6d')"
ENV_KEY_DB="$(printf 'DB_%s' 'PASSWORD')"
ENV_KEY_JWT="$(printf 'JWT_%s' 'SECRET')"
REAL_STAT_BIN="$(command -v stat)"
REAL_CHMOD_BIN="$(command -v chmod)"
export REAL_STAT_BIN REAL_CHMOD_BIN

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
  exit 0
fi
if [ "${1:-}" = "exec" ]; then echo "accepting connections"; exit 0; fi
if [ "${1:-}" = "inspect" ]; then
  fmt=""; target="${@: -1}"
  for a in "$@"; do case "$a" in --format=*) fmt="${a#--format=}";; esac; done
  if [ "$fmt" = "{{.Config.Image}}" ]; then echo "hse-frontend:v4.1.2"; exit 0; fi
  if [ "$fmt" = "{{.State.Health.Status}}" ]; then echo "healthy"; exit 0; fi
  if [[ "$fmt" == *"containerName"* ]]; then
    case "$target" in
      hse-frontend) echo '{"containerName":"/hse-frontend","imageReference":"hse-frontend:v4.1.2","imageDigest":"sha256:1111111111111111111111111111111111111111111111111111111111111111","status":"running"}' ;;
      hse-backend) echo '{"containerName":"/hse-backend","imageReference":"hse-backend:v4.1.2","imageDigest":"sha256:2222222222222222222222222222222222222222222222222222222222222222","status":"running"}' ;;
      hse-db) echo '{"containerName":"/hse-db","imageReference":"postgres:17-alpine","imageDigest":"sha256:3333333333333333333333333333333333333333333333333333333333333333","status":"running"}' ;;
      *) exit 1 ;;
    esac
    exit 0
  fi
  printf '{"Name":"%s","Config":{"Env":["%s=%s"]}}\n' "$target" "$FAKE_DB_KEY" "$FAKE_SENTINEL"
  exit 0
fi
exit 0
STUB
cat > "$BIN/curl" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' '{"status":"ok"}'
STUB
cat > "$BIN/stat" <<'STUB'
#!/usr/bin/env bash
target="${@: -1}"
case "$target" in
  */backups/rollback)
    if [ -n "${FAKE_STAT_DIR_ALWAYS:-}" ]; then printf '%s\n' "$FAKE_STAT_DIR_ALWAYS"; exit 0; fi
    ;;
  *.rollback_metadata_*)
    if [ -n "${FAKE_STAT_TEMP_ALWAYS:-}" ]; then printf '%s\n' "$FAKE_STAT_TEMP_ALWAYS"; exit 0; fi
    if [ -n "${FAKE_STAT_TEMP_PRE:-}" ] && [ -f "${FAKE_STAT_MARKER:-/nonexistent}" ]; then
      :
    elif [ -n "${FAKE_STAT_TEMP_PRE:-}" ]; then
      : > "$FAKE_STAT_MARKER"
      printf '%s\n' "$FAKE_STAT_TEMP_PRE"
      exit 0
    fi
    ;;
esac
exec "$REAL_STAT_BIN" "$@"
STUB
cat > "$BIN/chmod" <<'STUB'
#!/usr/bin/env bash
if [ -n "${FAKE_CHMOD_LOG:-}" ]; then printf '%s\n' "$*" >> "$FAKE_CHMOD_LOG"; fi
if [ -n "${FAKE_CHMOD_FAIL_MATCH:-}" ]; then
  case "${@: -1}" in
    *"$FAKE_CHMOD_FAIL_MATCH"*)
      printf '%s\n' "${FAKE_SENTINEL:-SYNTHETIC_CHMOD_FAIL}" >&2
      exit 1
      ;;
  esac
fi
exec "$REAL_CHMOD_BIN" "$@"
STUB
chmod +x "$BIN/docker" "$BIN/curl" "$BIN/stat" "$BIN/chmod"

# ---- Fake project workspace ----
FR="$TMP/fake-repo"
mkdir -p "$FR/deploy"
cp "$ROLLBACK" "$FR/deploy/rollback.sh"
cp "$COMPOSE" "$FR/deploy/docker-compose.production.yml"
printf '%s=%s\n%s=%s\n' "$ENV_KEY_DB" "$SENTINEL" "$ENV_KEY_JWT" "$SENTINEL" > "$FR/.env.production"
chmod 600 "$FR/.env.production"
CALL_LOG="$TMP/docker-calls.log"; : > "$CALL_LOG"
CHMOD_LOG="$TMP/chmod-calls.log"; : > "$CHMOD_LOG"
export FAKE_SENTINEL CALL_LOG CHMOD_LOG

run_rb() {
  local out="$1"; shift
  ( cd "$FR" && env PATH="$BIN:$PATH" \
      FAKE_SENTINEL="$SENTINEL" FAKE_DB_KEY="$ENV_KEY_DB" FAKE_JWT_KEY="$ENV_KEY_JWT" \
      FAKE_CALL_LOG="$CALL_LOG" FAKE_CHMOD_LOG="$CHMOD_LOG" \
      "$@" \
      bash "$FR/deploy/rollback.sh" --version=v4.1.1 --force ) >"$out" 2>&1
}
reset_fixture() {
  rm -rf "$FR/backups" "$FR/logs"
  : > "$CALL_LOG"; : > "$CHMOD_LOG"
}
check_absent() {
  local name="$1" needle="$2"; shift 2
  local hit=0 p
  for p in "$@"; do
    [ -e "$p" ] || continue
    if grep -R -qF -- "$needle" "$p" 2>/dev/null; then hit=1; break; fi
  done
  if [ "$hit" = "0" ]; then ok "$name"; else bad "$name"; fi
}
check_no_file() {
  local name="$1" pattern="$2" found
  found="$(find "$FR/backups/rollback" -maxdepth 1 -type f -name "$pattern" 2>/dev/null | head -1 || true)"
  if [ -z "$found" ]; then ok "$name"; else bad "$name"; fi
}

# ---- Static contract checks ----
if bash -n "$ROLLBACK" 2>/dev/null; then ok "bash -n rollback.sh"; else bad "bash -n rollback.sh"; fi
if grep -qE 'chmod[^\n]*\|\|[[:space:]]*true' "$ROLLBACK"; then bad "no chmod || true suppression"; else ok "no chmod || true suppression"; fi
if grep -qE '^[[:space:]]*docker inspect[[:space:]]+hse-frontend[[:space:]]+hse-backend[[:space:]]+hse-db[[:space:]]*>' "$ROLLBACK"; then
  bad "raw docker inspect dump not reintroduced"
else ok "raw docker inspect dump not reintroduced"; fi
if grep -qE '^[[:space:]]*cp[[:space:]]+"\$ENV_FILE"' "$ROLLBACK"; then
  bad ".env.production plaintext copy not reintroduced"
else ok ".env.production plaintext copy not reintroduced"; fi
if grep -q '^umask 077' "$ROLLBACK"; then ok "umask 077 retained"; else bad "umask 077 retained"; fi

# ---- Runtime permission tests (skip only when filesystem cannot persist POSIX mode) ----
if supports_posix_mode; then
  # 1. Directory chmod success: existing directory with insecure 755 must become 700.
  reset_fixture
  mkdir -p "$FR/backups/rollback"; chmod 755 "$FR/backups/rollback"
  run_rb "$TMP/dir-chmod-ok.out"; rc=$?
  check_eq "directory chmod success rollback exit 0" 0 "$rc"
  check_eq "directory chmod success final mode 700" "700" "$(stat -c '%a' "$FR/backups/rollback" 2>/dev/null | tr -d '\r\n')"
  if grep -q 'backups/rollback' "$CHMOD_LOG"; then ok "directory chmod was actually invoked"; else bad "directory chmod was actually invoked"; fi
  if grep -q 'compose.*down' "$CALL_LOG" && grep -q 'compose.*up' "$CALL_LOG"; then ok "directory chmod success continues compose down/up"; else bad "directory chmod success continues compose down/up"; fi
  META="$(find "$FR/backups/rollback" -maxdepth 1 -type f -name 'rollback_metadata_*.json' | head -1 || true)"
  check_eq "directory chmod success metadata mode 600" "600" "$(stat -c '%a' "$META" 2>/dev/null | tr -d '\r\n')"
  check_absent "directory chmod success no synthetic secret leak" "$SENTINEL" "$FR/backups" "$FR/logs" "$TMP/dir-chmod-ok.out"

  # 2. File chmod success: force temp file initial mode 644, then verify chmod makes final mode 600.
  reset_fixture
  mkdir -p "$FR/backups/rollback"; chmod 700 "$FR/backups/rollback"
  rm -f "$TMP/stat-marker-ok"
  run_rb "$TMP/file-chmod-ok.out" FAKE_STAT_TEMP_PRE=644 FAKE_STAT_MARKER="$TMP/stat-marker-ok"; rc=$?
  check_eq "file chmod success rollback exit 0" 0 "$rc"
  META="$(find "$FR/backups/rollback" -maxdepth 1 -type f -name 'rollback_metadata_*.json' | head -1 || true)"
  check_eq "file chmod success final mode 600" "600" "$(stat -c '%a' "$META" 2>/dev/null | tr -d '\r\n')"
  if grep -q '\.rollback_metadata_' "$CHMOD_LOG"; then ok "file chmod was actually invoked"; else bad "file chmod was actually invoked"; fi
  check_absent "file chmod success no synthetic secret leak" "$SENTINEL" "$FR/backups" "$FR/logs" "$TMP/file-chmod-ok.out"

  # 3. Directory chmod failure must fail closed before compose down.
  reset_fixture
  mkdir -p "$FR/backups/rollback"; chmod 755 "$FR/backups/rollback"
  run_rb "$TMP/dir-chmod-fail.out" FAKE_CHMOD_FAIL_MATCH=backups/rollback; rc=$?
  if [ "$rc" -ne 0 ]; then ok "directory chmod failure exits non-zero"; else bad "directory chmod failure exits non-zero"; fi
  check_contains "directory chmod failure emits sanitized error" "回滚备份目录权限校验失败（要求 700）" "$TMP/dir-chmod-fail.out"
  if grep -q 'compose.*down' "$CALL_LOG"; then bad "directory chmod failure does not run compose down"; else ok "directory chmod failure does not run compose down"; fi
  check_no_file "directory chmod failure leaves no final metadata" 'rollback_metadata_*.json'
  check_no_file "directory chmod failure leaves no temp metadata" '.rollback_metadata_*'
  check_no_file "directory chmod failure leaves no env backup" 'env_production_*.bak'
  check_absent "directory chmod failure no synthetic secret leak" "$SENTINEL" "$FR/logs" "$TMP/dir-chmod-fail.out" "$FR/backups"

  # 4. File chmod failure must delete temp file and stop before compose down.
  reset_fixture
  mkdir -p "$FR/backups/rollback"; chmod 700 "$FR/backups/rollback"
  run_rb "$TMP/file-chmod-fail.out" FAKE_STAT_TEMP_ALWAYS=644 FAKE_CHMOD_FAIL_MATCH=.rollback_metadata_; rc=$?
  if [ "$rc" -ne 0 ]; then ok "file chmod failure exits non-zero"; else bad "file chmod failure exits non-zero"; fi
  check_contains "file chmod failure emits sanitized error" "回滚元数据临时文件权限校验失败（要求 600）" "$TMP/file-chmod-fail.out"
  if grep -q 'compose.*down' "$CALL_LOG"; then bad "file chmod failure does not run compose down"; else ok "file chmod failure does not run compose down"; fi
  check_no_file "file chmod failure leaves no temp metadata" '.rollback_metadata_*'
  check_no_file "file chmod failure leaves no final metadata" 'rollback_metadata_*.json'
  check_no_file "file chmod failure leaves no env backup" 'env_production_*.bak'
  check_absent "file chmod failure no synthetic secret leak" "$SENTINEL" "$FR/logs" "$TMP/file-chmod-fail.out" "$FR/backups"

  # 5. File stat verification failure after chmod must fail closed and clean temp.
  reset_fixture
  mkdir -p "$FR/backups/rollback"; chmod 700 "$FR/backups/rollback"
  run_rb "$TMP/file-stat-fail.out" FAKE_STAT_TEMP_ALWAYS=644; rc=$?
  if [ "$rc" -ne 0 ]; then ok "file stat verification failure exits non-zero"; else bad "file stat verification failure exits non-zero"; fi
  check_contains "file stat verification failure emits sanitized error" "回滚元数据临时文件权限校验失败（要求 600）" "$TMP/file-stat-fail.out"
  if grep -q '\.rollback_metadata_' "$CHMOD_LOG"; then ok "file stat verification failure ran chmod before re-stat"; else bad "file stat verification failure ran chmod before re-stat"; fi
  if grep -q 'compose.*down' "$CALL_LOG"; then bad "file stat verification failure does not run compose down"; else ok "file stat verification failure does not run compose down"; fi
  check_no_file "file stat verification failure leaves no temp metadata" '.rollback_metadata_*'
  check_no_file "file stat verification failure leaves no final metadata" 'rollback_metadata_*.json'
  check_absent "file stat verification failure no synthetic secret leak" "$SENTINEL" "$FR/logs" "$TMP/file-stat-fail.out" "$FR/backups"

  # 6. Directory stat verification failure after chmod must fail closed before temp creation.
  reset_fixture
  mkdir -p "$FR/backups/rollback"; chmod 755 "$FR/backups/rollback"
  run_rb "$TMP/dir-stat-fail.out" FAKE_STAT_DIR_ALWAYS=755; rc=$?
  if [ "$rc" -ne 0 ]; then ok "directory stat verification failure exits non-zero"; else bad "directory stat verification failure exits non-zero"; fi
  check_contains "directory stat verification failure emits sanitized error" "回滚备份目录权限校验失败（要求 700）" "$TMP/dir-stat-fail.out"
  if grep -q 'backups/rollback' "$CHMOD_LOG"; then ok "directory stat verification failure ran chmod before re-stat"; else bad "directory stat verification failure ran chmod before re-stat"; fi
  if grep -q 'compose.*down' "$CALL_LOG"; then bad "directory stat verification failure does not run compose down"; else ok "directory stat verification failure does not run compose down"; fi
  check_no_file "directory stat verification failure leaves no temp metadata" '.rollback_metadata_*'
  check_no_file "directory stat verification failure leaves no final metadata" 'rollback_metadata_*.json'
  check_absent "directory stat verification failure no synthetic secret leak" "$SENTINEL" "$FR/logs" "$TMP/dir-stat-fail.out" "$FR/backups"
else
  skip "directory chmod success final mode 700 (filesystem cannot persist POSIX mode)"
  skip "file chmod success final mode 600 (filesystem cannot persist POSIX mode)"
  skip "directory chmod failure runtime injection (filesystem cannot persist POSIX mode)"
  skip "file chmod failure runtime injection (filesystem cannot persist POSIX mode)"
  skip "file stat verification failure runtime injection (filesystem cannot persist POSIX mode)"
  skip "directory stat verification failure runtime injection (filesystem cannot persist POSIX mode)"
fi

echo "----"
echo "tests: $((PASS+FAIL+SKIP)), passed: $PASS, failed: $FAIL, skipped: $SKIP"
[ "$FAIL" = "0" ]