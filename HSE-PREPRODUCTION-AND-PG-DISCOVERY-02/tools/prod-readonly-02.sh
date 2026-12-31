#!/usr/bin/env bash
# Read-only production reconciliation and PostgreSQL discovery.
# MUST NOT print any secret value, token, password, or full connection string.
set -u
echo "=== checkedAt=$(date -Iseconds) ==="
echo "=== identity ==="
hostname -s
id -un
echo "=== sudo availability (no password prompt) ==="
if sudo -n true 2>/dev/null; then echo "sudo_nopasswd=yes"; else echo "sudo_nopasswd=no"; fi
echo "=== os/kernel ==="
uname -a
grep -E '^(PRETTY_NAME|VERSION_ID)=' /etc/os-release
echo "=== systemd env references (keys only) ==="
systemctl cat h5-mobile.service 2>&1 | grep -E 'EnvironmentFile=|Environment=' | sed -E 's/(Environment=).*/\1[REDACTED]/'
systemctl cat hse-readonly-api.service 2>&1 | grep -E 'EnvironmentFile=|Environment=' | sed -E 's/(Environment=).*/\1[REDACTED]/'
echo "=== h5-mobile env metadata and key names only ==="
if [ -e /etc/h5-mobile/h5-mobile.env ]; then
  stat -c '%A %U:%G %s %y %n' /etc/h5-mobile/h5-mobile.env
  if [ -r /etc/h5-mobile/h5-mobile.env ]; then
    awk -F= '/^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=/{line=$1; gsub(/^[[:space:]]*(export[[:space:]]+)?/,"",line); print line"=<REDACTED>"}' /etc/h5-mobile/h5-mobile.env | sort
  elif sudo -n test -r /etc/h5-mobile/h5-mobile.env 2>/dev/null; then
    echo "env_read_via=sudo_nopasswd"
    sudo -n awk -F= '/^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=/{line=$1; gsub(/^[[:space:]]*(export[[:space:]]+)?/,"",line); print line"=<REDACTED>"}' /etc/h5-mobile/h5-mobile.env | sort
  else
    echo "ENV_FILE_NOT_READABLE_BY_UBUNTU_AND_NO_NOPASSWD_SUDO"
  fi
else
  echo "ENV_FILE_ABSENT"
fi
echo "=== deployment config key names (no values) ==="
grep -RhoE '(DATABASE_URL|DB_HOST|DB_PORT|DB_NAME|DB_USER|PGHOST|PGPORT|PGDATABASE|PGUSER|POSTGRES_URL|POSTGRES_HOST|MYSQL_HOST|REDIS_URL|TENCENTCLOUD_SECRET_ID|TENCENTCLOUD_SECRET_KEY)' /opt/h5-mobile /opt/hse-candidate /opt/hse-readonly 2>/dev/null | sort -u
echo "=== env/config filenames only under /opt ==="
find /opt/h5-mobile /opt/hse-candidate /opt/hse-readonly -maxdepth 5 -type f \( -name '.env' -o -name '.env.*' -o -name '*config*.json' -o -name '*config*.yaml' -o -name '*config*.yml' -o -name 'wrangler.toml' \) -printf '%M %u:%g %s %p\n' 2>/dev/null | head -80
echo "=== listening sockets ==="
ss -ltnp 2>/dev/null | grep -E ':(5432|5433|3306|6379|8787|8790|80|443)\b' || true
echo "=== postgres binaries/processes ==="
for x in psql postgres pg_ctl pg_dump tccli; do c=$(command -v "$x" 2>/dev/null || true); echo "$x=${c:-MISSING}"; done
pgrep -a -f 'postgres|postmaster' 2>/dev/null || echo 'postgres_process=NONE'
echo "=== tencent cloud metadata (non-secret) ==="
for k in instance-id region zone; do echo -n "$k="; curl -sS -m 2 "http://metadata.tencentyun.com/latest/meta-data/$k" 2>/dev/null || true; echo; done
echo "=== cloud credential file presence only ==="
for f in /home/ubuntu/.tccli /home/ubuntu/.tencentcloud /root/.tccli /root/.tencentcloud; do if sudo -n test -e "$f" 2>/dev/null; then echo "$f=EXISTS"; elif [ -e "$f" ]; then echo "$f=EXISTS"; else echo "$f=ABSENT_OR_NOT_TESTABLE"; fi; done
echo "=== network routes ==="
ip -brief addr 2>/dev/null
ip route 2>/dev/null
echo "=== h5 server mjs imports/routes ==="
grep -nE "worker/deploy|server.mjs|/__health|/api/mobile|createServer|listen\(" /opt/h5-mobile/node/server.mjs 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g' | head -50
echo "=== h5 worker adapter import sample ==="
grep -RInE "require\(['\"].*feishuAdapter|from ['\"].*feishuAdapter|import .*feishuAdapter" /opt/h5-mobile/worker --include='*.js' --include='*.mjs' 2>/dev/null | head -20
echo "=== readonly api server summary ==="
wc -l -c /opt/hse-readonly-api/server.js 2>/dev/null
grep -nE "listen\(|/health|/api/|auth|exec|spawn|readFile" /opt/hse-readonly-api/server.js 2>/dev/null | head -50
echo "=== done ==="
