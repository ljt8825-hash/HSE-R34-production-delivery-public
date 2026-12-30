#!/usr/bin/env node
/**
 * WP-F fix01 — 隔离 Express 只读链路探针（GET，不执行业务写操作）
 *
 * 用法:
 *   node endpoint-probe.cjs --worktree <wt> --base http://127.0.0.1:15844 \
 *     --secret <isolated-jwt-secret> --user-id 1 --username admin --role admin \
 *     --out <evidence.json>
 *
 * 探测:
 *   1) GET /api/health（匿名开放）；
 *   2) 无令牌访问受保护端点 → 期望 401（认证门禁生效）；
 *   3) 用隔离合成密钥签发 access token（库内启用用户）后，GET 只读端点，记录状态码与响应片段。
 * 退出码: 健康 200 且受保护端点 401 门禁生效 → 0；否则 1；参数/运行错误 → 2。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const get = (k, dflt) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : dflt; };
const worktree = get('--worktree', process.cwd());
const base = String(get('--base', 'http://127.0.0.1:15844')).replace(/\/+$/, '');
const secret = get('--secret', '');
const userId = Number(get('--user-id', '1'));
const username = get('--username', 'admin');
const role = get('--role', 'admin');
const outFile = get('--out', null);

const jwt = require(path.join(worktree, 'server', 'node_modules', 'jsonwebtoken'));

const token = jwt.sign(
  { id: userId, username, role, realName: username, type: 'access' },
  secret,
  { expiresIn: '12h', jwtid: require('crypto').randomUUID(), header: { alg: 'HS256' } }
);

const READ_ONLY = [
  '/api/hazards',
  '/api/core/users',
  '/api/personnel',
  '/api/vehicles',
  '/api/regulations',
];

const result = { startedAt: new Date().toISOString(), base, token, health: null, noAuth: [], authed: [] };

async function getJson(url, auth) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  const headers = auth ? { Authorization: `Bearer ${auth}` } : {};
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = text.slice(0, 200); }
    return { status: res.status, body };
  } catch (err) {
    return { status: null, error: String(err && err.message || err) };
  } finally { clearTimeout(t); }
}

function snippet(body) {
  if (body == null) return null;
  if (typeof body === 'string') return body.slice(0, 160);
  const b = body;
  const rows = Array.isArray(b.data) ? b.data.length : Array.isArray(b.data && b.data.list) ? b.data.list.length : null;
  return {
    code: b.code, success: b.success, message: b.message,
    rowCount: rows,
    keys: b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? Object.keys(b.data).slice(0, 12) : undefined,
  };
}

async function main() {
  // 1) 健康（匿名）
  const health = await getJson(`${base}/api/health`, null);
  result.health = { status: health.status, body: health.body };

  // 2) 无令牌 → 受保护端点期望 401
  for (const ep of READ_ONLY.slice(0, 2)) {
    const r = await getJson(`${base}${ep}`, null);
    result.noAuth.push({ ep, status: r.status, expect: 401, snippet: snippet(r.body) });
  }

  // 3) 带令牌只读 GET
  for (const ep of READ_ONLY) {
    const r = await getJson(`${base}${ep}`, token);
    result.authed.push({ ep, status: r.status, snippet: snippet(r.body) });
  }

  result.finishedAt = new Date().toISOString();
  const healthOk = health.status === 200 && health.body && health.body.data && health.body.data.status === 'ok';
  const noAuthOk = result.noAuth.every((x) => x.status === 401);
  const authedOk = result.authed.every((x) => x.status === 200);
  result.ok = healthOk && noAuthOk && authedOk;
  result.summary = { healthOk, noAuthOk, authedOk };

  if (outFile) {
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(path.resolve(outFile), JSON.stringify(result, null, 2));
  }
  console.log(JSON.stringify({ ok: result.ok, summary: result.summary, outFile }));
  process.exit(result.ok ? 0 : 1);
}

main().catch((err) => { console.error('[endpoint-probe][fatal]', err.message || err); process.exit(2); });
