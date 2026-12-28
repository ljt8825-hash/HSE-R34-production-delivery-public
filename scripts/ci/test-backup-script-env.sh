#!/bin/bash
# HSE-R34-FIX01 WP-C: isolated behavior tests for backup/restore scripts.
# Uses PATH stubs for pg_dump/pg_restore/psql/docker; never connects to any real database.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0
check() {
  local name="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    echo "ok - $name (value=$actual)"
    PASS=$((PASS + 1))
  else
    echo "not ok - $name (expected=$expected actual=$actual)"
    FAIL=$((FAIL + 1))
  fi
}

STUBS="$TMP/stubs"
mkdir -p "$STUBS"

cat > "$STUBS/pg_dump" <<'STUB'
#!/bin/bash
tool="$(basename "$0")"
echo "$tool" >> "$CALL_LOG"
if [ -n "${EXPECT_PW:-}" ] && [ "${PGPASSWORD:-}" = "$EXPECT_PW" ]; then
  echo "$tool PASSWORD_MATCH" >> "$CALL_LOG"
else
  echo "$tool PASSWORD_MISMATCH" >> "$CALL_LOG"
fi
out=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-f" ]; then out="$a"; fi
  prev="$a"
done
if [ -n "$out" ]; then
  printf '%s\n' '-- stub pg_dump output' 'SELECT 1;' > "$out"
else
  printf '%s\n' '-- stub pg_dump output' 'SELECT 1;'
fi
exit 0
STUB

cat > "$STUBS/pg_restore" <<'STUB'
#!/bin/bash
tool="$(basename "$0")"
echo "$tool" >> "$CALL_LOG"
if [ -n "${EXPECT_PW:-}" ] && [ "${PGPASSWORD:-}" = "$EXPECT_PW" ]; then
  echo "$tool PASSWORD_MATCH" >> "$CALL_LOG"
else
  echo "$tool PASSWORD_MISMATCH" >> "$CALL_LOG"
fi
exit 0
STUB

cat > "$STUBS/psql" <<'STUB'
#!/bin/bash
tool="$(basename "$0")"
echo "$tool" >> "$CALL_LOG"
if [ -n "${EXPECT_PW:-}" ] && [ "${PGPASSWORD:-}" = "$EXPECT_PW" ]; then
  echo "$tool PASSWORD_MATCH" >> "$CALL_LOG"
else
  echo "$tool PASSWORD_MISMATCH" >> "$CALL_LOG"
fi
args="$*"
case "$args" in
  *pg_database*) echo "1" ;;
  *information_schema*) echo "1" ;;
  *table_name*) echo "stub_table" ;;
  *) echo "1" ;;
esac
exit 0
STUB

cat > "$STUBS/docker" <<'STUB'
#!/bin/bash
echo "docker" >> "$CALL_LOG"
args="$*"
case "$args" in
  *inspect*)
    echo "running"
    exit 0
    ;;
  *"compose version"*)
    echo "Docker Compose version v2-stub"
    exit 0
    ;;
  *exec*)
    match=0
    for a in "$@"; do
      if [ -n "${EXPECT_PW:-}" ] && [ "$a" = "PGPASSWORD=$EXPECT_PW" ]; then match=1; fi
    done
    if [ "$match" = "1" ]; then
      echo "docker PASSWORD_MATCH" >> "$CALL_LOG"
    else
      echo "docker PASSWORD_MISMATCH" >> "$CALL_LOG"
    fi
    printf '%s\n' '-- stub docker exec output' 'SELECT 1;'
    exit 0
    ;;
esac
exit 0
STUB

