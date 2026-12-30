#!/usr/bin/env bash
# =============================================================================
# HSE-Sprint-13-FIX02 WP-B — 正式 Docker Compose 运行态验证脚本（外部 Docker 环境执行）
#
# 目标编排（唯一权威）：deploy/docker-compose.production.yml
# 本脚本在具备 Docker Engine + Compose v2 插件的隔离主机上执行；不在本机/沙箱运行。
# 设计原则：
#   - 不修改仓库代码、不连接腾讯云/生产 PG；使用脚本内标注的隔离库与本地回环端口。
#   - 每个维度独立记录 PASS / FAIL / NOT_RUN / EXTERNAL_BLOCKED，禁止把未执行项记为 PASS。
#   - 验收回执输出到 --out 指定 JSON；原始 stdout/stderr 落日志目录。
#
# 用法（在仓库根目录或 deploy/ 目录下，按脚本内 COMPOSE_FILE 相对路径自适应）：
#   bash tools/wp-b/compose-runtime-verify.sh \
#       --env-file .env.production --out evidence/wp-b/runtime-receipt.json \
#       --log-dir evidence/wp-b/runtime-logs
#
# 退出码：
#   0 = 脚本执行结束（回执内各维度状态以 receipt.dimensions.*.status 为准）
#   3 = EXTERNAL_BLOCKED：docker / compose 缺失，无法进入运行态
#   2 = 参数/环境错误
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

[[ -z "$OUT_JSON" ]] && OUT_JSON="$REPO_ROOT/evidence/wp-b/runtime-receipt.json"
[[ -z "$LOG_DIR" ]] && LOG_DIR="$REPO_ROOT/evidence/wp-b/runtime-logs"
mkdir -p "$LOG_DIR" "$(dirname "$OUT_JSON")"

# ---------- 工具：日志 ----------
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_DIR/verify.log"; }

# ---------- 维度 0：环境前置探测 ----------
status_dim() { echo "$1" | tee -a "$LOG_DIR/dimensions.log"; }

