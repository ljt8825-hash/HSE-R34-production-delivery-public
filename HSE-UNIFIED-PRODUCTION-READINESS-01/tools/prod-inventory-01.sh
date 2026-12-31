set -u
echo "=== checkedAt=$(date -Is) ==="
echo "=== hostname/id ==="
hostname; id
echo "=== os ==="
uname -a
grep -E '^(PRETTY_NAME|VERSION_ID|ID)=' /etc/os-release 2>/dev/null
echo "=== cpu/mem/disk ==="
nproc 2>/dev/null
lscpu 2>/dev/null | grep -E '^(Model name|Architecture|CPU\(s\)|Thread|Core|Socket)' | head -8
free -h
df -hT | grep -vE 'tmpfs|overlay'
echo "=== versions ==="
echo "node=$(node -v 2>&1)"
echo "npm=$(npm -v 2>&1)"
echo "git=$(git --version 2>&1)"
echo "python=$(python3 --version 2>&1)"
echo "psql=$(command -v psql || echo NOT_FOUND)"
echo "postgres=$(command -v postgres || echo NOT_FOUND)"
echo "pg_dump=$(command -v pg_dump || echo NOT_FOUND)"
echo "pm2=$(command -v pm2 || echo NOT_FOUND)"
echo "nginx=$(nginx -v 2>&1)"
echo "=== services matching ==="
systemctl list-units --type=service --all --no-pager 2>&1 | grep -Ei 'hse|h5|nginx|node|postgres|worker|outbox|miniprogram|pm2|express' || true
echo "=== running services ==="
systemctl list-units --type=service --state=running --no-pager 2>&1 | head -80
echo "=== processes matching ==="
ps -eo pid,ppid,user,lstart,etime,args --width 400 2>/dev/null | grep -Ei 'node|hse|h5|nginx|worker|outbox|pm2|postgres|python' | grep -v grep || true
echo "=== listening ports ==="
ss -ltnp 2>&1 | head -80
echo "=== /opt inventory ==="
find /opt -maxdepth 2 -mindepth 1 -printf '%M %u %g %s %TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort | head -150
