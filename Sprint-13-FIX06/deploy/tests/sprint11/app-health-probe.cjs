#!/usr/bin/env node
/**
 * Sprint-11 WP-E 发布门禁 — 隔离 Express 健康探测（只读 HTTP，不执行业务写操作）
 *
 * 用法：
 *   node deploy/tests/sprint11/app-health-probe.cjs --base http://127.0.0.1:15814 --timeout-ms 30000 --out health.json
 *
 * 探测：
 *   GET /api/health  → 记录 HTTP 状态码与响应体；
 *   退出码：200/3xx → 0；503/4xx/网络错误 → 1；参数错误 → 2。
 */
'use strict';

const fs = require('fs');
const path = require('path');

async function main() {
  const args = process.argv.slice(2);
  const get = (k, dflt) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : dflt; };
  const base = String(get('--base', 'http://127.0.0.1:15814')).replace(/\/+$/, '');
  const timeoutMs = Number(get('--timeout-ms', '30000'));
  const outFile = get('--out', null);

  const started = Date.now();
  const result = { startedAt: new Date().toISOString(), base, checks: [] };
  let lastErr = null;

  for (let waited = 0; waited < timeoutMs; waited += 2000) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`${base}/api/health`, { signal: ctrl.signal });
      clearTimeout(t);
      let body = null;
      const text = await res.text();
      try { body = JSON.parse(text); } catch { body = text.slice(0, 300); }
      const record = { at: new Date().toISOString(), httpStatus: res.status, body };
      result.checks.push(record);
      if (res.ok) {
        result.ok = true;
        result.elapsedMs = Date.now() - started;
        if (outFile) { fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true }); fs.writeFileSync(path.resolve(outFile), JSON.stringify(result, null, 2)); }
        console.log(JSON.stringify({ ok: true, httpStatus: res.status, elapsedMs: result.elapsedMs }));
        return;
      }
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = String(err && err.message || err);
      result.checks.push({ at: new Date().toISOString(), error: lastErr });
    }
    await new Promise((r) => setTimeout(r, 2000));
  }

  result.ok = false;
  result.lastError = lastErr;
  result.elapsedMs = Date.now() - started;
  if (outFile) { fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true }); fs.writeFileSync(path.resolve(outFile), JSON.stringify(result, null, 2)); }
  console.log(JSON.stringify({ ok: false, lastError: lastErr, elapsedMs: result.elapsedMs }));
  process.exit(1);
}

main().catch((err) => { console.error(err.message || err); process.exit(2); });