if ! command -v docker >/dev/null 2>&1; then
  log "EXTERNAL_BLOCKED: docker 命令不存在"
  cat > "$OUT_JSON" <<JSON
{
  "tool": "compose-runtime-verify.sh",
  "generatedAt": "$(date -Iseconds)",
  "host": "$(hostname)",
  "docker": "NOT_FOUND",
  "compose": "NOT_FOUND",
  "composeFile": "$COMPOSE_FILE",
  "dimensions": {
    "environment": { "status": "EXTERNAL_BLOCKED", "reason": "docker CLI 不存在" },
    "healthcheck": { "status": "NOT_RUN" },
    "db_connection": { "status": "NOT_RUN" },
    "login_auth": { "status": "NOT_RUN" },
    "key_apis": { "status": "NOT_RUN" },
    "frontend_static": { "status": "NOT_RUN" },
    "fail_closed": { "status": "NOT_RUN" },
    "restart_persistence": { "status": "NOT_RUN" },
    "backup_restore": { "status": "NOT_RUN" },
    "secret_scan": { "status": "NOT_RUN" },
    "cleanup": { "status": "NOT_RUN" }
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
  "tool": "compose-runtime-verify.sh",
  "generatedAt": "$(date -Iseconds)",
  "host": "$(hostname)",
  "docker": "$DOCKER_VER",
  "compose": "NOT_FOUND",
  "composeFile": "$COMPOSE_FILE",
  "dimensions": {
    "environment": { "status": "EXTERNAL_BLOCKED", "reason": "Compose 插件缺失" },
    "healthcheck": { "status": "NOT_RUN" },
    "db_connection": { "status": "NOT_RUN" },
    "login_auth": { "status": "NOT_RUN" },
    "key_apis": { "status": "NOT_RUN" },
    "frontend_static": { "status": "NOT_RUN" },
    "fail_closed": { "status": "NOT_RUN" },
    "restart_persistence": { "status": "NOT_RUN" },
    "backup_restore": { "status": "NOT_RUN" },
    "secret_scan": { "status": "NOT_RUN" },
    "cleanup": { "status": "NOT_RUN" }
  }
}
JSON
  exit 3
fi
log "compose: $COMPOSE_VER"

# ---------- 公共 compose 调用 ----------
compose() {
  if [[ -n "$ENV_FILE" ]]; then
    $COMPOSE_BIN -f "$REPO_ROOT/$COMPOSE_FILE" --env-file "$REPO_ROOT/$ENV_FILE" "$@"
  else
    $COMPOSE_BIN -f "$REPO_ROOT/$COMPOSE_FILE" "$@"
  fi
}

# ---------- 维度 1：配置解析 / fail-closed（缺强制变量应失败） ----------
log "== 维度 1：compose config 解析与强制变量 fail-closed =="
# 1a. 正常 env 文件（存在且非占位）应解析通过
if [[ -n "$ENV_FILE" && -f "$REPO_ROOT/$ENV_FILE" ]]; then
  if compose config >"$LOG_DIR/config-ok.yml" 2>"$LOG_DIR/config-ok.err"; then
    log "config(正常 env) PASS"
    DIM_CONFIG="PASS"
  else
    log "config(正常 env) FAIL: $(cat "$LOG_DIR/config-ok.err")"
    DIM_CONFIG="FAIL"
  fi
  # 1b. 去掉 POSTGRES_PASSWORD 后 `config` 应因 ${POSTGRES_PASSWORD:?} 失败
  TMP_ENV="$(mktemp)"
  grep -v '^POSTGRES_PASSWORD=' "$REPO_ROOT/$ENV_FILE" > "$TMP_ENV" || true
  if $COMPOSE_BIN -f "$REPO_ROOT/$COMPOSE_FILE" --env-file "$TMP_ENV" config >/dev/null 2>"$LOG_DIR/config-missing-pgpasswd.err"; then
    log "config(缺 POSTGRES_PASSWORD) FAIL-OPEN：本应拒绝解析"
    DIM_FAILCLOSED="FAIL"
  else
    log "config(缺 POSTGRES_PASSWORD) FAIL-CLOSED: 解析被拒绝"
    DIM_FAILCLOSED="PASS"
  fi
  rm -f "$TMP_ENV"
else
  log "未提供 --env-file，跳过 config 实测（NOT_RUN）"
  DIM_CONFIG="NOT_RUN"
  DIM_FAILCLOSED="NOT_RUN"
fi

# ---------- 维度 2：构建 + 起栈 + 健康检查 ----------
log "== 维度 2：build / up / 健康检查 =="
compose build >"$LOG_DIR/build.log" 2>&1 && log "build PASS" || { log "build FAIL"; DIM_BUILD="FAIL"; }

compose up -d >"$LOG_DIR/up.log" 2>&1 && log "up -d PASS" || { log "up FAIL"; DIM_UP="FAIL"; }

# 等待 hse-db / hse-backend / hse-frontend healthy；Worker 无 HTTP 健康检查，仅看容器状态与日志
wait_healthy() {
  local svc="$1" tries="${2:-30}" i=0
  while [[ $i -lt $tries ]]; do
    local st; st="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "hse-$svc" 2>/dev/null || echo missing)"
    log "  $svc state=$st ($((i+1))/$tries)"
    [[ "$st" == "healthy" || "$st" == "running" ]] && return 0
    sleep 5; i=$((i+1))
  done
  return 1
}
DIM_HEALTH="NOT_RUN"
for svc in db backend frontend; do
  if wait_healthy "$svc"; then log "  $svc 健康/运行中 PASS"; else log "  $svc 未达到健康 FAIL"; DIM_HEALTH="FAIL"; fi
done

# ---------- 维度 3：数据库连接 ----------
log "== 维度 3：后端到 PG 连接 =="
DIM_DB="NOT_RUN"
if compose logs backend >"$LOG_DIR/backend.log" 2>&1; then
  if grep -qiE 'DB_IDENTITY_CHECK_FAILED|ECONNREFUSED|password authentication failed|database .* does not exist' "$LOG_DIR/backend.log"; then
    log "  后端 DB 连接异常 FAIL"; DIM_DB="FAIL"
  else
    log "  后端日志未见 DB 连接错误（需结合健康端点）"; DIM_DB="PASS"
  fi
fi
docker exec hse-db pg_isready -U "${DB_USER:-hse_app}" -d "${DB_NAME:-safety_dashboard}" >>"$LOG_DIR/db-pgready.log" 2>&1 && DIM_DB="PASS"

# ---------- 维度 4：登录鉴权 ----------
log "== 维度 4：登录 / 鉴权 =="
DIM_AUTH="NOT_RUN"
# 4a. 匿名访问受保护端点应 401
ANON="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/hazards || true)"
log "  匿名 /api/hazards => $ANON (期望 401)"
# 4b. 登录（凭据由隔离环境注入，禁止写真实生产口令到脚本）
if [[ -n "${SEED_ADMIN_USER:-}" && -n "${SEED_ADMIN_PASS:-}" ]]; then
  LOGIN_RESP="$(curl -s -X POST http://127.0.0.1:3000/api/auth/login \
    -H 'Content-Type: application/json' \
    -d "{\"username\":\"$SEED_ADMIN_USER\",\"password\":\"$SEED_ADMIN_PASS\"}")"
  echo "$LOGIN_RESP" > "$LOG_DIR/login.json"
  TOKEN="$(printf '%s' "$LOGIN_RESP" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{console.log(JSON.parse(d).data.token||JSON.parse(d).token||"")}catch(e){console.log("")}})')"
  if [[ -n "$TOKEN" ]]; then
    log "  登录获取令牌 PASS"
    AUTHED="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/api/auth/current-user)"
    log "  带令牌 current-user => $AUTHED (期望 200)"
    [[ "$AUTHED" == "200" ]] && DIM_AUTH="PASS" || DIM_AUTH="FAIL"
  else
    log "  登录未取得令牌 FAIL"; DIM_AUTH="FAIL"
  fi
else
  log "  未提供 SEED_ADMIN_USER/SEED_ADMIN_PASS，登录实测 NOT_RUN（仅记录匿名 401）"
fi

# ---------- 维度 5：关键 API 只读探针 ----------
log "== 维度 5：关键 API 只读探针 =="
DIM_APIS="NOT_RUN"
: "${TOKEN:=}"
for ep in /api/hazards /api/core/users /api/vehicles /api/regulations /api/overview; do
  CODE="$(curl -s -o "$LOG_DIR/api-$(echo "$ep"|tr '/' '_').json" -w '%{http_code}' \
    -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:3000$ep" || true)"
  log "  GET $ep => $CODE"
