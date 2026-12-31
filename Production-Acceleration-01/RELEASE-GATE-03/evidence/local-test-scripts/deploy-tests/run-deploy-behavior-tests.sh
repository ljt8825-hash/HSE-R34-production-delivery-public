#!/usr/bin/env bash
# HSE-RELEASE-GATE-03：deploy-release.sh / rollback-release.sh 行为测试（Windows Git Bash + NTFS junction 适配）
# 说明：本机无 systemd/真实符号链接权限，使用 PATH 前置的 ln/mv shim 把 switch_link 映射为 NTFS junction，
# 用 stub node/systemctl 驱动 deploy/rollback 脚本实际逻辑；只验证脚本控制流/回退/门禁，不代表 Ubuntu systemd 运行态。
set -uo pipefail

TEST_ROOT="/f/hse-local-test/tmp/release-gate-03/deploy-tests"
CAND="/f/hse-production-acceleration-01/worktrees/candidate"
DEPLOY="$CAND/deploy/native/scripts/deploy-release.sh"
ROLLBACK="$CAND/deploy/native/scripts/rollback-release.sh"
OUT_JSON="/f/hse-local-test/logs/release-gate-03/deploy-script-behavior-tests.json"
RESULT_TSV="$TEST_ROOT/results.tsv"
rm -rf "$TEST_ROOT"
mkdir -p "$TEST_ROOT/bin" "$TEST_ROOT/state" "$TEST_ROOT/out"
: > "$RESULT_TSV"
ORIG_PATH="$PATH"
# 本机无 Developer Mode，Git Bash 原生 ln -s 会复制目录；测试脚本内 setup 以及被测脚本均使用 PATH 前置的 junction shim。
export PATH="$TEST_ROOT/bin:$ORIG_PATH"

cat > "$TEST_ROOT/bin/ln" <<'EOS'
#!/bin/bash
set -euo pipefail
args=("$@")
src="${args[${#args[@]}-2]}"
dst="${args[${#args[@]}-1]}"
srcw="$(cygpath -w "$src")"
dstw="$(cygpath -w "$dst")"
if [ -e "$dst" ] || [ -L "$dst" ]; then cmd.exe //c rmdir "$dstw" >/dev/null 2>&1 || rm -f "$dst"; fi
cmd.exe //c mklink //J "$dstw" "$srcw" >/dev/null
EOS

cat > "$TEST_ROOT/bin/mv" <<'EOS'
#!/bin/bash
set -euo pipefail
args=("$@")
src="${args[${#args[@]}-2]}"
dst="${args[${#args[@]}-1]}"
srcw="$(cygpath -w "$src")"
dstw="$(cygpath -w "$dst")"
if [ -e "$dst" ] || [ -L "$dst" ]; then cmd.exe //c rmdir "$dstw" >/dev/null 2>&1 || rm -f "$dst"; fi
cmd.exe //c move //Y "$srcw" "$dstw" >/dev/null
EOS

cat > "$TEST_ROOT/bin/node" <<'EOS'
#!/bin/bash
set -u
if [ "${1:-}" = "-v" ]; then echo "${STUB_NODE_VERSION:-v22.23.2}"; exit 0; fi
if [ -n "${STUB_NODE_LOG:-}" ]; then echo "$*" >> "$STUB_NODE_LOG"; fi
for a in "$@"; do
  if [ "$a" = "--help" ]; then exit 0; fi
done
case "$*" in
  *api-readiness-probe.cjs*)
    [ "${STUB_FAIL_READINESS:-0}" = "1" ] && exit 1
    exit 0 ;;
  *outbox-worker-healthcheck.cjs*)
    [ "${STUB_FAIL_WORKER_HEALTH:-0}" = "1" ] && exit 1
    exit 0 ;;
esac
exit 0
EOS

cat > "$TEST_ROOT/bin/systemctl" <<'EOS'
#!/bin/bash
set -u
cmd="${1:-}"; shift || true
unit=""
for a in "$@"; do case "$a" in -*) ;; *) unit="$a"; break ;; esac; done
log="${STUB_SYSTEMCTL_LOG:-/dev/null}"
echo "$cmd $unit" >> "$log"
state="${STUB_STATE_DIR:-}"
case "$cmd" in
  is-active)
    if [ -n "$state" ] && [ -f "$state/${unit}.active" ]; then exit 0; else exit 3; fi ;;
  restart)
    if [ "${STUB_FAIL_API_RESTART:-0}" = "1" ] && [ "$unit" = "hse-api" ]; then exit 1; fi
    if [ "${STUB_FAIL_WORKER_RESTART:-0}" = "1" ] && [ "$unit" = "hse-outbox-worker" ]; then exit 1; fi
    [ -n "$state" ] && mkdir -p "$state" && echo 1 > "$state/${unit}.active"
    exit 0 ;;
  stop)
    [ -n "$state" ] && rm -f "$state/${unit}.active"
    exit 0 ;;
  *) exit 0 ;;
