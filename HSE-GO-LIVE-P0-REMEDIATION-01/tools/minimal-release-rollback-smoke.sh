#!/usr/bin/env bash
# HSE-GO-LIVE-P0-REMEDIATION-01 最小隔离发布/回滚冒烟测试
# 仅在 WSL /tmp 隔离目录执行；不触碰 /opt/hse-production、systemd、Nginx、数据库或任何生产服务。
set -euo pipefail
umask 077

TOOLS="${HSE_P0_TOOLS:-/opt/hse-go-live-p0-tools/deploy/fix07}"
SRC="${HSE_P0_RELEASE_SRC:-/opt/hse-go-live-p0-release-src-v3}"
RUN_USER="${HSE_RUN_USER:-ubuntu}"
NODE_BIN="${HSE_NODE_BIN:-/opt/hse-node22/current/bin/node}"
SCRIPT_DIR="$TOOLS"
source "$TOOLS/lib/release-permissions.sh"

[[ "$(id -u)" -eq 0 ]] || { echo "SMOKE_REQUIRES_ROOT"; exit 2; }
WORK="$(mktemp -d /tmp/hse-p0-smoke-XXXXXX)"
chmod 0755 "$WORK"
trap 'rm -rf "$WORK"' EXIT

echo "[1] PLAN_ONLY 不产生任何目录/服务变更"
HSE_APPLY=NO HSE_RELEASE_ID=smoke-r1 HSE_DEPLOY_ROOT="$WORK/deploy" HSE_DATA_ROOT="$WORK/data" \
  HSE_ENV_FILE="$WORK/no-env" HSE_READINESS_TOKEN_FILE="$WORK/no-token" \
  bash "$TOOLS/deploy-production.sh" > "$WORK/deploy-plan.log" 2>&1
HSE_APPLY_ROLLBACK=NO HSE_DEPLOY_ROOT="$WORK/deploy" \
  bash "$TOOLS/rollback-production.sh" > "$WORK/rollback-plan.log" 2>&1
[[ ! -e "$WORK/deploy" && ! -e "$WORK/data" ]]
grep -q 'PLAN ONLY' "$WORK/deploy-plan.log"
grep -q 'PLAN ONLY' "$WORK/rollback-plan.log"
echo "[1] PASS"

echo "[2] 构建两个最小隔离 release（root 只读，ubuntu 不可写）"
DEPLOY="$WORK/deploy"
mkdir -p "$DEPLOY/releases" "$WORK/data"
chown -R root:root "$WORK/deploy" "$WORK/data"
chmod 0755 "$DEPLOY" "$DEPLOY/releases" "$WORK/data"
for rel in r1 r2; do
  d="$DEPLOY/releases/$rel"
  mkdir -p "$d/server" "$d/web" "$d/deploy/fix07"
  cp "$SRC/server/app.js" "$d/server/app.js"
  cp "$SRC/server/package.json" "$d/server/package.json"
  cp "$SRC/server/package-lock.json" "$d/server/package-lock.json"
  cp "$SRC/web/index.html" "$d/web/index.html"
  cp "$SRC/deploy/fix07"/*.template "$d/deploy/fix07/"
  cp "$SRC/deploy/fix07/env.production.example" "$d/deploy/fix07/"
  echo "$rel" > "$d/RELEASE_MARKER"
  harden_release_tree "$d"
  verify_release_tree_root_owned "$d"
  verify_runtime_cannot_modify_release "$d" "$RUN_USER"
  verify_release_sensitive_files "$d" "$NODE_BIN"
  verify_release_symlinks_safe "$d" "$NODE_BIN"
done
echo "[2] PASS"

echo "[3] 发布切换（current -> r2, previous_release -> r1）"
ln -sfn "$DEPLOY/releases/r1" "$DEPLOY/current"
chown -h root:root "$DEPLOY/current"
PREV_RAW="$(readlink -f "$DEPLOY/current")"
PREV="$(verify_rollback_target "$DEPLOY" "$PREV_RAW")"
[[ "$PREV" == "$DEPLOY/releases/r1" ]]
printf '%s\n' "$PREV" > "$DEPLOY/previous_release"
chown root:root "$DEPLOY/previous_release"; chmod 0644 "$DEPLOY/previous_release"
ln -sfn "$DEPLOY/releases/r2" "$DEPLOY/current"
chown -h root:root "$DEPLOY/current"
verify_deploy_root_control "$DEPLOY"
[[ "$(readlink -f "$DEPLOY/current")" == "$DEPLOY/releases/r2" ]]
[[ "$(cat "$DEPLOY/releases/r1/RELEASE_MARKER")" == "r1" ]]
[[ "$(cat "$DEPLOY/releases/r2/RELEASE_MARKER")" == "r2" ]]
echo "[3] PASS"

echo "[4] 回滚切换（current -> previous_release=r1）并校验只读/不变"
TARGET="$(verify_rollback_target "$DEPLOY" "$(tr -d '\r\n' < "$DEPLOY/previous_release")")"
[[ "$TARGET" == "$DEPLOY/releases/r1" ]]
[[ -f "$TARGET/server/app.js" && -f "$TARGET/web/index.html" ]]
verify_release_tree_root_owned "$TARGET"
verify_release_sensitive_files "$TARGET" "$NODE_BIN"
verify_release_symlinks_safe "$TARGET" "$NODE_BIN"
ln -sfn "$TARGET" "$DEPLOY/current"
chown -h root:root "$DEPLOY/current"
verify_deploy_root_control "$DEPLOY"
[[ "$(readlink -f "$DEPLOY/current")" == "$DEPLOY/releases/r1" ]]
[[ "$(cat "$DEPLOY/current/RELEASE_MARKER")" == "r1" ]]
runuser -u "$RUN_USER" -- test -r "$DEPLOY/current/server/app.js"
if runuser -u "$RUN_USER" -- sh -c 'printf x >> "$1"' sh "$DEPLOY/current/server/app.js" 2>/dev/null; then
  echo "SMOKE_FAIL runtime wrote app.js"; exit 1
fi
echo "[4] PASS"

echo "MINIMAL_ISOLATED_RELEASE_ROLLBACK_SMOKE_PASS"
