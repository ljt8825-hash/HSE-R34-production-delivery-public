// Sprint-13 WP-C Express 15832 冒烟：登录 → API 回读考核对象与扣分明细，与 DB 直读核对。
const BASE = 'http://127.0.0.1:15832';

async function main() {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'sprint13_admin', password: '[REDACTED_SYNTHETIC_TEST_VALUE]' }),
  });
  const loginBody = await login.json();
  console.log('login status:', login.status);
  const token = loginBody.data && (loginBody.data.accessToken || loginBody.data.token || (loginBody.data.user && loginBody.data.user.token));
  console.log('token present:', !!token);

  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const ded = await fetch(`${BASE}/api/hse/assessment-monthly/deductions?cycleId=1`, { headers });
  const dedBody = await ded.json();
  console.log('\ndeductions API status:', ded.status);
  const rows = (dedBody.data && (dedBody.data.rows || dedBody.data.list || dedBody.data.deductions)) || dedBody.data || [];
  console.log('deduction count via API:', Array.isArray(rows) ? rows.length : 'n/a');
  console.log(JSON.stringify(dedBody, null, 2).slice(0, 2000));

  const tgt = await fetch(`${BASE}/api/hse/assessment-monthly/cycles/1/targets`, { headers });
  const tgtBody = await tgt.json();
  console.log('\ntargets API status:', tgt.status);
  console.log(JSON.stringify(tgtBody, null, 2).slice(0, 1500));
}

main().catch((e) => { console.error('SMOKE_ERR', e.message); process.exit(1); });