chmod +x "$STUBS"/*

# Disallow accidental real tools; only stubs plus system utilities are on PATH.
BASE_PATH="$PATH"
PW_RUNTIME="Fix01RuntimePass!Aa9"
PW_ENV="Fix01EnvPass!Bb8"
LEAK_ACCUM=0

prepare_project() {
  local script_rel="$1" proj="$2"
  mkdir -p "$proj/$(dirname "$script_rel")"
  cp "$ROOT/$script_rel" "$proj/$script_rel"
}

run_one() {
  local script_rel="$1" scenario="$2"
  local proj="$TMP/run_${script_rel//\//_}_${scenario}"
  rm -rf "$proj"
  prepare_project "$script_rel" "$proj"
  local env_rel="server/.env"
  case "$script_rel" in
    deploy/backup-db.sh|deploy/cron-backup.sh) env_rel=".env.production" ;;
  esac
  local runtime_pw="" env_pw=""
  local write_env_file="no" env_has_password="no" env_empty="no"
  case "$scenario" in
    A) runtime_pw="$PW_RUNTIME"; write_env_file="no" ;;
    B) runtime_pw="$PW_RUNTIME"; write_env_file="yes"; env_has_password="no" ;;
    C) env_pw="$PW_ENV"; write_env_file="yes"; env_has_password="yes" ;;
    D) write_env_file="yes"; env_has_password="no" ;;
    E) runtime_pw="$PW_RUNTIME"; write_env_file="yes"; env_empty="yes" ;;
  esac
  if [ "$write_env_file" = "yes" ]; then
    {
      echo "DB_HOST=127.0.0.1"
      echo "DB_PORT=5432"
      echo "DB_USER=hse_app"
      echo "DB_NAME=safety_dashboard"
      if [ "$env_has_password" = "yes" ]; then printf 'DB_PASSWORD=%s\n' "$env_pw"; fi
      if [ "$env_empty" = "yes" ]; then echo "DB_PASSWORD="; fi
    } > "$proj/$env_rel"
  fi
  local call_log="$proj/stub-calls.log"
  local out_log="$proj/script-output.log"
  : > "$call_log"
  local args=()
  case "$script_rel" in
    server/scripts/backup.sh)
      args=(--quiet "--output-dir=$proj/backups")
      ;;
    server/scripts/restore.sh)
      printf 'SELECT 1;\n' | gzip > "$proj/restore-input.sql.gz"
      args=("--file=$proj/restore-input.sql.gz" --target-db=test_restore --no-pre-backup)
      ;;
    deploy/backup-db.sh)
      args=()
      ;;
    deploy/cron-backup.sh)
      args=(exec)
      ;;
  esac
  local expected_pw="$runtime_pw"
  if [ -z "$expected_pw" ]; then expected_pw="$env_pw"; fi
  local rc=0
  if [ "$script_rel" = "server/scripts/restore.sh" ]; then
    printf 'YES\n' | /usr/bin/env -u DB_PASSWORD -u PGPASSWORD PATH="$STUBS:$BASE_PATH" EXPECT_PW="$expected_pw" CALL_LOG="$call_log" DB_PASSWORD="$runtime_pw" bash "$proj/$script_rel" "${args[@]}" > "$out_log" 2>&1
    rc=$?
  else
    /usr/bin/env -u DB_PASSWORD -u PGPASSWORD PATH="$STUBS:$BASE_PATH" EXPECT_PW="$expected_pw" CALL_LOG="$call_log" DB_PASSWORD="$runtime_pw" bash "$proj/$script_rel" "${args[@]}" </dev/null > "$out_log" 2>&1
    rc=$?
  fi
  local calls
  calls=$(grep -cE '^(pg_dump|pg_restore|psql|docker)( |$)' "$call_log" || true)
  local mismatches
  mismatches=$(grep -c 'PASSWORD_MISMATCH' "$call_log" || true)
  local matches
  matches=$(grep -c 'PASSWORD_MATCH' "$call_log" || true)
  local leaked=0
  if grep -qF "$PW_RUNTIME" "$out_log" "$call_log" 2>/dev/null || grep -qF "$PW_ENV" "$out_log" "$call_log" 2>/dev/null; then leaked=1; fi
  echo "RESULT script=$script_rel scenario=$scenario rc=$rc calls=$calls matches=$matches mismatches=$mismatches leaked=$leaked"
  LAST_RC=$rc
  LAST_CALLS=$calls
  LAST_MATCHES=$matches
  LAST_MISMATCHES=$mismatches
  if [ "$leaked" = "1" ]; then LEAK_ACCUM=1; fi
  LAST_LEAKED=$leaked
  LAST_OUT="$out_log"
  LAST_CALL_LOG="$call_log"
}

for script_rel in server/scripts/backup.sh server/scripts/restore.sh deploy/backup-db.sh deploy/cron-backup.sh; do
  name="${script_rel//\//_}"

  run_one "$script_rel" A
  check "$name A runtime-only password: exit 0" 0 "$LAST_RC"
  check "$name A runtime-only password: DB tool called" 1 "$([ "$LAST_CALLS" -gt 0 ] && echo 1 || echo 0)"
  check "$name A runtime-only password: password delivered" 1 "$([ "$LAST_MATCHES" -gt 0 ] && [ "$LAST_MISMATCHES" -eq 0 ] && echo 1 || echo 0)"

  run_one "$script_rel" B
  check "$name B runtime wins with env file without password: exit 0" 0 "$LAST_RC"
  check "$name B runtime wins with env file without password: password delivered" 1 "$([ "$LAST_MATCHES" -gt 0 ] && [ "$LAST_MISMATCHES" -eq 0 ] && echo 1 || echo 0)"

  run_one "$script_rel" C
  check "$name C env-file password fallback: exit 0" 0 "$LAST_RC"
  check "$name C env-file password fallback: password delivered" 1 "$([ "$LAST_MATCHES" -gt 0 ] && [ "$LAST_MISMATCHES" -eq 0 ] && echo 1 || echo 0)"

  run_one "$script_rel" D
  check "$name D no password fail-closed: exit 1" 1 "$LAST_RC"
  check "$name D no password: DB tool calls = 0" 0 "$LAST_CALLS"

  run_one "$script_rel" E
  check "$name E empty env-file password + runtime password: exit 0" 0 "$LAST_RC"
  check "$name E runtime password used over empty env value" 1 "$([ "$LAST_MATCHES" -gt 0 ] && [ "$LAST_MISMATCHES" -eq 0 ] && echo 1 || echo 0)"

  run_one "$script_rel" F
  check "$name F missing credentials: DB tool calls = 0" 0 "$LAST_CALLS"
  check "$name F missing credentials: fail-closed exit 1" 1 "$LAST_RC"

  check "$name G no password plaintext in output/log" 0 "$LEAK_ACCUM"
done

echo "----"
echo "tests: $((PASS + FAIL)), passed: $PASS, failed: $FAIL"
[ "$FAIL" -eq 0 ]
