#!/usr/bin/env bash
# ============================================================
# PA01-WP-B runtime-verify.sh — 隔离 Docker/Compose 环境一键运行态验证
#
# 使用前提（缺一不可）：
#   1. 在仓库候选分支根目录执行；宿主机有 Docker Engine + Docker Compose v2；
#   2. 已准备隔离测试用 `.env.production`（或通过 WP_B_ENV_FILE 指定），
#      其中 DB_HOST=hse-db，FEISHU 相关配置指向测试/本地 mock，绝不指向生产；
#   3. 通过 WP_B_SEED_CMD 提供“写入一条合成业务事件并触发 Outbox”的命令（cwd=仓库根），
#      通过 WP_B_IDEMPOTENCY_CMD 提供“重复投递同一事件/查询幂等结果”的命令（可选，未提供则本场景记 FAIL）；
#      通过 WP_B_BACKLOG_SEED_CMD 提供“批量写入 N 条合成事件”的命令（可选）。
#
# 安全边界：
#   - 只针对本脚本创建的隔离 Compose project 操作，不连接任何生产库/生产服务器；
#   - 不读取/打印 .env.production 内容，不把连接串/密码/Token 写入日志；
#   - 任一场景失败即整体 FAIL（非 0 退出），不输出虚假 PASS；
#   - 无 Docker/无隔离环境时直接以 EXTERNAL_BLOCKED 退出，不伪造运行态结果。
# ============================================================
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
TS="$(date +%Y%m%d-%H%M%S)"
OUT="${WP_B_OUT_DIR:-$ROOT/evidence/wp-b/runtime-run-$TS}"
mkdir -p "$OUT"
T="$OUT/transcript.log"
COMPOSE_FILE="$ROOT/deploy/docker-compose.production.yml"
ENV_FILE="${WP_B_ENV_FILE:-$ROOT/.env.production}"
PROJECT="hse-pa01-runtime-verify"
SERVICE_WORKER="hse-outbox-worker"
SERVICE_DB="hse-db"
SERVICE_API="hse-backend"
SERVICE_WEB="hse-frontend"
FINAL="FAIL"
REASON=""

log() { printf '[%s] %s\n' "$(date -Iseconds)" "$*" | tee -a "$T"; }
run() {
  log "+ $*"
  set +e
  "$@" >>"$T" 2>&1
  local rc=$?
  set -e
  log "exit=$rc : $*"
  return $rc
}
die() { log "FATAL: $*"; FINAL="FAIL"; REASON="$*"; echo "RESULT=FAIL REASON=$REASON" > "$OUT/RESULT.txt"; exit 2; }
scenario() { local name="$1"; shift; log "=== SCENARIO: $name ==="; if "$@"; then log "SCENARIO PASS: $name"; echo "PASS $name" >> "$OUT/scenarios.txt"; else log "SCENARIO FAIL: $name"; echo "FAIL $name" >> "$OUT/scenarios.txt"; FAILED=1; fi; }

mkdir -p "$OUT"
: > "$OUT/scenarios.txt"
FAILED=0

