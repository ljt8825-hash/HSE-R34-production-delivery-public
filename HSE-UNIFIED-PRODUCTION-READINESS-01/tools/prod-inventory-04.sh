echo "=== checkedAt=$(date -Is) ==="
echo "=== production worker keyword summary ==="
for kw in 'open\.feishu\.cn' 'bitable' 'createRecord' 'updateRecord' 'batchDelete' 'uploadMedia' 'ensureField' 'feishuAdapter' 'postgres' 'DATABASE_URL' 'DB_HOST' 'outbox' 'pg_sync_outbox' '/api/mobile/v1'; do
  c=$(grep -RInE "$kw" /opt/h5-mobile/worker --include='*.js' --include='*.mjs' 2>/dev/null | wc -l); echo "worker_hit[$kw]=$c";
done
echo "=== production worker adapter references ==="
grep -RInE "feishuAdapter" /opt/h5-mobile/worker --include='*.js' --include='*.mjs' 2>/dev/null | head -30
echo "=== production worker write/route samples ==="
grep -nE "pathname ?=== ?['\"]/api/|createRecords\(|updateRecord\(|batchDelete\(|uploadMedia\(|ensureField\(" /opt/h5-mobile/worker/index.js 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g' | head -60
echo "=== deploy.js write samples ==="
grep -nE "createRecords\(|updateRecord\(|batchDelete\(|uploadMedia\(|ensureField\(|feishuAdapter" /opt/h5-mobile/worker/deploy.js 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g' | head -40
echo "=== frontend auth/api hints ==="
grep -RInE "localStorage|sessionStorage|/api/mobile|/api/|password|token" /opt/h5-mobile/frontend/app.js /opt/h5-mobile/frontend/login.html 2>/dev/null | sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1[REDACTED]/g; s/(token|password)([^,;<]*[:=][[:space:]]*)[^,;<"}]+/\1\2[REDACTED]/Ig' | head -50
echo "=== staging release metadata ==="
for d in /opt/hse-candidate/releases/*; do
  echo "RELEASE=$d";
  for f in "$d/release.json" "$d/meta.json" "$d/.release.json"; do if [ -f "$f" ]; then echo "FILE=$f"; head -c 400 "$f"; echo; fi; done;
  if [ -f "$d/server/package.json" ]; then echo -n "server_pkg="; tr -d '\n' < "$d/server/package.json" | head -c 220; echo; fi;
  echo -n "migrations_tail="; find "$d/server/db/migrations" -maxdepth 1 -type f -name '*.sql' -printf '%f ' 2>/dev/null | tr ' ' '\n' | sort | tail -8 | tr '\n' ','; echo;
done
echo "=== hse-candidate top ==="
find /opt/hse-candidate -maxdepth 1 -mindepth 1 -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p -> %l\n' 2>/dev/null | sort
echo "=== readonly api server summary ==="
grep -nE "listen\(|/health|/api/|auth|token|exec|spawn|/opt/hse-readonly|\\.git|readFile" /opt/hse-readonly-api/server.js 2>/dev/null | sed -E 's/((token|secret|password|key)[A-Za-z0-9_]*[[:space:]]*[:=][[:space:]]*)['\"][^'\"]+['\"]/\1["REDACTED"]/Ig' | head -50
echo "=== health ==="
for u in http://127.0.0.1:8787/__health http://127.0.0.1:8787/health http://127.0.0.1:8790/health; do code=$(curl -sS -m 5 -o /tmp/acc-probe.out -w '%{http_code}' "$u" 2>&1 || true); body=$(head -c 240 /tmp/acc-probe.out 2>/dev/null | tr '\n' ' '); echo "$u code=$code body=$body"; done
rm -f /tmp/acc-probe.out
echo "=== nginx error tail ==="
tail -50 /var/log/nginx/h5-mobile.error.log 2>/dev/null | grep -viE 'token|password|secret|authorization|bearer|key=' | tail -25
echo "=== access aggregate ==="
if [ -r /var/log/nginx/h5-mobile.access.log ]; then awk '{print $7, $9}' /var/log/nginx/h5-mobile.access.log 2>/dev/null | sed 's/?[^ ]*//' | sort | uniq -c | sort -nr | head -35; else echo ACCESS_LOG_NOT_READABLE; fi
echo "=== h5 backup dirs ==="
find /opt/h5-mobile -maxdepth 1 -type d -name '_backup*' -printf '%p %TY-%Tm-%Td %TH:%TM\n'
