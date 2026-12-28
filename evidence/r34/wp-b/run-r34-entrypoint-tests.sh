#!/usr/bin/env bash
# HSE-R34 WP-B: isolated behavioral tests for root docker-entrypoint.sh.
# No real PostgreSQL connection is attempted: pg_isready/psql/node/python3 are PATH stubs.
# The test password is generated at runtime and is never printed or written to evidence.
set -uo pipefail

ROOT="${1:?repo root required}"
OUT_JSON="${2:?output json required}"
ENTRY="$ROOT/docker-entrypoint.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"

cat > "$TMP/bin/pg_isready" <<'STUB'
#!/usr/bin/env bash
printf 'pg_isready %s\n' "$*" >> "$R34_STUB_LOG"
exit 0
STUB
cat > "$TMP/bin/psql" <<'STUB'
#!/usr/bin/env bash
printf 'psql %s\n' "$*" >> "$R34_STUB_LOG"
exit 0
STUB
cat > "$TMP/bin/node" <<'STUB'
#!/usr/bin/env bash
echo "v20.0.0-r34-stub"
exit 0
STUB
cat > "$TMP/bin/python3" <<'STUB'
#!/usr/bin/env bash
if [ "${1:-}" = "--version" ]; then echo "Python 3.11.0-r34-stub"; else echo "r34-stub"; fi
exit 0
STUB
chmod +x "$TMP/bin"/*

run_case() {
  local name="$1"; shift
  local stub="$TMP/${name}.stub"; : > "$stub"
  local out="$TMP/${name}.out"
  /usr/bin/env R34_STUB_LOG="$stub" PATH="$TMP/bin:$PATH" "$@" /usr/bin/bash "$ENTRY" /usr/bin/echo "R34_STARTUP_REACHED_${name}" > "$out" 2>&1
  local rc=$?
  echo "CASE=${name} EXIT=${rc}"
  cat "$out"
  echo "STUB_${name}_CALLS=$(wc -l < "$stub")"
  return "$rc"
}

# Scenario A: no DB_PASSWORD -> must fail closed before any DB tool or exec.
run_case A /usr/bin/env -u DB_PASSWORD
rc_a=$?
out_a="$TMP/A.out"; stub_a="$TMP/A.stub"
reject_a=0; grep -q '拒绝使用默认口令' "$out_a" && reject_a=1
exec_a=0; grep -q 'R34_STARTUP_REACHED_A' "$out_a" && exec_a=1
db_a=$(wc -l < "$stub_a")
pass_a=0; [ "$rc_a" -ne 0 ] && [ "$reject_a" -eq 1 ] && [ "$exec_a" -eq 0 ] && [ "$db_a" -eq 0 ] && pass_a=1
echo "ASSERT_A exit_nonzero=$([ "$rc_a" -ne 0 ] && echo true || echo false) rejected_default=$([ "$reject_a" -eq 1 ] && echo true || echo false) executed=$([ "$exec_a" -eq 1 ] && echo true || echo false) db_tool_calls=$db_a pass=$([ "$pass_a" -eq 1 ] && echo true || echo false)"

# Scenario C: no DB_PASSWORD but production DB name supplied -> fail closed before any DB access.
run_case C /usr/bin/env -u DB_PASSWORD DB_NAME=safety_dashboard
rc_c=$?
out_c="$TMP/C.out"; stub_c="$TMP/C.stub"
reject_c=0; grep -q '拒绝使用默认口令' "$out_c" && reject_c=1
exec_c=0; grep -q 'R34_STARTUP_REACHED_C' "$out_c" && exec_c=1
db_c=$(wc -l < "$stub_c")
pass_c=0; [ "$rc_c" -ne 0 ] && [ "$reject_c" -eq 1 ] && [ "$exec_c" -eq 0 ] && [ "$db_c" -eq 0 ] && pass_c=1
echo "ASSERT_C exit_nonzero=$([ "$rc_c" -ne 0 ] && echo true || echo false) rejected_default=$([ "$reject_c" -eq 1 ] && echo true || echo false) executed=$([ "$exec_c" -eq 1 ] && echo true || echo false) db_tool_calls=$db_c pass=$([ "$pass_c" -eq 1 ] && echo true || echo false)"

# Scenario B: inject an isolated test-only password and test database name; stubs keep execution fully local.
test_pw="R34_TEST_ONLY_$(head -c 36 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 28)"
run_case B /usr/bin/env DB_PASSWORD="$test_pw" DB_NAME=hse_r34_isolated_test DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=hse_r34_test
rc_b=$?
out_b="$TMP/B.out"; stub_b="$TMP/B.stub"
entered_b=0; grep -q '\[1/4\]' "$out_b" && grep -q '\[4/4\]' "$out_b" && entered_b=1
exec_b=0; grep -q 'R34_STARTUP_REACHED_B' "$out_b" && exec_b=1
pg_b=0; grep -q '^pg_isready ' "$stub_b" && pg_b=1
leak_b=0; if grep -qF "$test_pw" "$out_b" "$stub_b"; then leak_b=1; fi
pass_b=0; [ "$rc_b" -eq 0 ] && [ "$entered_b" -eq 1 ] && [ "$exec_b" -eq 1 ] && [ "$pg_b" -eq 1 ] && [ "$leak_b" -eq 0 ] && pass_b=1
echo "ASSERT_B exit_zero=$([ "$rc_b" -eq 0 ] && echo true || echo false) entered_startup=$([ "$entered_b" -eq 1 ] && echo true || echo false) executed=$([ "$exec_b" -eq 1 ] && echo true || echo false) pg_isready_stub_called=$([ "$pg_b" -eq 1 ] && echo true || echo false) test_password_leaked=$([ "$leak_b" -eq 1 ] && echo true || echo false) pass=$([ "$pass_b" -eq 1 ] && echo true || echo false)"

cat > "$OUT_JSON" <<EOF
{
  "generatedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "entrypoint": "$ENTRY",
  "isolation": "PATH stubs for pg_isready/psql/node/python3; no real PostgreSQL socket or production database access; runtime-generated test-only password not recorded",
  "scenarioA": {
    "description": "DB_PASSWORD unset; invoke entrypoint with exec marker",
    "exitCode": $rc_a,
    "nonzeroExit": $([ "$rc_a" -ne 0 ] && echo true || echo false),
    "rejectedDefaultPassword": $([ "$reject_a" -eq 1 ] && echo true || echo false),
    "execReached": $([ "$exec_a" -eq 1 ] && echo true || echo false),
    "dbToolCalls": $db_a,
    "pass": $([ "$pass_a" -eq 1 ] && echo true || echo false)
  },
  "scenarioB": {
    "description": "DB_PASSWORD injected at runtime; DB_NAME=hse_r34_isolated_test; PATH stubs only",
    "exitCode": $rc_b,
    "enteredStartupFlow": $([ "$entered_b" -eq 1 ] && echo true || echo false),
    "execReached": $([ "$exec_b" -eq 1 ] && echo true || echo false),
    "pgIsReadyStubCalled": $([ "$pg_b" -eq 1 ] && echo true || echo false),
    "testPasswordLeaked": $([ "$leak_b" -eq 1 ] && echo true || echo false),
    "pass": $([ "$pass_b" -eq 1 ] && echo true || echo false)
  },
  "scenarioC": {
    "description": "DB_PASSWORD unset with DB_NAME=safety_dashboard; fail closed before any DB action",
    "exitCode": $rc_c,
    "nonzeroExit": $([ "$rc_c" -ne 0 ] && echo true || echo false),
    "rejectedDefaultPassword": $([ "$reject_c" -eq 1 ] && echo true || echo false),
    "execReached": $([ "$exec_c" -eq 1 ] && echo true || echo false),
    "dbToolCalls": $db_c,
    "pass": $([ "$pass_c" -eq 1 ] && echo true || echo false)
  },
  "overallPass": $([ "$pass_a" -eq 1 ] && [ "$pass_b" -eq 1 ] && [ "$pass_c" -eq 1 ] && echo true || echo false)
}
EOF

[ "$pass_a" -eq 1 ] && [ "$pass_b" -eq 1 ] && [ "$pass_c" -eq 1 ]
