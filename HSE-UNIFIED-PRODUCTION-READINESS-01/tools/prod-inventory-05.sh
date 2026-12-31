#!/usr/bin/env bash
set -u
echo "=== checkedAt $(date -Iseconds) ==="
echo '=== h5 local health ==='
curl -sS -m 5 -i http://127.0.0.1:8787/__health | head -c 1200; echo
curl -sS -m 5 -o /dev/null -w 'root_http=%{http_code}\n' http://127.0.0.1:8787/
echo '=== nginx active config ==='
grep -nE 'server_name|listen |proxy_pass|access_log|error_log|include |location ' /etc/nginx/sites-enabled/h5-mobile || true
echo '=== nginx logs presence ==='
ls -lh /var/log/nginx/h5-mobile.access.log /var/log/nginx/h5-mobile.error.log 2>&1 || true
echo '=== access log path method summary ==='
awk '{print $6, $7}' /var/log/nginx/h5-mobile.access.log 2>/dev/null | sed -E 's/(\?.*)$/?[query]/' | sort | uniq -c | sort -nr | head -30 || true
echo '=== access log tail sanitized ==='
tail -n 15 /var/log/nginx/h5-mobile.access.log 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g' || true
echo '=== nginx error tail ==='
tail -n 15 /var/log/nginx/h5-mobile.error.log 2>/dev/null || true
echo '=== worker auth/session code references ==='
grep -nE 'Authorization|Bearer |verifySession|verifyToken|requireAuth|auth/login|JWT|jwt|SESSION_SECRET|HMAC|hmac' /opt/h5-mobile/worker/deploy.js 2>/dev/null | head -45 || true
echo '=== wrangler key names only ==='
for f in /opt/h5-mobile/worker/wrangler.toml /opt/h5-mobile/wrangler.toml; do
  if [ -f "$f" ]; then
    echo "file=$f"
    awk 'BEGIN{insec=0} /^\[/{print "SECTION:" $0} /^[A-Za-z0-9_]+[[:space:]]*=/ {line=$0; sub(/=.*/,"",line); gsub(/[[:space:]]/,"",line); print "KEY:" line}' "$f" | sort -u
  else
    echo "missing=$f"
  fi
done
echo '=== env file metadata only ==='
stat -c '%A %U:%G %s %n' /etc/h5-mobile/h5-mobile.env 2>&1 || true
echo '=== readonly-api code summary ==='
wc -l -c /opt/hse-readonly-api/server.js 2>/dev/null || true
grep -nE 'createServer|listen\(|PORT|HOST|readFile|hazard|pg|postgres|feishu|Authorization' /opt/hse-readonly-api/server.js 2>/dev/null | head -30 || true
echo '=== done ==='