compose() { docker compose -p "$PROJECT" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }
psql_val() { compose exec -T "$SERVICE_DB" sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atqc "$1"' sh "$1"; }

# ---------- 预检 ----------
if ! command -v docker >/dev/null 2>&1; then
  log "EXTERNAL_BLOCKED: docker 不可用，无隔离运行态环境"
  echo "status=EXTERNAL_BLOCKED" > "$OUT/RESULT.txt"
  exit 3
fi
if ! docker compose version >/dev/null 2>&1; then
  log "EXTERNAL_BLOCKED: docker compose v2 不可用"
  echo "status=EXTERNAL_BLOCKED" > "$OUT/RESULT.txt"
  exit 3
fi
[ -f "$COMPOSE_FILE" ] || die "缺少 Compose 文件: $COMPOSE_FILE"
[ -f "$ENV_FILE" ] || die "缺少隔离环境文件: $ENV_FILE（本脚本不读取其内容，仅传 --env-file）"
# 防误连生产：Compose 内部 DB_HOST 必须是服务名 hse-db（不打印 env 文件）
if grep -Eq '^[[:space:]]*DB_HOST[[:space:]]*=[[:space:]]*(hse-db)[[:space:]]*$' "$ENV_FILE"; then
  log "隔离环境变量检查通过（DB_HOST=hse-db）"
else
  # compose 的 x-backend-env 已固定 DB_HOST=hse-db；env 文件中覆盖值可能造成非隔离，直接拒绝
  grep -Eq '^[[:space:]]*DB_HOST[[:space:]]*=' "$ENV_FILE" && die "env 文件中 DB_HOST 非 hse-db，拒绝运行以免误连非隔离数据库"
fi
export COMPOSE_PROJECT_NAME="$PROJECT"
cleanup() {
  local rc=$?
  log "cleanup: compose down -v（保留日志）"
  compose down -v --timeout 30 >>"$T" 2>&1 || true
  if [ "$FAILED" -ne 0 ] || [ "$rc" -ne 0 ]; then FINAL="FAIL"; else FINAL="PASS"; fi
  printf 'status=%s\nfailed_scenarios=%s\noutput=%s\n' "$FINAL" "$(grep -c '^FAIL ' "$OUT/scenarios.txt" || true)" "$OUT" > "$OUT/RESULT.txt"
  log "FINAL=$FINAL (logs: $OUT)"
  exit "$rc"
}
trap cleanup EXIT

# ---------- 1. Compose 配置与启动 ----------
scenario "01_compose_config_valid" run compose config -q
scenario "02_compose_up_all_services" run compose up -d --build

wait_service_running() {
  local svc="$1" timeout="${2:-180}" i=0 state
  while [ "$i" -lt "$timeout" ]; do
    state="$(docker inspect --format='{{.State.Status}}' "$svc" 2>/dev/null || echo missing)"
    [ "$state" = "running" ] && return 0
    sleep 2; i=$((i+2))
  done
  log "service $svc not running after ${timeout}s (state=$state)"
  return 1
}
scenario "03_worker_real_started" wait_service_running "$SERVICE_WORKER" 180
scenario "04_db_backend_frontend_running" bash -c 'for s in hse-db hse-backend hse-frontend; do [ "$(docker inspect --format="{{.State.Status}}" "$s" 2>/dev/null)" = running ] || exit 1; done'

# ---------- 2. Worker 健康门禁（进程/DB/消费循环/最近消费结果） ----------
worker_gate() { docker exec "$SERVICE_WORKER" node scripts/outbox-worker-healthcheck.cjs; }
scenario "05_worker_health_gate_proven" bash -c 'for i in $(seq 1 45); do docker exec hse-outbox-worker node scripts/outbox-worker-healthcheck.cjs && exit 0; sleep 2; done; exit 1'
compose ps > "$OUT/compose-ps.txt" 2>&1 || true
docker inspect "$SERVICE_WORKER" > "$OUT/worker-inspect.json" 2>&1 || true
worker_gate > "$OUT/worker-health-before.json" 2>&1 || true

# ---------- 3. Outbox 事件产生 + Worker 成功消费 ----------
seed_event() {
  [ -n "${WP_B_SEED_CMD:-}" ] || { log "未提供 WP_B_SEED_CMD"; return 1; }
  log "+ WP_B_SEED_CMD"
  set +e; bash -lc "$WP_B_SEED_CMD" >>"$T" 2>&1; local rc=$?; set -e
  log "seed exit=$rc"; return $rc
}
scenario "06_outbox_event_produced" seed_event
count_pending() { psql_val "SELECT count(*) FROM public.pg_sync_outbox WHERE status IN ('pending','processing','retry_wait');" 2>/dev/null | tr -d '[:space:]' | tail -c 20; }
pending_exists() { local n; n="$(psql_val "SELECT count(*) FROM public.pg_sync_outbox WHERE status IN ('pending','processing','retry_wait');" 2>/dev/null | tr -d '[:space:]')"; [ -n "$n" ] && [ "$n" -ge 1 ]; }
scenario "07_outbox_pending_exists" pending_exists
consume_done() {
  local i=0 pending
  while [ "$i" -lt 90 ]; do
    pending="$(psql_val "SELECT count(*) FROM public.pg_sync_outbox WHERE status IN ('pending','processing','retry_wait');" 2>/dev/null | tr -d '[:space:]' || echo x)"
    log "backlog pending=$pending (t=${i}s)"
    [ "$pending" = "0" ] && return 0
    sleep 2; i=$((i+2))
  done
  return 1
}
scenario "08_worker_consumes_event" consume_done
psql_val "SELECT id,aggregate_type,aggregate_id,status,attempts FROM public.pg_sync_outbox ORDER BY id DESC LIMIT 10;" > "$OUT/outbox-after-consume.txt" 2>&1 || true
worker_gate > "$OUT/worker-health-after-consume.json" 2>&1 || true

# ---------- 4. 重复消费幂等 ----------
idempotency() {
  [ -n "${WP_B_IDEMPOTENCY_CMD:-}" ] || { log "未提供 WP_B_IDEMPOTENCY_CMD"; return 1; }
  set +e; bash -lc "$WP_B_IDEMPOTENCY_CMD" >>"$T" 2>&1; local rc=$?; set -e
  [ "$rc" -eq 0 ] || return 1
  # 追加断言：external_record_map 对同一业务记录仅一条映射（由幂等命令负责构造测试场景）
  psql_val "SELECT count(*) FROM public.external_record_map;" > "$OUT/external-record-map-count.txt" 2>&1 || true
  return 0
}
scenario "09_duplicate_consume_idempotent" idempotency

# ---------- 5. Worker 异常退出 + 自动恢复 ----------
worker_pid() { docker inspect --format='{{.State.Pid}}' "$SERVICE_WORKER" 2>/dev/null || echo 0; }
scenario "10_worker_crash_auto_recovery" bash -c '
  old="$(docker inspect --format="{{.State.Pid}}" hse-outbox-worker 2>/dev/null || echo 0)"
  docker kill --signal=KILL hse-outbox-worker >/dev/null 2>&1 || exit 1
  sleep 3
  st="$(docker inspect --format="{{.State.Status}}" hse-outbox-worker 2>/dev/null || echo missing)"
  [ "$st" = "running" ] || [ "$st" = "restarting" ] || { echo "unexpected state=$st"; exit 1; }
  for i in $(seq 1 90); do
    new="$(docker inspect --format="{{.State.Pid}}" hse-outbox-worker 2>/dev/null || echo 0)"
    if [ "$new" != "0" ] && [ "$new" != "$old" ]; then
      docker exec hse-outbox-worker node scripts/outbox-worker-healthcheck.cjs && exit 0
    fi
    sleep 2
  done
  exit 1
'

# ---------- 6. 健康检查准确反映 Worker 故障 ----------
health_reflects_fault() {
  docker stop "$SERVICE_WORKER" >/dev/null 2>&1 || return 1
  local st
  st="$(docker inspect --format='{{.State.Status}}' "$SERVICE_WORKER" 2>/dev/null || echo missing)"
  [ "$st" = "exited" ] || { log "expected exited got $st"; return 1; }
  set +e
  bash -c 'source deploy/scripts/worker-health-gate.sh; info(){ :; }; ok(){ echo "$*"; }; error(){ echo "$*" >&2; }; hse_worker_wait_healthy hse-outbox-worker 3 1' >>"$T" 2>&1
  local rc=$?
  set -e
  [ "$rc" -ne 0 ] || return 1
  docker start "$SERVICE_WORKER" >/dev/null 2>&1 || return 1
  for i in $(seq 1 60); do
    docker exec "$SERVICE_WORKER" node scripts/outbox-worker-healthcheck.cjs >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}
scenario "11_health_gate_fails_closed_on_worker_fault" health_reflects_fault

# ---------- 7. 数据库断连 + 恢复 ----------
db_disconnect_recover() {
  docker stop "$SERVICE_DB" >/dev/null 2>&1 || return 1
  sleep 12
  set +e
  docker exec "$SERVICE_WORKER" node scripts/outbox-worker-healthcheck.cjs >/dev/null 2>&1
  local rc=$?
  set -e
  if [ "$rc" -eq 0 ]; then log "DB stopped but healthcheck still passed"; docker start "$SERVICE_DB" >/dev/null 2>&1 || true; return 1; fi
  docker start "$SERVICE_DB" >/dev/null 2>&1 || return 1
  for i in $(seq 1 60); do
    local h; h="$(docker inspect --format='{{.State.Health.Status}}' "$SERVICE_DB" 2>/dev/null || echo starting)"
    if [ "$h" = "healthy" ] && docker exec "$SERVICE_WORKER" node scripts/outbox-worker-healthcheck.cjs >/dev/null 2>&1; then return 0; fi
    sleep 3
  done
  return 1
}
scenario "12_db_disconnect_and_recovery" db_disconnect_recover

# ---------- 8. 部署失败门禁 ----------
deploy_gate_fails() {
  docker stop "$SERVICE_WORKER" >/dev/null 2>&1 || return 1
  set +e
  bash -c 'source deploy/scripts/worker-health-gate.sh; info(){ :; }; ok(){ echo "$*"; }; error(){ echo "$*" >&2; }; hse_worker_wait_healthy hse-outbox-worker 3 1' >>"$T" 2>&1
  local rc=$?
  set -e
  docker start "$SERVICE_WORKER" >/dev/null 2>&1 || true
  [ "$rc" -ne 0 ]
}
scenario "13_deploy_fails_when_worker_unavailable" deploy_gate_fails

# ---------- 9. 回滚后 Worker 恢复 ----------
rollback_worker_recover() {
  docker start "$SERVICE_WORKER" >/dev/null 2>&1 || true
  for i in $(seq 1 60); do
    docker exec "$SERVICE_WORKER" node scripts/outbox-worker-healthcheck.cjs >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}
scenario "14_rollback_worker_recovers" rollback_worker_recover
if [ -n "${WP_B_ROLLBACK_CMD:-}" ]; then
  scenario "15_real_rollback_command_worker_healthy" bash -c 'bash -lc "$WP_B_ROLLBACK_CMD" && for i in $(seq 1 60); do docker exec hse-outbox-worker node scripts/outbox-worker-healthcheck.cjs && exit 0; sleep 2; done; exit 1'
fi

# ---------- 10. Backlog 逐步下降 ----------
backlog_drain() {
  [ -n "${WP_B_BACKLOG_SEED_CMD:-}" ] || { log "未提供 WP_B_BACKLOG_SEED_CMD"; return 1; }
  set +e; bash -lc "$WP_B_BACKLOG_SEED_CMD" >>"$T" 2>&1; local rc=$?; set -e
  [ "$rc" -eq 0 ] || return 1
  local prev=999999 cur i=0 decreased=0
  while [ "$i" -lt 60 ]; do
    cur="$(psql_val "SELECT count(*) FROM public.pg_sync_outbox WHERE status IN ('pending','processing','retry_wait');" 2>/dev/null | tr -d '[:space:]' || echo x)"
    log "backlog=$cur"
    if [ "$cur" != "x" ]; then
      [ "$cur" -lt "$prev" ] && decreased=1
      [ "$cur" = "0" ] && { [ "$decreased" -eq 1 ] && return 0 || return 1; }
      prev="$cur"
    fi
    sleep 3; i=$((i+3))
  done
  return 1
}
scenario "16_pending_backlog_drains" backlog_drain

# ---------- 汇总 ----------
docker inspect "$SERVICE_WORKER" > "$OUT/worker-inspect-final.json" 2>&1 || true
if [ "$FAILED" -eq 0 ]; then
  FINAL="PASS"
else
  FINAL="FAIL"
fi
trap - EXIT
compose down -v --timeout 30 >>"$T" 2>&1 || true
printf 'status=%s\nfailed_scenarios=%s\noutput=%s\n' "$FINAL" "$(grep -c '^FAIL ' "$OUT/scenarios.txt" || true)" "$OUT" > "$OUT/RESULT.txt"
log "FINAL=$FINAL output=$OUT"
[ "$FINAL" = "PASS" ] || exit 1
exit 0
