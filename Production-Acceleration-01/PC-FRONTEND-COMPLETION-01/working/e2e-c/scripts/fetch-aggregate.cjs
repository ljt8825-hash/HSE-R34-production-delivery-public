'use strict';
const fs = require('node:fs');
const API = 'http://127.0.0.1:5800';
const USER = process.env.PCFE_USER || 'pcfe20270102a_admin';
const PASS = process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]';
const urls = [
  '/api/hse/safety-overview/summary?year=2027',
  '/api/hse/leader-dashboard/centers',
  '/api/hse/assessment-analysis/overview',
  '/api/hse/assessment-analysis/goals',
  '/api/hse/accident-analysis/overview',
];
(async () => {
  const lr = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) });
  const lb = await lr.json(); const token = lb.data.token;
  const out = {};
  for (const u of urls) {
    const r = await fetch(`${API}${u}`, { headers: { Authorization: `Bearer ${token}` } });
    let body; try { body = await r.json(); } catch { body = await r.text(); }
    out[u] = { status: r.status, body: typeof body === 'object' ? JSON.stringify(body).slice(0, 1500) : String(body).slice(0, 1500) };
    console.log(r.status, u);
  }
  fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/aggregate-bodies.json', JSON.stringify(out, null, 2));
})().catch((e) => { console.error(e); process.exit(1); });
