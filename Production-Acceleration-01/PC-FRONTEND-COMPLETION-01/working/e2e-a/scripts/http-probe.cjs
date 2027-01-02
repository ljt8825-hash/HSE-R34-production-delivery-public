'use strict';
const BASE = 'http://127.0.0.1:5800';
async function login() {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'pcfe20270102a_admin', password: '[REDACTED_LOCAL_TEST_PASSWORD]' }) });
  const j = await r.json();
  return j.data.token;
}
(async () => {
  const token = await login();
  const tests = [
    ['GET', '/api/hazards?page=1&pageSize=5'],
    ['GET', '/api/hazards/stats'],
  ];
  for (const [m, p] of tests) {
    const r = await fetch(BASE + p, { headers: { Authorization: `Bearer ${token}` } });
    console.log(m, p, r.status, 'limit=', r.headers.get('x-ratelimit-limit'), 'remaining=', r.headers.get('x-ratelimit-remaining'), 'reset=', r.headers.get('x-ratelimit-reset'));
  }
  // bypass endpoints (literal old top-level + hse/employee variants)
  const bypass = [
    ['POST', '/api/inspection-records', { task_id: 1, employee_id: 1, inspection_time: '2027-01-02', item_name: 'x', result: 'fail', is_hazard_detected: true }],
    ['POST', '/api/hazard-records/from-inspection', { record_id: 1, hazard_level: '一般', description: 'x', responsible_id: 1, deadline_date: '2027-01-09' }],
    ['POST', '/api/hse/employee/inspection-records', { task_id: 1, employee_id: 1, inspection_time: '2027-01-02', item_name: 'x', result: 'fail', is_hazard_detected: true }],
    ['POST', '/api/hse/employee/hazard-records/from-inspection', { record_id: 1, hazard_level: '一般', description: 'x', responsible_id: 1, deadline_date: '2027-01-09' }],
  ];
  for (const [m, p, body] of bypass) {
    const r = await fetch(BASE + p, { method: m, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const t = await r.text();
    console.log(m, p, '=>', r.status, t.slice(0, 200));
  }
})().catch((e) => console.error(e));
