#!/usr/bin/env bash
set -u
echo "=== checkedAt $(date -Iseconds) ==="
echo '=== worker route prefixes ==='
grep -nE "(/wps/|/api/mobile/|'/wps|'/api/|startsWith\('/)" /opt/h5-mobile/worker/deploy.js | grep -E "pathname|url|startsWith|route|===" | head -60 || true
echo '=== WPS write flags and usage ==='
grep -nE 'ALLOW_WPS_WRITE|wps.*(write|append|update|create)|dbsheet|WPS_OPENAPI' /opt/h5-mobile/worker/deploy.js | head -50 || true
echo '=== frontend /wps references ==='
grep -RInE '/wps/|ALLOW_WPS_WRITE' /opt/h5-mobile/frontend 2>/dev/null | head -20 || true
echo '=== frontend api endpoints ==='
grep -RhoE "/api/mobile/[A-Za-z0-9_/-]+" /opt/h5-mobile/frontend 2>/dev/null | sort | uniq -c | sort -nr | head -50 || true
echo '=== done ==='
