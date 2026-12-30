#!/bin/bash
# WP-A 行为测试：用 fake docker 驱动 deploy/rollback 共享门禁函数 hse_worker_wait_healthy。
# 覆盖：healthy / 心跳过期 / 容器退出 / DB 失败 / 无 Health 状态且 exec 成功 / 无 Health 状态且 exec 失败。
# 校验退出码与日志脱敏（不得出现密钥/Token/连接串关键词）。
set -u

ROOT="/f/hse-production-acceleration-01/worktrees/candidate"
FAKE="/f/hse-production-acceleration-01/tools/wp-a/fake-docker"
GATE="$ROOT/deploy/scripts/worker-health-gate.sh"

export PATH="$FAKE:$PATH"

# 门禁库依赖的全局日志函数（测试实现：只输出到 stdout，不打印任何环境变量）
info() { echo "[INFO] $*"; }
ok()   { echo "[OK]   $*"; }
error(){ echo "[ERROR] $*"; }

# shellcheck source=/f/hse-production-acceleration-01/worktrees/candidate/deploy/scripts/worker-health-gate.sh
source "$GATE"

PASS=0
FAIL=0
RESULTS=()

run_case() {
  local name="$1" expect="$2" scenario="$3" exec_fail="${4:-0}"
  export FAKE_SCENARIO="$scenario"
  export FAKE_EXEC_FAIL="$exec_fail"

  local out code
  out="$(hse_worker_wait_healthy hse-outbox-worker 2 1 2>&1)"
  code=$?

  echo "----- $name (scenario=$scenario expect=$expect exec_fail=$exec_fail)"
  echo "$out"

  local ok_case=1
  if [ "$code" -ne "$expect" ]; then
    echo "  [FAIL] 退出码 $code != 期望 $expect"
    ok_case=0
  fi
  if echo "$out" | grep -Eq 'superSecret|Bearer |app_secret|POSTGRES_PASSWORD|password=|token=abc|pg://'; then
    echo "  [FAIL] 日志疑似泄露敏感信息"
    ok_case=0
  fi

  if [ "$ok_case" -eq 1 ]; then
    echo "  [PASS]"
    PASS=$((PASS + 1))
    RESULTS+=("{\"case\":\"$name\",\"exit\":$code,\"expected\":$expect,\"ok\":true}")
  else
    echo "  [FAIL]"
    FAIL=$((FAIL + 1))
    RESULTS+=("{\"case\":\"$name\",\"exit\":$code,\"expected\":$expect,\"ok\":false}")
  fi
}

run_case "healthy"            0 "healthy"         0
run_case "stale-heartbeat"    1 "stale-heartbeat" 0
run_case "exited"             1 "exited"          0
run_case "db-failure"         1 "db-failure"      0
run_case "none-health-exec-ok"  0 "none-health"  0
run_case "none-health-exec-fail" 1 "none-health" 1

echo "============================================"
echo "PASS=$PASS FAIL=$FAIL"

if [ "$FAIL" -ne 0 ]; then
  exit 1
fi
exit 0
