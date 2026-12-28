#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) 冒烟检查：
 * - /healthz 200 且 DB up（可带 expectRelease）；
 * - 固定只读端点 /api/readiness/summary 真实 PG 查询正常；
 * - 未认证访问受保护业务只读端点必须 401（权限未被绕过），未认证写方法绝不可 2xx；
 * - 若提供 --token，则携带真实 JWT 访问受保护业务只读端点必须 200 且返回真实 rows。
 * 全部请求经 assertSafePort 门禁（拒绝 5876 / <1024）。
 */

const { httpRequestJson, parseArgs, makeError } = require('./release-lib.cjs');
const { assertSafeUrl } = require('./healthcheck.cjs');

async function safeReq(opts) {
  try {
    return await httpRequestJson(opts);
  } catch (err) {
    return { statusCode: 0, json: null, errorCode: err.code || 'REQUEST_ERROR' };
  }
}

async function runSmoke(opts) {
  const baseUrl = String(opts.baseUrl || '').replace(/\/+$/, '');
  if (!baseUrl) throw makeError('BASE_URL_REQUIRED', '必须指定 --base-url');
  assertSafeUrl(`${baseUrl}/healthz`);

  const expectRelease = opts.expectRelease;
  const token = opts.token || '';
  const protectedPath = opts.protectedPath || '/api/hse/v1/patrol/records?page=1&pageSize=20';
  const checks = [];

  const health = await safeReq({ url: `${baseUrl}/healthz`, timeoutMs: 5000 });
  const hBody = health.json || {};
  let healthPass = health.statusCode === 200 && hBody.status === 'ok' && hBody.database === 'up';
  if (healthPass && expectRelease && hBody.version !== expectRelease && hBody.releaseId !== expectRelease) healthPass = false;
  checks.push({
    name: 'healthz-200-db-up',
    pass: healthPass,
    statusCode: health.statusCode,
    detail: { status: hBody.status, database: hBody.database, version: hBody.version, releaseId: hBody.releaseId },
  });

  const summary = await safeReq({ url: `${baseUrl}/api/readiness/summary`, timeoutMs: 5000 });
  const sBody = summary.json || {};
  const summaryPass = summary.statusCode === 200 && sBody.status === 'ok' && Boolean(sBody.counts) &&
    typeof sBody.counts.patrol_count === 'number';
  checks.push({
    name: 'readonly-db-query-endpoint',
    pass: summaryPass,
    statusCode: summary.statusCode,
    detail: { version: sBody.version, counts: sBody.counts || null },
  });

  const unauth = await safeReq({ url: `${baseUrl}${protectedPath}`, method: 'GET', timeoutMs: 5000 });
  checks.push({
    name: 'unauth-protected-must-401',
    pass: unauth.statusCode === 401,
    statusCode: unauth.statusCode,
    detail: { expected: 401, actual: unauth.statusCode },
  });

  const writeAttempt = await safeReq({
    url: `${baseUrl}${protectedPath}`, method: 'POST', body: { probe: 'smoke-noop' }, timeoutMs: 5000,
  });
  const writePass = writeAttempt.statusCode >= 400 && writeAttempt.statusCode < 500;
  checks.push({
    name: 'unauth-write-not-allowed',
    pass: writePass,
    statusCode: writeAttempt.statusCode,
    detail: { note: '写方法不得返回 2xx；未认证应为 401' },
  });

  if (token) {
    const authed = await safeReq({
      url: `${baseUrl}${protectedPath}`,
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: 8000,
    });
    const body = authed.json || {};
    const rows = body && body.data && Array.isArray(body.data.rows) ? body.data.rows : null;
    const authPass = authed.statusCode === 200 && body.ok === true && rows !== null;
    checks.push({
      name: 'authenticated-readonly-business-query',
      pass: authPass,
      statusCode: authed.statusCode,
      detail: { rowCount: rows ? rows.length : null, source: body.data ? body.data.source : undefined },
    });
  }

  const failed = checks.filter((c) => !c.pass).length;
  const passed = checks.length - failed;
  return {
    ok: failed === 0,
    baseUrl,
    passed,
    failed,
    total: checks.length,
    checks,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { booleans: ['help'] });
  if (args.help) {
    console.log('Usage: node smoke-test.cjs --base-url http://127.0.0.1:<port> [--token <jwt>] [--expect-release <version>] [--protected-path <path>]');
    return;
  }
  const res = await runSmoke({
    baseUrl: args.baseUrl,
    token: args.token,
    expectRelease: args.expectRelease,
    protectedPath: args.protectedPath,
  });
  for (const c of res.checks) {
    console.error(`${c.pass ? 'PASS' : 'FAIL'} ${c.name} (http=${c.statusCode})`);
  }
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`FAIL smoke-test 门禁/参数错误: ${err.code || 'ERROR'}`);
    console.log(JSON.stringify({ ok: false, code: err.code || 'ERROR', error: err.message }));
    process.exitCode = 1;
  });
}

module.exports = { runSmoke };
