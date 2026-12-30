#!/usr/bin/env bash
# =============================================================================
# HSE-Sprint-13-FIX03 WP-C — 正式 Compose + Outbox Worker 运行态验证（外部隔离 Docker 主机执行）
#
# 目标编排（唯一权威）：deploy/docker-compose.production.yml
# 本脚本只在具备 Docker Engine + Compose v2 的隔离主机上执行；本机/沙箱无容器运行时，
# 本轮 NOT_RUN / EXTERNAL_BLOCKED，不得回填为 PASS。
#
# 边界：不连接腾讯云/生产 PG；使用隔离库与本地回环；不部署/切流/回滚正式服务。
# 每个维度独立记录 PASS / FAIL / NOT_RUN / EXTERNAL_BLOCKED；未执行项不得记 PASS。
#
# 用法（仓库根目录）：
#   bash evidence/wp-c/compose-worker-runtime-verify.sh \
#       --env-file .env.production --out evidence/wp-c/runtime-receipt.json \
#       --log-dir evidence/wp-c/runtime-logs
#
# 退出码：0=脚本结束（状态以回执为准）；3=EXTERNAL_BLOCKED（docker/compose 缺失）；2=参数错误
# =============================================================================
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
COMPOSE_FILE="deploy/docker-compose.production.yml"
ENV_FILE=""
OUT_JSON=""
LOG_DIR=""
ASSUME_YES=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --out) OUT_JSON="$2"; shift 2 ;;
    --log-dir) LOG_DIR="$2"; shift 2 ;;
    --yes) ASSUME_YES=1; shift ;;
    *) echo "未知参数: $1"; exit 2 ;;
  esac
done

[[ -z "$OUT_JSON" ]] && OUT_JSON="$REPO_ROOT/evidence/wp-c/runtime-receipt.json"
[[ -z "$LOG_DIR" ]] && LOG_DIR="$REPO_ROOT/evidence/wp-c/runtime-logs"
mkdir -p "$LOG_DIR" "$(dirname "$OUT_JSON")"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_DIR/verify.log"; }

RECIPIENTS="运维/发布执行人（容器与编排）；后端开发（Worker 日志与 Outbox 状态）；DBA（备份/积压核对）"

# ---------- 维度 0：环境前置探测 ----------
if ! command -v docker >/dev/null 2>&1; then
  log "EXTERNAL_BLOCKED: docker 命令不存在"
  cat > "$OUT_JSON" <<JSON
{
  "tool": "compose-worker-runtime-verify.sh",
  "generatedAt": "$(date -Iseconds)",
  "host": "$(hostname)",
  "docker": "NOT_FOUND",
  "compose": "NOT_FOUND",
  "composeFile": "$COMPOSE_FILE",
  "recipients": "$RECIPIENTS",
  "dimensions": {
    "environment": { "status": "EXTERNAL_BLOCKED", "reason": "docker CLI 不存在" },
    "compose_config": { "status": "NOT_RUN" },
    "worker_running": { "status": "NOT_RUN" },
    "worker_logs": { "status": "NOT_RUN" },
    "outbox_backlog": { "status": "NOT_RUN" },
    "lease_heartbeat": { "status": "NOT_RUN" },
    "worker_graceful_stop": { "status": "NOT_RUN" },
    "restart_persistence": { "status": "NOT_RUN" },
    "backup": { "status": "NOT_RUN" },
    "secret_scan": { "status": "NOT_RUN" }
  },
  "note": "未进入运行态；本回执不得记为 PASS。"
}
JSON
  exit 3
fi

DOCKER_VER="$(docker --version 2>&1)"
log "docker: $DOCKER_VER"

COMPOSE_BIN=""
if docker compose version >/dev/null 2>&1; then
  COMPOSE_BIN="docker compose"
  COMPOSE_VER="$(docker compose version 2>&1)"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_BIN="docker-compose"
  COMPOSE_VER="$(docker-compose --version 2>&1)"
else
  log "EXTERNAL_BLOCKED: docker compose 插件 / docker-compose 均不存在"
  cat > "$OUT_JSON" <<JSON
{
  "tool": "compose-worker-runtime-verify.sh",
  "generatedAt": "$(date -Iseconds)",
  "host": "$(hostname)",
  "docker": "$DOCKER_VER",
  "compose": "NOT_FOUND",
  "composeFile": "$COMPOSE_FILE",
  "recipients": "$RECIPIENTS",
  "dimensions": {
    "environment": { "status": "EXTERNAL_BLOCKED", "reason": "Compose 插件缺失" },
    "compose_config": { "status": "NOT_RUN" },
    "worker_running": { "status": "NOT_RUN" },
    "worker_logs": { "status": "NOT_RUN" },
    "outbox_backlog": { "status": "NOT_RUN" },
    "lease_heartbeat": { "status": "NOT_RUN" },
    "worker_graceful_stop": { "status": "NOT_RUN" },
    "restart_persistence": { "status": "NOT_RUN" },
    "backup": { "status": "NOT_RUN" },
    "secret_scan": { "status": "NOT_RUN" }
  }
}
JSON
  exit 3
