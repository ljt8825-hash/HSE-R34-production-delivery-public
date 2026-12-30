#!/usr/bin/env bash
# HSE-Sprint-13-FIX04 WP-B — 正式服务器候选部署脚本（通过审批后由执行人运行）
# 安全边界：
#   - 默认仅打印计划，不修改服务器；必须显式 HSE_APPLY=YES 才执行。
#   - 并行安装 Node 22 到 /opt/hse-node22，不替换 /usr/bin/node。
#   - 不改动 /opt/h5-mobile、h5-mobile.service、现有 Nginx 站点或 80/443/8787/8790 端口。
#   - 不改生产数据库、不执行迁移、不修改生产密钥文件；环境变量文件必须提前由审批后的安全通道注入。
set -euo pipefail

NODE_VERSION="${HSE_NODE_VERSION:-22.23.2}"
NODE_ROOT="${HSE_NODE_ROOT:-/opt/hse-node22}"
DEPLOY_ROOT="${HSE_DEPLOY_ROOT:-/opt/hse-candidate}"
ENV_FILE="${HSE_ENV_FILE:-/etc/hse-candidate.env}"
SERVICE_NAME="hse-candidate.service"
PORT="${HSE_PORT:-8791}"
BIND_HOST="${HSE_BIND_HOST:-127.0.0.1}"
RELEASE_ID="${HSE_RELEASE_ID:-$(git rev-parse HEAD 2>/dev/null || date +%Y%m%d%H%M%S)}"
RELEASE_SRC="${HSE_RELEASE_SRC:-}"
APPLY="${HSE_APPLY:-NO}"

log() { printf '[fix04-deploy] %s\n' "$*"; }
fail() { printf '[fix04-deploy][FAIL] %s\n' "$*" >&2; exit 1; }

log "mode=$([[ "$APPLY" == "YES" ]] && echo APPLY || echo PLAN_ONLY) release=$RELEASE_ID node=$NODE_VERSION bind=$BIND_HOST:$PORT"
log "targets: node=$NODE_ROOT release=$DEPLOY_ROOT/releases/$RELEASE_ID env=$ENV_FILE service=$SERVICE_NAME"

if [[ "$APPLY" != "YES" ]]; then
  cat <<'PLAN'
PLAN ONLY (未修改服务器)。审批后请设置 HSE_APPLY=YES 并提供 HSE_RELEASE_SRC（含 server/ 与 web/ 的已构建候选包）与已注入密钥的 /etc/hse-candidate.env：
  1. 检查并保留 h5-mobile.service / h5-mobile worker 状态，不动 /opt/h5-mobile 与现有 Nginx。
  2. 并行安装 Node 22 到 /opt/hse-node22，不替换 /usr/bin/node。
  3. 复制候选 release、使用 Node22 执行 npm ci --omit=dev、node --check app.js。
  4. 创建 /opt/hse-candidate/current 软链与 systemd hse-candidate.service（127.0.0.1:8791）。
  5. 启动候选服务并轮询 /api/health；不执行生产 DB 迁移、不切 Nginx、不关闭旧 H5。
PLAN
  exit 0
fi

[[ "$(id -u)" -eq 0 ]] || fail "APPLY 模式需要 root（sudo）"
[[ -n "$RELEASE_SRC" && -d "$RELEASE_SRC" ]] || fail "HSE_RELEASE_SRC 不存在或未设置"
[[ -f "$RELEASE_SRC/server/package.json" ]] || fail "HSE_RELEASE_SRC/server/package.json 缺失"
[[ -f "$RELEASE_SRC/web/index.html" ]] || fail "HSE_RELEASE_SRC/web/index.html 缺失（需先完成 Vben 构建）"
[[ -f "$ENV_FILE" ]] || fail "环境文件不存在：$ENV_FILE。请先在审批后注入，不修改现有 /home/ubuntu/h5-mobile.env"
chmod 600 "$ENV_FILE"
if grep -Eq '^[A-Z0-9_]+=$' "$ENV_FILE"; then log "WARN: 环境文件存在空值，候选服务可能 fail-closed；请确认审批范围内变量均已配置"; fi

H5_BEFORE="$(systemctl is-active h5-mobile.service 2>/dev/null || true)"
log "h5-mobile before: ${H5_BEFORE:-unknown}"
if ss -lnt "sport = :$PORT" 2>/dev/null | grep -q LISTEN; then
  if ! systemctl is-active --quiet "$SERVICE_NAME" 2>/dev/null; then
    fail "端口 $PORT 已被占用且不是 $SERVICE_NAME，拒绝覆盖"
  fi
fi

