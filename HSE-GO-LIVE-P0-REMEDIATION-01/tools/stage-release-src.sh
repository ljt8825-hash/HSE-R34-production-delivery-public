#!/usr/bin/env bash
set -euo pipefail
SRC="/mnt/c/HSE-GO-LIVE-P0-REMEDIATION-01/worktrees/integration"
DST="/opt/hse-go-live-p0-release-src-v2"
mkdir -p "$DST/server" "$DST/web" "$DST/deploy/fix07"
( cd "$SRC/server" && tar \
  --exclude=./__tests__ --exclude=./test --exclude=./tests --exclude=./logs \
  --exclude=./node_modules --exclude=./coverage --exclude=./uploads \
  --exclude='./.env*' --exclude=./.git -cf - . ) | tar -xf - -C "$DST/server"
( cd "$SRC/安全看板vben/apps/web-naive/dist" && tar -cf - . ) | tar -xf - -C "$DST/web"
for f in env.production.example hse-production.service.template hse-production-worker.service.template nginx-hse-production.conf.template; do
  cp "$SRC/deploy/fix07/$f" "$DST/deploy/fix07/$f"
done
find "$DST" -type d -exec chmod 755 {} +
find "$DST" -type f -exec chmod 644 {} +
echo "server=$(find "$DST/server" -type f | wc -l) web=$(find "$DST/web" -type f | wc -l) deploy=$(find "$DST/deploy" -type f | wc -l)"
