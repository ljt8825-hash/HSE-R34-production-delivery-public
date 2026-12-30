#!/usr/bin/env bash
# HSE-Sprint-13-FIX04 WP-B — 候选服务回滚脚本（仅影响 hse-candidate.service，不触碰旧 H5/Nginx/数据库）
set -euo pipefail
DEPLOY_ROOT="${HSE_DEPLOY_ROOT:-/opt/hse-candidate}"
SERVICE_NAME="hse-candidate.service"

log() { printf '[fix04-rollback] %s\n' "$*"; }

if [[ "${HSE_APPLY_ROLLBACK:-NO}" != "YES" ]]; then
  cat <<'PLAN'
PLAN ONLY。审批后设置 HSE_APPLY_ROLLBACK=YES 执行；动作：
  1. 若存在 /opt/hse-candidate/current 且指定/存在 previous_release，则把 current 软链切回上一 release；
  2. systemctl restart hse-candidate.service（只重启候选服务，不触碰 h5-mobile.service / Nginx）；
  3. 轮询 127.0.0.1:8791/api/health；若失败可设置 HSE_STOP_SERVICE=YES 停止并 disable 候选服务；
  4. 不删除 release 目录、不改生产数据库、不修改密钥。
PLAN
  exit 0
fi

[[ "$(id -u)" -eq 0 ]] || { echo "需要 root（sudo）" >&2; exit 1; }
log "rollback start: service=$SERVICE_NAME root=$DEPLOY_ROOT"

if [[ -n "${HSE_ROLLBACK_RELEASE:-}" ]]; then
  PREV="$HSE_ROLLBACK_RELEASE"
elif [[ -f "$DEPLOY_ROOT/previous_release" ]]; then
  PREV="$(cat "$DEPLOY_ROOT/previous_release")"
else
  PREV=""
fi

if [[ -n "$PREV" && -d "$PREV" ]]; then
  log "切换 current -> $PREV"
  ln -sfn "$PREV" "$DEPLOY_ROOT/current"
  systemctl restart "$SERVICE_NAME"
  sleep 3
  if curl -fsS --max-time 3 "http://127.0.0.1:8791/api/health" >/tmp/hse-candidate-rollback-health.json 2>/dev/null; then
    log "rollback health ok: $(head -c 300 /tmp/hse-candidate-rollback-health.json || true)"
  else
    log "WARN: 回滚版本健康检查未通过，保留日志；未触碰旧 H5"
    journalctl -u "$SERVICE_NAME" -n 50 --no-pager || true
    exit 1
  fi
else
  log "未找到 previous_release，停止并 disable 候选服务"
  systemctl stop "$SERVICE_NAME" 2>/dev/null || true
  systemctl disable "$SERVICE_NAME" 2>/dev/null || true
  if [[ "${HSE_STOP_SERVICE:-NO}" == "YES" ]]; then
    rm -f "/etc/systemd/system/$SERVICE_NAME"
    systemctl daemon-reload
  fi
fi

log "h5-mobile=$(systemctl is-active h5-mobile.service 2>/dev/null || true) (脚本未触碰旧 H5/Nginx/生产数据库)"
log "rollback done"