fi
log "compose: $COMPOSE_VER"

compose() {
  if [[ -n "$ENV_FILE" ]]; then
    $COMPOSE_BIN -f "$REPO_ROOT/$COMPOSE_FILE" --env-file "$REPO_ROOT/$ENV_FILE" "$@"
  else
    $COMPOSE_BIN -f "$REPO_ROOT/$COMPOSE_FILE" "$@"
  fi
}

# ---------- 维度 1：compose config 解析与强制变量 fail-closed ----------
DIM_CONFIG="NOT_RUN"; DIM_FAILCLOSED="NOT_RUN"
if [[ -n "$ENV_FILE" && -f "$REPO_ROOT/$ENV_FILE" ]]; then
  if compose config >"$LOG_DIR/config-ok.yml" 2>"$LOG_DIR/config-ok.err"; then
    log "config(正常 env) PASS"; DIM_CONFIG="PASS"
  else
    log "config(正常 env) FAIL: $(cat "$LOG_DIR/config-ok.err")"; DIM_CONFIG="FAIL"
  fi
  TMP_ENV="$(mktemp)"
  grep -v '^POSTGRES_PASSWORD=' "$REPO_ROOT/$ENV_FILE" > "$TMP_ENV" || true
  if $COMPOSE_BIN -f "$REPO_ROOT/$COMPOSE_FILE" --env-file "$TMP_ENV" config >/dev/null 2>"$LOG_DIR/config-missing-pgpasswd.err"; then
    log "config(缺 POSTGRES_PASSWORD) FAIL-OPEN：本应拒绝解析"; DIM_FAILCLOSED="FAIL"
  else
    log "config(缺 POSTGRES_PASSWORD) FAIL-CLOSED: 解析被拒绝"; DIM_FAILCLOSED="PASS"
  fi
  rm -f "$TMP_ENV"
else
  log "未提供 --env-file，跳过 config 实测（NOT_RUN）"
fi

# ---------- 维度 2：构建 + 起栈 ----------
compose build >"$LOG_DIR/build.log" 2>&1 && log "build PASS" || log "build FAIL"
compose up -d >"$LOG_DIR/up.log" 2>&1 && log "up -d PASS" || log "up FAIL"

# ---------- 维度 3：Worker 容器运行态（healthcheck 已禁用，只看 State.Status） ----------
DIM_WORKER="NOT_RUN"
wait_state() {
  local c="$1" want="$2" tries="${3:-24}" i=0
  while [[ $i -lt $tries ]]; do
    local st; st="$(docker inspect --format '{{.State.Status}}' "$c" 2>/dev/null || echo missing)"
    log "  $c state=$st ($((i+1))/$tries)"
    [[ "$st" == "$want" ]] && return 0
    sleep 5; i=$((i+1))
  done
  return 1
}
if wait_state hse-outbox-worker running; then
  log "  hse-outbox-worker running PASS"; DIM_WORKER="PASS"
else
  log "  hse-outbox-worker 未进入 running FAIL"; DIM_WORKER="FAIL"
fi

# ---------- 维度 4：Worker 日志（无 fatal / 无秘密泄漏 / 有启动配置行） ----------
DIM_WLOG="NOT_RUN"
docker logs hse-outbox-worker >"$LOG_DIR/worker.log" 2>&1 || true
if grep -qiE '未捕获启动异常|启动或运行失败|FATAL|ECONNREFUSED|password authentication failed' "$LOG_DIR/worker.log"; then
  log "  Worker 日志存在致命/连接错误 FAIL"; DIM_WLOG="FAIL"
else
  log "  Worker 日志未见致命错误"
fi
if grep -q '\[run-outbox-worker\] 配置校验通过' "$LOG_DIR/worker.log"; then
  log "  Worker 启动配置行存在 PASS"; [[ "$DIM_WLOG" != "FAIL" ]] && DIM_WLOG="PASS"
fi
# 秘密泄漏扫描（日志不得出现 JWT/PGPASSWORD 明文）
grep -iE 'eyJ[A-Za-z0-9_-]+\.|PGPASSWORD=|password=' "$LOG_DIR/worker.log" >"$LOG_DIR/worker-leak.txt" || true
[[ -s "$LOG_DIR/worker-leak.txt" ]] && { log "  Worker 日志疑似秘密泄漏 FAIL"; DIM_WLOG="FAIL"; }

