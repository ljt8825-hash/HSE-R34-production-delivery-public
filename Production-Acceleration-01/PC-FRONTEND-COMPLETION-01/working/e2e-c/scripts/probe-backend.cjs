/**
 * e2e-c 缺口核验：后端接口探测（任务/待办/报表/导出）。
 * 真实登录取 Bearer token → 对候选后端接口 GET 探测，记录 HTTP status 与响应结构摘要。
 * 只读探测，不写入业务数据。
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const API = 'http://127.0.0.1:5800';
const USER = process.env.PCFE_USER || 'pcfe20270102a_admin';
const PASS = process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]';
const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/backend-probe.json';

const probes = [
  { group: 'todos', method: 'GET', url: '/api/hse/todos?cadence=daily' },
  { group: 'todos', method: 'GET', url: '/api/hse/todos?cadence=weekly' },
  { group: 'todos', method: 'GET', url: '/api/hse/todos?cadence=monthly' },
  { group: 'todos', method: 'GET', url: '/api/hse/todos/plans' },
  { group: 'todos', method: 'GET', url: '/api/hse/todos/export' },
  { group: 'tasks', method: 'GET', url: '/api/hse/tasks' },
  { group: 'tasks', method: 'GET', url: '/api/hse/tasks/pending' },
  { group: 'tasks', method: 'GET', url: '/api/hse/tasks/overdue' },
  { group: 'tasks', method: 'GET', url: '/api/hse/tasks/stats/overview' },
  { group: 'tasks', method: 'GET', url: '/api/hse/tasks/stats/ranking' },
  { group: 'tasks', method: 'GET', url: '/api/hse/tasks/inspection' },
  { group: 'reports', method: 'GET', url: '/api/hse/report/v2/list?page=1&pageSize=20' },
  { group: 'reports', method: 'GET', url: '/api/hse/report/v2/templates' },
  { group: 'reports', method: 'GET', url: '/api/hse/report/history' },
  { group: 'reports', method: 'GET', url: '/api/hse/reports' },
  { group: 'reports', method: 'GET', url: '/api/hse/report/v2/self-assessment/list' },
];

function shape(v, depth = 0) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return `array[${v.length}]` + (v.length ? `:${shape(v[0], depth + 1)}` : '');
  if (typeof v === 'object') {
    if (depth >= 2) return 'object';
    return Object.fromEntries(Object.entries(v).slice(0, 20).map(([k, val]) => [k, shape(val, depth + 1)]));
  }
  return typeof v;
}

(async () => {
  const loginRes = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  const loginBody = await loginRes.json();
  const token = loginBody?.data?.token || loginBody?.data?.accessToken;
  const result = { loginStatus: loginRes.status, loginOk: Boolean(token), role: loginBody?.data?.user?.role, probes: [] };
  if (!token) {
    result.loginError = JSON.stringify(loginBody).slice(0, 500);
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
    console.error('login failed', result.loginError);
    process.exit(2);
  }
  for (const p of probes) {
    const r = await fetch(`${API}${p.url}`, { headers: { Authorization: `Bearer ${token}` } });
    let body = null; let text = '';
    try { text = await r.text(); body = JSON.parse(text); } catch { body = text.slice(0, 300); }
    const entry = { group: p.group, method: p.method, url: p.url, status: r.status, contentType: r.headers.get('content-type'), bodyShape: shape(body), bodyPreview: typeof body === 'object' ? JSON.stringify(body).slice(0, 600) : String(body).slice(0, 600) };
    result.probes.push(entry);
    console.log(`${r.status} ${p.method} ${p.url}  ${entry.contentType || ''}`);
  }
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log('written', OUT);
})().catch((e) => { console.error(e); process.exit(1); });
