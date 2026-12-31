set -u
echo "=== checkedAt=$(date -Is) ==="
echo "=== systemd show h5-mobile ==="
systemctl show h5-mobile -p Id,Description,FragmentPath,ActiveState,SubState,MainPID,ExecMainStartTimestamp,User,Group,WorkingDirectory,ExecStart,EnvironmentFiles,Restart,RestartUSec 2>&1
echo "=== systemd show hse-readonly-api ==="
systemctl show hse-readonly-api -p Id,Description,FragmentPath,ActiveState,SubState,MainPID,ExecMainStartTimestamp,User,Group,WorkingDirectory,ExecStart,EnvironmentFiles,Restart 2>&1
echo "=== /opt/h5-mobile top ==="
find /opt/h5-mobile -maxdepth 2 -mindepth 1 -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort | head -120
echo "=== /opt/h5-mobile/node files ==="
find /opt/h5-mobile/node -maxdepth 2 -mindepth 1 -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort | head -120
echo "=== /opt/h5-mobile/node package.json ==="
if [ -f /opt/h5-mobile/node/package.json ]; then cat /opt/h5-mobile/node/package.json; else echo NO_PACKAGE_JSON; fi
echo "=== /opt/h5-mobile/worker top ==="
find /opt/h5-mobile/worker -maxdepth 2 -mindepth 1 -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort | head -100
echo "=== /opt/hse-candidate top ==="
find /opt/hse-candidate -maxdepth 4 -mindepth 1 -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort | head -120
echo "=== hse-readonly git ==="
git -c safe.directory=/opt/hse-readonly -C /opt/hse-readonly rev-parse HEAD 2>&1
git -c safe.directory=/opt/hse-readonly -C /opt/hse-readonly log -1 --format='%H %T %P %cI %s' 2>&1
git -c safe.directory=/opt/hse-readonly -C /opt/hse-readonly remote -v 2>&1
git -c safe.directory=/opt/hse-readonly -C /opt/hse-readonly status --short 2>&1 | head -20
echo "=== hse-candidate git candidates ==="
for d in /opt/hse-candidate /opt/hse-candidate/releases/* /opt/h5-mobile /opt/h5-mobile/node; do
  if [ -d "$d/.git" ]; then echo "GIT_DIR=$d"; git -c safe.directory='*' -C "$d" rev-parse HEAD 2>&1; git -c safe.directory='*' -C "$d" log -1 --format='%H %T %P %cI %s' 2>&1; git -c safe.directory='*' -C "$d" remote -v 2>&1; fi
done
echo "=== hse-candidate release files ==="
find /opt/hse-candidate/releases -maxdepth 2 -type f -printf '%s %TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort | head -80
echo "=== nginx enabled ==="
ls -la /etc/nginx/sites-enabled /etc/nginx/conf.d 2>&1
echo "=== nginx config filtered ==="
nginx -T 2>&1 | grep -E '^\s*(server_name|listen|location|proxy_pass|root|alias|access_log|error_log|upstream|return|deny|allow|proxy_set_header|try_files|index|# configuration file)' | head -200
echo "=== nginx logs files ==="
find /var/log/nginx -maxdepth 1 -type f -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort
echo "=== h5-mobile journal tail sanitized ==="
journalctl -u h5-mobile -n 60 --no-pager 2>&1 | grep -viE 'password|passwd|secret|token|authorization|api[_-]?key|postgres(ql)?://|bearer|credential' | tail -60
echo "=== readonly-api journal tail sanitized ==="
journalctl -u hse-readonly-api -n 30 --no-pager 2>&1 | grep -viE 'password|passwd|secret|token|authorization|api[_-]?key|postgres(ql)?://|bearer|credential' | tail -30
echo "=== local health probes ==="
for u in http://127.0.0.1:8787/ http://127.0.0.1:8787/health http://127.0.0.1:8787/api/health http://127.0.0.1:8790/ http://127.0.0.1:8790/health; do
  code=$(curl -sS -m 5 -o /dev/null -w '%{http_code} %{content_type} %{time_total}' "$u" 2>&1 || true); echo "$u => $code";
done
echo "=== h5-mobile/node source keyword hits ==="
for f in /opt/h5-mobile/node/server.mjs /opt/h5-mobile/node/package.json; do
  if [ -f "$f" ]; then
    echo "FILE=$f bytes=$(stat -c %s "$f") sha256=$(sha256sum "$f" | cut -d' ' -f1)";
    grep -nE 'listen\(|createServer|pg|postgres|redis|open\.feishu\.cn|bitable|createRecord|updateRecord|outbox|Bearer|JWT|express|/api/|health|DB_HOST|DATABASE_URL|PGPASSWORD|process\.env' "$f" 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g; s/(postgres(ql)?:\/\/)[^ ]+/\1[REDACTED]/g' | head -80;
  fi
done
echo "=== h5-mobile env file names only ==="
find /opt/h5-mobile -maxdepth 2 -type f \( -name '.env*' -o -name '*.env' \) -printf '%M %u %g %s %p\n' 2>/dev/null
echo "=== systemd env file names only ==="
systemctl show h5-mobile hse-readonly-api -p EnvironmentFiles 2>&1