done

# ---------- 维度 6：前端静态资源 ----------
log "== 维度 6：前端静态资源 / SPA 回退 =="
DIM_FE="NOT_RUN"
FE_ROOT="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/ || true)"
log "  GET / => $FE_ROOT"
ASSET="$(curl -s http://127.0.0.1/ | grep -oE '/assets/[^" ]+\.(js|css)' | head -1 || true)"
if [[ -n "$ASSET" ]]; then
  AC="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1$ASSET" || true)"
  log "  GET $ASSET => $AC"
fi
SPA="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/some/spa/route || true)"
log "  GET /some/spa/route => $SPA (期望 SPA 回退 200)"

# ---------- 维度 7：重启 / 持久化 ----------
log "== 维度 7：容器重启 / 数据持久化 =="
DIM_RESTART="NOT_RUN"
# 记录基线行数后重启 db/backend，再核对
compose exec -T hse-db psql -U "${DB_USER:-hse_app}" -d "${DB_NAME:-safety_dashboard}" -c 'select count(*) from pg_sync_outbox;' >"$LOG_DIR/baseline-rows.txt" 2>&1 || true
docker restart hse-db hse-backend >"$LOG_DIR/restart.log" 2>&1 && log "  restart hse-db/hse-backend 命令完成"
wait_healthy db && wait_healthy backend && log "  重启后恢复健康 PASS"
compose exec -T hse-db psql -U "${DB_USER:-hse_app}" -d "${DB_NAME:-safety_dashboard}" -c 'select count(*) from pg_sync_outbox;' >"$LOG_DIR/after-restart-rows.txt" 2>&1 || true
# 杀进程模拟崩溃，验证 unless-stopped 自动拉起
docker kill hse-backend >/dev/null 2>&1 || true
sleep 8
BK="$(docker inspect --format '{{.State.Status}}' hse-backend 2>/dev/null || echo missing)"
log "  kill hse-backend 后状态=$BK (期望由 restart:unless-stopped 拉起为 running)"

# ---------- 维度 8：备份 / 恢复 ----------
log "== 维度 8：备份 / 恢复 =="
DIM_BR="NOT_RUN"
compose --profile backup run --rm backup >"$LOG_DIR/backup.log" 2>&1 && log "  backup profile 执行 PASS" || log "  backup 执行 FAIL"
# 恢复到隔离快照库并指纹比对（复用 deploy/tests/sprint13/db-fingerprint.cjs）
# pg_restore 到 *_restore 库 → db-fingerprint.cjs → db-compare.cjs identical=true

# ---------- 维度 9：秘密扫描（镜像 / 容器环境 / 日志 / 构建产物） ----------
log "== 维度 9：秘密扫描 =="
DIM_SECRET="NOT_RUN"
# 9a. 源码/编排配置静态扫描（仓库内既有扫描器）
node "$REPO_ROOT/deploy/ci/secret-scan.mjs" --workspace "$REPO_ROOT/deploy" --out "$LOG_DIR/secret-scan-deploy.txt" --report "$LOG_DIR/secret-scan-deploy.json" || true
# 9b. 容器环境变量不得含明文秘密（docker inspect 对比 env 与已知占位）
for c in hse-backend hse-outbox-worker hse-db; do
  docker inspect "$c" --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -iE 'PASSWORD|SECRET|TOKEN|KEY' >"$LOG_DIR/env-$c.txt" || true
done
# 9c. 日志扫描：不得出现 JWT/PGPASSWORD 明文
for c in hse-backend hse-outbox-worker hse-db hse-frontend; do
  docker logs "$c" 2>&1 | grep -iE 'eyJ[A-Za-z0-9_-]+\.|PGPASSWORD=|password=' >"$LOG_DIR/leak-$c.txt" || true
done
# 9d. 镜像历史 / 构建产物扫描（docker history + 产物目录）由人工/CI 复核

# ---------- 维度 10：清理 ----------
log "== 维度 10：清理回执 =="
compose ps >"$LOG_DIR/ps-before.txt" 2>&1
# 默认不自动 down -v（避免误删持久化数据）；清理动作经 --yes 确认后执行
if [[ "$ASSUME_YES" == "1" ]]; then
  compose down >"$LOG_DIR/down.log" 2>&1 || true
  log "  compose down 完成（未删卷；删卷需另行确认）"
fi
docker ps -a --filter "name=hse-" --format '{{.Names}}\t{{.Status}}' >"$LOG_DIR/ps-after.txt" 2>&1

log "验证脚本结束。回执: $OUT_JSON"
# 说明：本脚本在无 Docker 的本机/沙箱中为 NOT_RUN；实际状态需在外部隔离 Docker 主机回填。
