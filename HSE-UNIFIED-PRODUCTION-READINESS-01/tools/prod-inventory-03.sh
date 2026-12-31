set -u
echo "=== checkedAt=$(date -Is) ==="
echo "=== h5-mobile unit file ==="
systemctl cat h5-mobile.service 2>&1 | sed -E 's/((PASSWORD|SECRET|TOKEN|KEY)[A-Za-z0-9_]*[[:space:]]*=).*/\1[REDACTED]/Ig'
echo "=== hse-readonly-api unit file ==="
systemctl cat hse-readonly-api.service 2>&1
echo "=== nginx site config ==="
cat /etc/nginx/sites-enabled/h5-mobile 2>&1
echo "=== nginx conf.d ==="
cat /etc/nginx/conf.d/hse-code-logformat.conf 2>&1
echo "=== /etc/h5-mobile/env permissions and key names ==="
if [ -e /etc/h5-mobile/h5-mobile.env ]; then stat -c '%A %U %G %s %y %n' /etc/h5-mobile/h5-mobile.env; if [ -r /etc/h5-mobile/h5-mobile.env ]; then sed -E 's/^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)=.*/\1=<REDACTED>/' /etc/h5-mobile/h5-mobile.env | grep -E '^[A-Za-z_]' | sort; else echo 'ENV_FILE_NOT_READABLE_BY_UBUNTU'; fi; else echo 'ENV_FILE_ABSENT'; fi
echo "=== node22 dir ==="
ls -ld /opt/hse-node22 /opt/hse-node22/bin 2>&1
if [ -x /opt/hse-node22/bin/node ]; then echo "node22_bin=$(/opt/hse-node22/bin/node -v)"; else echo node22_bin=NOT_EXECUTABLE; fi
echo "=== server.mjs routing lines ==="
sed -n '1,45p;300,365p' /opt/h5-mobile/node/server.mjs 2>&1 | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g; s/(postgres(ql)?:\/\/)[^ ]+/\1[REDACTED]/g'
echo "=== frontend config.js sanitized ==="
sed -E 's/((token|secret|key|password)[^:=]*[:=][[:space:]]*)[^,;]+/\1[REDACTED]/Ig' /opt/h5-mobile/frontend/config.js 2>&1 | head -80
echo "=== production worker keyword summary ==="
for kw in 'open.feishu.cn' 'bitable' 'createRecord' 'updateRecord' 'batchDelete' 'uploadMedia' 'ensureField' 'feishuAdapter' 'postgres' 'pg\\.' 'DATABASE_URL' 'DB_HOST' 'outbox' 'pg_sync_outbox' '/api/mobile/v1' 'node:fs' 'fsAdapter'; do
  c=$(grep -RInE "$kw" /opt/h5-mobile/worker --include='*.js' --include='*.mjs' 2>/dev/null | wc -l); echo "worker_hit[$kw]=$c";
done
echo "=== production worker files referencing adapter ==="
grep -RInE "require\(['\"].*feishuAdapter|from ['\"].*feishuAdapter" /opt/h5-mobile/worker --include='*.js' --include='*.mjs' 2>/dev/null | head -30
echo "=== production worker routes/write sample sanitized ==="
grep -nE "pathname ?=== ?['\"]/api/|createRecords\(|updateRecord\(|batchDelete\(|uploadMedia\(|ensureField\(" /opt/h5-mobile/worker/index.js /opt/h5-mobile/worker/deploy.js /opt/h5-mobile/worker/training.js 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g' | head -80
echo "=== production frontend login/auth hints ==="
grep -RInE "localStorage|sessionStorage|token|password|openid|/api/mobile|/api/" /opt/h5-mobile/frontend/app.js /opt/h5-mobile/frontend/login.html /opt/h5-mobile/frontend/config.js 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g; s/(token|password)([^,;<]*[:=][[:space:]]*)[^,;<"}]+/\1\2[REDACTED]/Ig' | head -60
echo "=== staging candidate release metadata ==="
for d in /opt/hse-candidate/releases/*; do
  echo "RELEASE=$d";
  for f in "$d/release.json" "$d/meta.json" "$d/.release.json" "$d/server/package.json"; do if [ -f "$f" ]; then echo "FILE=$f"; head -c 1000 "$f"; echo; fi; done;
  find "$d/server/db/migrations" -maxdepth 1 -type f -printf '%f\n' 2>/dev/null | sort | tail -20;
done
echo "=== running symlink/current selection ==="
find /opt/hse-candidate -maxdepth 1 -mindepth 1 -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p -> %l\n' 2>/dev/null | sort
echo "=== hse-readonly-api server.js summary ==="
grep -nE "listen\(|/health|auth|token|/api/|readFile|exec|spawn|git" /opt/hse-readonly-api/server.js 2>/dev/null | sed -E 's/((token|secret|password|key)[A-Za-z0-9_]*[[:space:]]*[:=][[:space:]]*)['\"][^'\"]+['\"]/\1["REDACTED"]/Ig' | head -60
echo "=== nginx error log tail sanitized ==="
tail -80 /var/log/nginx/h5-mobile.error.log 2>/dev/null | grep -viE 'token|password|secret|authorization|bearer|key=' | tail -40
echo "=== recent access endpoint aggregate (no client IP/query) ==="
if [ -r /var/log/nginx/h5-mobile.access.log ]; then awk '{print $7,$9}' /var/log/nginx/h5-mobile.access.log 2>/dev/null | sed 's/?[^ ]*//' | sort | uniq -c | sort -nr | head -40; else echo ACCESS_LOG_NOT_READABLE; fi