# 1) 并行 Node 22 运行时
NODE_DIR="$NODE_ROOT/node-v${NODE_VERSION}-linux-x64"
NODE_BIN="$NODE_ROOT/current/bin/node"
if [[ ! -x "$NODE_BIN" ]] || [[ "$("$NODE_BIN" -v 2>/dev/null || true)" != "v${NODE_VERSION}" ]]; then
  log "安装并行 Node v${NODE_VERSION} 到 $NODE_ROOT（不修改 /usr/bin/node）"
  mkdir -p "$NODE_ROOT"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 3 -o "$tmp/node.tar.xz" "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz"
  curl -fsSL --retry 3 -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt"
  (cd "$tmp" && grep "node-v${NODE_VERSION}-linux-x64.tar.xz" SHASUMS256.txt | sha256sum -c -)
  tar -xJf "$tmp/node.tar.xz" -C "$NODE_ROOT"
  ln -sfn "$NODE_DIR" "$NODE_ROOT/current"
  trap - EXIT
  rm -rf "$tmp"
fi
"$NODE_BIN" -v | grep -Eq '^v22\.' || fail "Node 运行时版本不是 v22"
log "Node22=$("$NODE_BIN" -v) path=$NODE_BIN"

# 2) 释放候选代码与依赖（只写 /opt/hse-candidate）
mkdir -p "$DEPLOY_ROOT/releases"
TARGET="$DEPLOY_ROOT/releases/$RELEASE_ID"
if [[ -e "$TARGET" ]]; then
  log "复用已存在 release 目录 $TARGET"
else
  mkdir -p "$TARGET"
  cp -a "$RELEASE_SRC/." "$TARGET/"
fi
[[ -f "$TARGET/server/package-lock.json" ]] || fail "server/package-lock.json 缺失，拒绝不确定依赖安装"
log "安装服务端生产依赖（npm ci --omit=dev）"
(cd "$TARGET/server" && PATH="$NODE_ROOT/current/bin:$PATH" npm ci --omit=dev --no-audit --no-fund)
"$NODE_BIN" --check "$TARGET/server/app.js"

if [[ -L "$DEPLOY_ROOT/current" ]]; then
  PREV="$(readlink -f "$DEPLOY_ROOT/current" || true)"
  [[ -n "$PREV" ]] && printf '%s\n' "$PREV" > "$DEPLOY_ROOT/previous_release"
fi
ln -sfn "$TARGET" "$DEPLOY_ROOT/current"
mkdir -p /var/lib/hse-candidate/attachments
if id -u ubuntu >/dev/null 2>&1; then chown -R ubuntu:ubuntu /var/lib/hse-candidate; fi

# 3) 安装候选 systemd 单元（不与 h5-mobile / hse-readonly-api 同名）
UNIT_SRC="$TARGET/deploy/fix04/hse-candidate.service.template"
[[ -f "$UNIT_SRC" ]] || fail "systemd 模板缺失：$UNIT_SRC"
install -m 0644 "$UNIT_SRC" "/etc/systemd/system/$SERVICE_NAME"
systemctl daemon-reload
systemctl enable "$SERVICE_NAME"
systemctl restart "$SERVICE_NAME"

# 4) 健康检查（只访问本机候选端口）
HEALTH_OK=0
for i in $(seq 1 20); do
  if curl -fsS --max-time 3 "http://${BIND_HOST}:${PORT}/api/health" > "/tmp/hse-candidate-health.json" 2>/dev/null; then
    HEALTH_OK=1
    break
  fi
  sleep 2
done
if [[ "$HEALTH_OK" != "1" ]]; then
  log "健康检查失败，展示候选服务日志并退出（不自动回滚旧 H5）"
  journalctl -u "$SERVICE_NAME" -n 80 --no-pager || true
  fail "候选服务未通过 /api/health；请人工核对环境文件/数据库只读或执行 rollback-candidate.sh"
fi
log "health ok: $(head -c 300 "/tmp/hse-candidate-health.json" || true)"

H5_AFTER="$(systemctl is-active h5-mobile.service 2>/dev/null || true)"
if [[ "$H5_BEFORE" == "active" && "$H5_AFTER" != "active" ]]; then
  fail "检测到 h5-mobile.service 状态变化（部署脚本未触碰），立即人工排查；候选服务未切流"
fi
log "部署完成（仅候选服务；未改 Nginx/旧 H5/生产数据库）：$SERVICE_NAME @ $TARGET health=$BIND_HOST:$PORT h5=${H5_AFTER:-unknown}"
log "下一步：按审核后的 Nginx 变更单切换流量；回滚使用 deploy/fix04/rollback-candidate.sh"