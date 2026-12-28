#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) 健康检查库与 CLI。
 * - 轮询 HTTP 200 且响应 JSON status === 'ok'（且 database 非 down）；
 * - 传 expectRelease 时核对响应 version 或 releaseId 匹配，防止旧进程未退出被误判为新版本；
 * - URL 端口强制经过 assertSafePort（禁止 5876 与 <1024）；
 * - 库函数 waitForHealthy 超时/中止返回 false；CLI 超时退出码非 0。
 */

const { assertSafePort, httpRequestJson, parseArgs, sleep, makeError } = require('./release-lib.cjs');

function assertSafeUrl(url) {
  const u = new URL(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw makeError('UNSUPPORTED_PROTOCOL', `健康检查仅支持 http/https: ${u.protocol}`);
  }
  const port = u.port ? Number(u.port) : (u.protocol === 'https:' ? 443 : 80);
  assertSafePort(port);
  return u;
}

async function checkOnce(opts) {
  const { url, expectRelease, expectReleaseId, requestTimeoutMs = 3000 } = opts;
  assertSafeUrl(url);
  try {
    const res = await httpRequestJson({ url, method: 'GET', timeoutMs: requestTimeoutMs });
    const body = res.json && typeof res.json === 'object' ? res.json : {};
    if (res.statusCode !== 200) {
      return { ok: false, statusCode: res.statusCode, reason: 'HTTP_STATUS_NOT_200', body };
    }
    if (body.status !== 'ok' || body.database === 'down') {
      return { ok: false, statusCode: res.statusCode, reason: 'STATUS_NOT_OK', body };
    }
    if (expectRelease !== undefined && expectRelease !== null && expectRelease !== '') {
      if (body.version !== expectRelease && body.releaseId !== expectRelease) {
        return {
          ok: false, statusCode: res.statusCode, reason: 'RELEASE_MISMATCH',
          body: { status: body.status, version: body.version, releaseId: body.releaseId },
        };
      }
    }
    if (expectReleaseId !== undefined && expectReleaseId !== null && expectReleaseId !== '' && body.releaseId !== expectReleaseId) {
      return { ok: false, statusCode: res.statusCode, reason: 'RELEASE_ID_MISMATCH', body: { releaseId: body.releaseId } };
    }
    return {
      ok: true, statusCode: res.statusCode, reason: 'OK',
      body: { status: body.status, database: body.database, version: body.version, releaseId: body.releaseId },
    };
  } catch (err) {
    return { ok: false, statusCode: 0, reason: err.code || 'REQUEST_ERROR', error: String(err.message || err).slice(0, 200) };
  }
}

async function waitForHealthyDetailed(opts) {
  const {
    url,
    timeoutMs = 30000,
    intervalMs = 500,
    expectRelease,
    expectReleaseId,
    stabilityMs = 0,
    shouldAbort,
  } = opts;
  assertSafeUrl(url);
  const started = Date.now();
  const deadline = started + Math.max(1, Number(timeoutMs) || 30000);
  let attempts = 0;
  let last = { ok: false, reason: 'NOT_POLLED' };

  while (true) {
    if (shouldAbort && shouldAbort()) {
      return { ok: false, attempts, elapsedMs: Date.now() - started, last, aborted: true };
    }
    attempts += 1;
    last = await checkOnce({ url, expectRelease, expectReleaseId, requestTimeoutMs: Math.min(3000, Math.max(300, Math.floor(intervalMs * 4))) });
    if (last.ok) {
      if (stabilityMs > 0) {
        const observeMs = Math.min(stabilityMs, Math.max(0, deadline - Date.now()));
        await sleep(observeMs);
        if (shouldAbort && shouldAbort()) {
          return { ok: false, attempts, elapsedMs: Date.now() - started, last: { ...last, reason: 'ABORTED_DURING_STABILITY' }, aborted: true };
        }
        attempts += 1;
        const second = await checkOnce({ url, expectRelease, expectReleaseId });
        if (second.ok) {
          return { ok: true, attempts, elapsedMs: Date.now() - started, last: second, stabilityVerified: true };
        }
        last = second;
      } else {
        return { ok: true, attempts, elapsedMs: Date.now() - started, last, stabilityVerified: false };
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(Math.max(50, Number(intervalMs) || 300), remaining));
  }
  return { ok: false, attempts, elapsedMs: Date.now() - started, last };
}

async function waitForHealthy(opts) {
  const res = await waitForHealthyDetailed(opts);
  return res.ok;
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { booleans: ['help'] });
  if (args.help || (!args.url && !(args._ && args._[0]))) {
    console.log('Usage: node healthcheck.cjs --url http://127.0.0.1:<port>/healthz [--timeout-ms 15000] [--interval-ms 300] [--expect-release <version>] [--stability-ms 0]');
    if (!args.help) process.exitCode = 2;
    return;
  }
  const res = await waitForHealthyDetailed({
    url: args.url || args._[0],
    timeoutMs: args.timeoutMs !== undefined ? Number(args.timeoutMs) : 30000,
    intervalMs: args.intervalMs !== undefined ? Number(args.intervalMs) : 500,
    expectRelease: args.expectRelease,
    stabilityMs: args.stabilityMs !== undefined ? Number(args.stabilityMs) : 0,
  });
  console.log(JSON.stringify({ url: args.url || args._[0], expectRelease: args.expectRelease || null, ...res }, null, 2));
  if (!res.ok) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.log(JSON.stringify({ ok: false, code: err.code || 'ERROR', error: err.message }));
    process.exitCode = 1;
  });
}

module.exports = { waitForHealthy, waitForHealthyDetailed, checkOnce, assertSafeUrl };