esac
EOS
chmod +x "$TEST_ROOT/bin/"*

# Python not guaranteed; use node for assertions JSON? Use bash pass/fail counters and append TSV; Node later converts to JSON.
PASS=0; FAIL=0
record() {
  local name="$1" ok="$2" detail="${3:-}"
  if [ "$ok" = "1" ]; then PASS=$((PASS+1)); echo "PASS $name"; else FAIL=$((FAIL+1)); echo "FAIL $name :: $detail"; fi
  printf '%s\t%s\t%s\n' "$name" "$ok" "$detail" >> "$RESULT_TSV"
}
assert_file() { [ -f "$1" ]; }
assert_link_to() { [ -L "$1" ] && [ "$(readlink -f "$1")" = "$(readlink -f "$2")" ]; }
assert_no_link() { [ ! -L "$1" ] && [ ! -e "$1" ]; }

write_api_env() {
  cat > "$1" <<'EOF'
NODE_ENV=production
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=55437
DB_NAME=test_rg3_deploy
DB_USER=postgres
DB_PASSWORD=synthetic-not-real-password
JWT_SECRET=synthetic-jwt-secret
JWT_REFRESH_SECRET=synthetic-refresh-secret
OUTBOX_IN_PROCESS_WORKER_ENABLED=false
FEISHU_SYNC_ENABLED=false
EOF
}
write_worker_env() {
  local mode="${2:-true}"
  cat > "$1" <<EOF
NODE_ENV=production
DB_HOST=127.0.0.1
DB_PORT=55437
DB_NAME=test_rg3_deploy
DB_USER=postgres
DB_PASSWORD=synthetic-not-real-password
JWT_SECRET=synthetic-jwt-secret
JWT_REFRESH_SECRET=synthetic-refresh-secret
FEISHU_SYNC_ENABLED=${mode}
FEISHU_CLIENT_MODULE=/opt/hse/current/server/services/feishu-client.cjs
FEISHU_SYNC_ALLOWED_TARGETS=appTokenSynthetic01:tableIdSynthetic02
FEISHU_OUTBOX_TARGET_MAP={"hazards":{"appToken":"appTokenSynthetic01","tableId":"tableIdSynthetic02"}}
OUTBOX_SINGLE_INSTANCE_LOCK_FILE=/run/hse/outbox-worker.lock
OUTBOX_HEARTBEAT_FILE=/run/hse/outbox-heartbeat.json
OUTBOX_FIELD_RESOLVER_MODULE=/opt/hse/current/server/outbox/field-resolver.cjs
EOF
}