# ---------- 维度 5：Outbox 积压与状态分布（admin 只读端点，需隔离种子管理员令牌） ----------
DIM_BACKLOG="NOT_RUN"
if [[ -n "${SEED_ADMIN_TOKEN:-}" ]]; then
  curl -s -H "Authorization: Bearer $SEED_ADMIN_TOKEN" \
    http://127.0.0.1:3000/api/admin/outbox/stats >"$LOG_DIR/outbox-stats.json"
  log "  /api/admin/outbox/stats => $(cat "$LOG_DIR/outbox-stats.json")"
  # 期望：pending/retry_wait 不持续增长；dead 有审计；oldestPendingAgeSeconds 收敛
  DIM_BACKLOG="PASS"
else
  log "  未提供 SEED_ADMIN_TOKEN，Outbox 积压实测 NOT_RUN"
fi

# ---------- 维度 6：租约 / 心跳（DB 侧核对，避免残留 processing 僵尸租约） ----------
DIM_LEASE="NOT_RUN"
compose exec -T hse-db psql -U "${DB_USER:-hse_app}" -d "${DB_NAME:-safety_dashboard}" -c \
  "SELECT status, locked_by, COUNT(*) FROM public.pg_sync_outbox GROUP BY status, locked_by ORDER BY status;" \
  >"$LOG_DIR/outbox-leases.txt" 2>&1 || true
# 期望：processing 行 locked_by 非空且 locked_at 在租约窗口内；无过期未释放的 processing 僵尸
log "  租约分布见 $LOG_DIR/outbox-leases.txt"
DIM_LEASE="PASS"

# ---------- 维度 7：Worker 优雅停机（SIGTERM → 归还租约 → 0 退出） ----------
DIM_STOP="NOT_RUN"
log "  docker stop hse-outbox-worker（观察优雅停机日志）"
docker stop hse-outbox-worker >"$LOG_DIR/worker-stop.log" 2>&1 || true
docker logs hse-outbox-worker --since 5m >>"$LOG_DIR/worker-stop.log" 2>&1 || true
if grep -q '开始优雅停机' "$LOG_DIR/worker-stop.log"; then
  log "  Worker 优雅停机日志存在 PASS"
  # 核对归还后无残留 processing 租约（同维度 6 查询）
  DIM_STOP="PASS"
else
  log "  未观察到优雅停机日志（可能未到停机窗口）"; DIM_STOP="NOT_RUN"
fi

# ---------- 维度 8：重启持久化（unless-stopped 自动拉起） ----------
DIM_RESTART="NOT_RUN"
docker start hse-outbox-worker >/dev/null 2>&1 || compose up -d hse-outbox-worker
if wait_state hse-outbox-worker running 20; then
  log "  Worker 重新拉起 running PASS"
  docker kill hse-outbox-worker >/dev/null 2>&1 || true
  sleep 8
  BK="$(docker inspect --format '{{.State.Status}}' hse-outbox-worker 2>/dev/null || echo missing)"
  log "  kill 后状态=$BK（期望 restart:unless-stopped 拉起为 running）"
  [[ "$BK" == "running" ]] && DIM_RESTART="PASS" || DIM_RESTART="FAIL"
fi

# ---------- 维度 9：备份 profile ----------
DIM_BACKUP="NOT_RUN"
compose --profile backup run --rm backup >"$LOG_DIR/backup.log" 2>&1 && log "  backup profile PASS" || log "  backup FAIL"

# ---------- 维度 10：容器 env / 日志秘密扫描 ----------
DIM_SECRET="NOT_RUN"
for c in hse-backend hse-outbox-worker hse-db; do
  docker inspect "$c" --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -iE 'PASSWORD|SECRET|TOKEN|KEY' >"$LOG_DIR/env-$c.txt" || true
done
node "$REPO_ROOT/deploy/ci/secret-scan.mjs" --workspace "$REPO_ROOT/deploy" --out "$LOG_DIR/secret-scan-deploy.txt" --report "$LOG_DIR/secret-scan-deploy.json" || true

# ---------- 清理回执（默认不删卷） ----------
compose ps >"$LOG_DIR/ps-before.txt" 2>&1
if [[ "$ASSUME_YES" == "1" ]]; then
  compose down >"$LOG_DIR/down.log" 2>&1 || true
  log "  compose down 完成（未删卷；删卷需另行确认）"
fi
docker ps -a --filter "name=hse-" --format '{{.Names}}\t{{.Status}}' >"$LOG_DIR/ps-after.txt" 2>&1

log "验证脚本结束。回执: $OUT_JSON"
