#!/usr/bin/env node
/**
 * Runtime smoke checker for HSE-DESKTOP-OVERALL-RUNNABLE-VERSION-01 (E line).
 *
 * Exercises the same proxy path the desktop UI uses: frontend origin -> /api ->
 * isolated dev backend. It logs in, then reads core module endpoints and writes
 * a JSON evidence file. It never writes business data.
 *
 * Usage:
 *   node tools/verify-overall-runtime.mjs [output-json]
 * Env:
 *   HSE_BASE_URL   default http://127.0.0.1:8085
 *   HSE_USERNAME   default admin
 *   HSE_PASSWORD   default REDACTED_ADMIN_DEFAULT  (dev-only account)
 */
import fs from 'node:fs';
import path from 'node:path';

const base = (process.env.HSE_BASE_URL || 'http://127.0.0.1:8085').replace(/\/$/, '');
const username = process.env.HSE_USERNAME || 'admin';
const password = process.env.HSE_PASSWORD || '';
if (!password) { console.error('HSE_PASSWORD is required'); process.exit(2); }
const output = process.argv[2] || 'runtime-smoke.json';

const endpoints = [
  ['health', '/api/health'],
  ['safety-overview', '/api/hse/safety-overview/summary'],
  ['hazards', '/api/hazards?limit=1'],
  ['hazard-stats', '/api/hazards/stats'],
  ['alerts', '/api/hse/alerts?limit=1'],
  ['special-inspection', '/api/hse/employee/special-inspection/overview'],
  ['training-records', '/api/training/records?pageSize=1'],
  ['exam-results', '/api/training-assessment/exam-results?pageSize=1'],
  ['accidents', '/api/accidents?limit=1'],
  ['risk-control', '/api/risk-control?pageSize=1'],
  ['risk-map', '/api/risk-control/map/points?pageSize=1'],
  ['grid-attribution', '/api/grid-attribution/pending?pageSize=1'],
  ['fire-equipment', '/api/site-mgmt/fire-equipment?pageSize=1'],
  ['notifications', '/api/hse/notifications?pageSize=1'],
  ['bi', '/api/hse/bi/overview'],
];

function summarize(json) {
  if (json == null) return null;
  if (Array.isArray(json)) return { kind: 'array', count: json.length };
  if (typeof json !== 'object') return { kind: typeof json };
  const keys = Object.keys(json);
  for (const k of ['items', 'rows', 'records', 'list', 'data']) {
    if (Array.isArray(json[k])) return { kind: 'object', arrayKey: k, count: json[k].length, keys: keys.slice(0, 12) };
  }
  return { kind: 'object', keys: keys.slice(0, 12) };
}

async function request(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text.slice(0, 200);
  }
  return { status: res.status, json };
}

const report = { base, username, checkedAt: new Date().toISOString(), login: null, endpoints: [], problems: [] };

try {
  const login = await request(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const token = login.json?.data?.token || login.json?.token || login.json?.data?.accessToken;
  report.login = { status: login.status, hasToken: Boolean(token), code: login.json?.code ?? null };
  if (!token) throw new Error(`login failed: ${JSON.stringify(login.json).slice(0, 300)}`);

  for (const [name, endpoint] of endpoints) {
    try {
      const res = await request(`${base}${endpoint}`, { headers: { Authorization: `Bearer ${token}` } });
      const item = {
        name,
        endpoint,
        httpStatus: res.status,
        businessCode: res.json?.code ?? null,
        summary: summarize(res.json?.data ?? res.json),
      };
      report.endpoints.push(item);
      if (res.status >= 500) report.problems.push(`${name}: HTTP ${res.status}`);
    } catch (error) {
      report.endpoints.push({ name, endpoint, error: error.message });
      report.problems.push(`${name}: ${error.message}`);
    }
  }
} catch (error) {
  report.problems.push(`fatal: ${error.message}`);
}

fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exit(report.problems.length ? 1 : 0);