setup_case() {
  local work="$1"
  rm -rf "$work"; mkdir -p "$work/root/releases/v1/server/scripts" "$work/root/releases/v2/server/scripts" "$work/state" "$work/bin"
  cp "$TEST_ROOT/bin/node" "$work/bin/node"; cp "$TEST_ROOT/bin/systemctl" "$work/bin/systemctl"; chmod +x "$work/bin/"*
  for v in v1 v2; do
    echo "console.log('$v');" > "$work/root/releases/$v/server/app.js"
    echo '{"name":"hse-test-release"}' > "$work/root/releases/$v/server/package.json"
    echo '// stub' > "$work/root/releases/$v/server/scripts/run-outbox-worker.cjs"
    echo '// stub' > "$work/root/releases/$v/server/scripts/api-readiness-probe.cjs"
    echo '// stub' > "$work/root/releases/$v/server/scripts/outbox-worker-healthcheck.cjs"
  done
  write_api_env "$work/api.env"
}
run_deploy() {
  local work="$1"; shift
  env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$work/bin/node" HSE_API_ENV_FILE="$work/api.env" HSE_WORKER_ENV_FILE="$work/worker.env" \
    HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$work/systemctl.log" STUB_STATE_DIR="$work/state" \
    STUB_NODE_LOG="$work/node.log" "$@" \
    bash "$DEPLOY" --root "$work/root" "$@" > "$work/out.txt" 2>&1
}
run_deploy_env() {
  local work="$1"; shift
  local envs=()
  while [ $# -gt 0 ]; do envs+=("$1"); shift; done
  env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$work/bin/node" HSE_API_ENV_FILE="$work/api.env" HSE_WORKER_ENV_FILE="$work/worker.env" \
    HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$work/systemctl.log" STUB_STATE_DIR="$work/state" \
    STUB_NODE_LOG="$work/node.log" "${envs[@]}" > "$work/out.txt" 2>&1
}
run_rollback_env() {
  local work="$1"; shift
  local envs=()
  while [ $# -gt 0 ]; do envs+=("$1"); shift; done
  env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$work/bin/node" HSE_API_ENV_FILE="$work/api.env" HSE_WORKER_ENV_FILE="$work/worker.env" \
    HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$work/systemctl.log" STUB_STATE_DIR="$work/state" \
    STUB_NODE_LOG="$work/node.log" "${envs[@]}" > "$work/out.txt" 2>&1
}

# 1 首次部署失败（readiness）-> current 不保留，API/Worker stop，退出1，不涉及数据库
w="$TEST_ROOT/c01-first-deploy-fail"; setup_case "$w"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" STUB_FAIL_READINESS=1 \
  bash "$DEPLOY" --root "$w/root" --release v1 > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "1" ] && assert_no_link "$w/root/current" && [ ! -f "$w/state/hse-api.active" ] && grep -q '首次部署失败' "$w/out.txt"; then ok=1; fi
record "deploy:first-deploy-readiness-failure-removes-new-current" "$ok" "rc=$rc current=$(ls -ld "$w/root/current" 2>/dev/null || echo none) out=$(tail -c 400 "$w/out.txt" | tr '\n' ' ')"

# 2 升级部署失败 -> 恢复 current 原版本，previous 保持不存在，API 恢复到活跃状态，退出1
w="$TEST_ROOT/c02-upgrade-fail"; setup_case "$w"
ln -sfn "$w/root/releases/v1" "$w/root/current"
echo 1 > "$w/state/hse-api.active"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" STUB_FAIL_READINESS=1 \
  bash "$DEPLOY" --root "$w/root" --release v2 > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "1" ] && assert_link_to "$w/root/current" "$w/root/releases/v1" && assert_no_link "$w/root/previous" && [ -f "$w/state/hse-api.active" ] && grep -q '已恢复 current' "$w/out.txt"; then ok=1; fi
record "deploy:upgrade-deploy-readiness-failure-restores-current-and-api-state" "$ok" "rc=$rc current=$(readlink -f "$w/root/current" 2>/dev/null || echo none) out=$(tail -c 500 "$w/out.txt" | tr '\n' ' ')"

# 3 首次部署成功（Worker 未配置）-> current=v1，API restart，Worker stop，输出未配置未批准语义
w="$TEST_ROOT/c03-first-deploy-ok-worker-unconfigured"; setup_case "$w"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" STUB_NODE_LOG="$w/node.log" \
  bash "$DEPLOY" --root "$w/root" --release v1 > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "0" ] && assert_link_to "$w/root/current" "$w/root/releases/v1" && grep -q '^restart hse-api$' "$w/systemctl.log" && grep -q '^stop hse-outbox-worker$' "$w/systemctl.log" && ! grep -q '^restart hse-outbox-worker$' "$w/systemctl.log" && grep -q '未配置、未获批准启用' "$w/out.txt" && ! grep -q 'outbox-worker-healthcheck.cjs' "$w/node.log"; then ok=1; fi
record "deploy:worker-unconfigured-not-treated-as-approved-and-not-started" "$ok" "rc=$rc syslog=$(tr '\n' ';' < "$w/systemctl.log") out=$(tail -c 400 "$w/out.txt" | tr '\n' ' ')"

# 4 升级部署成功 -> current=v2，previous=v1
w="$TEST_ROOT/c04-upgrade-ok"; setup_case "$w"
ln -sfn "$w/root/releases/v1" "$w/root/current"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" \
  bash "$DEPLOY" --root "$w/root" --release v2 > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "0" ] && assert_link_to "$w/root/current" "$w/root/releases/v2" && assert_link_to "$w/root/previous" "$w/root/releases/v1"; then ok=1; fi
record "deploy:upgrade-success-switches-current-and-previous" "$ok" "rc=$rc current=$(readlink -f "$w/root/current" 2>/dev/null) previous=$(readlink -f "$w/root/previous" 2>/dev/null)"

# 5 rollback 成功 -> current=v1 previous=v2，API restart，Worker stop
w="$TEST_ROOT/c05-rollback-ok"; setup_case "$w"
ln -sfn "$w/root/releases/v2" "$w/root/current"
ln -sfn "$w/root/releases/v1" "$w/root/previous"
echo 1 > "$w/state/hse-api.active"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" \
  bash "$ROLLBACK" --root "$w/root" --to previous > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "0" ] && assert_link_to "$w/root/current" "$w/root/releases/v1" && assert_link_to "$w/root/previous" "$w/root/releases/v2" && grep -q '^restart hse-api$' "$w/systemctl.log" && grep -q '未执行数据库 down migration' "$w/out.txt"; then ok=1; fi
record "rollback:success-switches-back-without-db-down-migration" "$ok" "rc=$rc current=$(readlink -f "$w/root/current" 2>/dev/null) previous=$(readlink -f "$w/root/previous" 2>/dev/null) out=$(tail -c 300 "$w/out.txt" | tr '\n' ' ')"

# 6 rollback readiness 失败 -> 退出1，current 保持目标版本，并清晰提示人工介入/不执行 down migration
w="$TEST_ROOT/c06-rollback-readiness-fail"; setup_case "$w"
ln -sfn "$w/root/releases/v2" "$w/root/current"
ln -sfn "$w/root/releases/v1" "$w/root/previous"
echo 1 > "$w/state/hse-api.active"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" STUB_FAIL_READINESS=1 \
  bash "$ROLLBACK" --root "$w/root" --to previous > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "1" ] && assert_link_to "$w/root/current" "$w/root/releases/v1" && grep -q '回滚后 API readiness 仍失败' "$w/out.txt" && grep -q '未执行数据库 down migration' "$w/out.txt"; then ok=1; fi
record "rollback:readiness-failure-exits-nonzero-and-reports-manual-intervention" "$ok" "rc=$rc current=$(readlink -f "$w/root/current" 2>/dev/null) out=$(tail -c 400 "$w/out.txt" | tr '\n' ' ')"

# 7 Worker 请求启用但缺独立 env -> 前置拒绝 exit2
w="$TEST_ROOT/c07-worker-enabled-missing-env"; setup_case "$w"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" \
  bash "$DEPLOY" --root "$w/root" --release v1 --worker-enabled > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "2" ] && assert_no_link "$w/root/current" && grep -q 'Worker 已请求启用但独立环境变量文件不存在' "$w/out.txt"; then ok=1; fi
record "deploy:worker-enabled-without-env-rejected-before-switch" "$ok" "rc=$rc out=$(tail -c 300 "$w/out.txt" | tr '\n' ' ')"

# 8 Worker env FEISHU_SYNC_ENABLED=false -> 不启用 Worker，不 healthcheck，stop Worker
w="$TEST_ROOT/c08-worker-env-false"; setup_case "$w"
write_worker_env "$w/worker.env" false
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" STUB_NODE_LOG="$w/node.log" \
  bash "$DEPLOY" --root "$w/root" --release v1 > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "0" ] && grep -q 'Worker 未启用' "$w/out.txt" && ! grep -q '^restart hse-outbox-worker$' "$w/systemctl.log" && grep -q '^stop hse-outbox-worker$' "$w/systemctl.log" && ! grep -q 'outbox-worker-healthcheck.cjs' "$w/node.log"; then ok=1; fi
record "deploy:worker-env-sync-false-keeps-worker-stopped-no-healthcheck" "$ok" "rc=$rc syslog=$(tr '\n' ';' < "$w/systemctl.log") out=$(tail -c 300 "$w/out.txt" | tr '\n' ' ')"

# 9 Worker 显式 --worker-enabled + 完整 env -> restart Worker + 独立 env-file healthcheck
w="$TEST_ROOT/c09-worker-enabled-ok"; setup_case "$w"
write_worker_env "$w/worker.env" true
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" STUB_NODE_LOG="$w/node.log" \
  bash "$DEPLOY" --root "$w/root" --release v1 --worker-enabled > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "0" ] && grep -q '^restart hse-outbox-worker$' "$w/systemctl.log" && grep -q -- "--env-file=.*worker.env.*outbox-worker-healthcheck.cjs" "$w/node.log" && grep -q 'Worker 已显式启用并校验通过' "$w/out.txt"; then ok=1; fi
record "deploy:worker-enabled-requires-complete-env-and-runs-healthcheck-with-env-file" "$ok" "rc=$rc nodelog=$(tr '\n' ';' < "$w/node.log") out=$(tail -c 300 "$w/out.txt" | tr '\n' ' ')"

# 10 占位值 API env -> 拒绝
w="$TEST_ROOT/c10-api-placeholder"; setup_case "$w"
echo 'JWT_SECRET=REPLACE_WITH_REAL_VALUE' >> "$w/api.env"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" \
  bash "$DEPLOY" --root "$w/root" --release v1 > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "2" ] && assert_no_link "$w/root/current" && grep -q '仍含占位值' "$w/out.txt"; then ok=1; fi
record "deploy:api-env-placeholder-rejected" "$ok" "rc=$rc out=$(tail -c 250 "$w/out.txt" | tr '\n' ' ')"

# 11 Node 版本过低 -> 拒绝
w="$TEST_ROOT/c11-node-low"; setup_case "$w"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  STUB_NODE_VERSION=v20.11.0 HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" \
  bash "$DEPLOY" --root "$w/root" --release v1 > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "2" ] && assert_no_link "$w/root/current" && grep -q 'Node 主版本过低' "$w/out.txt"; then ok=1; fi
record "deploy:node-version-below-target-rejected" "$ok" "rc=$rc out=$(tail -c 250 "$w/out.txt" | tr '\n' ' ')"

# 12 release 路径越出 releases 根目录 -> 拒绝
w="$TEST_ROOT/c12-release-outside"; setup_case "$w"
mkdir -p "$w/outside/server/scripts"; echo x > "$w/outside/server/app.js"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" \
  bash "$DEPLOY" --root "$w/root" --release "$w/outside" > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "2" ] && assert_no_link "$w/root/current" && grep -q '必须位于 releases 根目录内' "$w/out.txt"; then ok=1; fi
record "deploy:release-outside-releases-root-rejected" "$ok" "rc=$rc out=$(tail -c 300 "$w/out.txt" | tr '\n' ' ')"

# 13 Worker env 含占位值且显式启用 -> 拒绝
w="$TEST_ROOT/c13-worker-placeholder"; setup_case "$w"
write_worker_env "$w/worker.env" true
echo 'FEISHU_SYNC_ALLOWED_TARGETS=CHANGE_ME:tableId' >> "$w/worker.env"
set +e
env PATH="$TEST_ROOT/bin:$PATH" HSE_NODE_BIN="$w/bin/node" HSE_API_ENV_FILE="$w/api.env" HSE_WORKER_ENV_FILE="$w/worker.env" \
  HSE_DEPLOY_HEALTH_RETRIES=1 HSE_DEPLOY_HEALTH_SLEEP=0 STUB_SYSTEMCTL_LOG="$w/systemctl.log" STUB_STATE_DIR="$w/state" \
  bash "$DEPLOY" --root "$w/root" --release v1 --worker-enabled > "$w/out.txt" 2>&1
rc=$?
set -e
ok=0; if [ "$rc" = "2" ] && assert_no_link "$w/root/current" && grep -q 'Worker 环境变量文件仍含占位值' "$w/out.txt"; then ok=1; fi
record "deploy:worker-env-placeholder-rejected" "$ok" "rc=$rc out=$(tail -c 250 "$w/out.txt" | tr '\n' ' ')"

echo "SUMMARY total=$((PASS+FAIL)) passed=$PASS failed=$FAIL"

node -e '
const fs=require("fs");
const tsv=process.argv[1], out=process.argv[2];
const rows=fs.readFileSync(tsv,"utf8").trim().split(/\r?\n/).filter(Boolean).map(l=>{const [name,ok,detail]=l.split("\t");return {name,pass:ok==="1",detail:detail||""};});
const summary={task:"HSE-RELEASE-GATE-03-DEPLOY-SCRIPT-BEHAVIOR",runtimeScope:"Windows Git Bash + NTFS junction shim + stub node/systemctl (script control-flow logic only; NOT Ubuntu systemd runtime)",total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length,results:rows};
fs.mkdirSync(require("path").dirname(out),{recursive:true});
fs.writeFileSync(out, JSON.stringify(summary,null,2));
console.log("WROTE", out);
' "$RESULT_TSV" "$OUT_JSON"
