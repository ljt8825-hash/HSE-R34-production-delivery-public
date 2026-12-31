#!/usr/bin/env node
'use strict';

/**
 * HSE-RELEASE-GATE-02：API readiness 探针 + 数据库断连/恢复真实进程验证。
 * 仅使用本机隔离 PG 127.0.0.1:55437 的 test_r4_worker_template_01 合成测试模板，经本机 TCP 代理转发。
 * 验证：代理正常 -> /api/health/ready 200 ready + probe exit0；杀代理（API 持续存活）-> 503 not_ready
 * + probe exit1 且旧匿名 /api/health 仍 200；重启代理 -> 自动恢复 200 ready + probe exit0。
 * 同时校验探针 CLI 不可达 exit1、参数错误 exit2。不打印/落盘任何密钥。
 */

const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const SERVER_DIR = 'F:/hse-production-acceleration-01/worktrees/candidate/server';
const OUT_DIR = 'F:/hse-local-test/logs/release-gate-02';
const PROXY = 'F:/hse-local-test/scripts/release-gate-02/tcp-proxy.cjs';
const PROBE = path.join(SERVER_DIR, 'scripts/api-readiness-probe.cjs');
const PROXY_PORT = 55439;
const API_PORT = 57661;
const TARGET_PORT = 55437;
const TEMPLATE_DB = 'test_r4_worker_template_01';

const result = {
  tool: 'rg2-api-readiness-test',
  startedAt: new Date().toISOString(),
  candidateHead: process.env.CANDIDATE_HEAD || null,
  apiPort: API_PORT,
  proxyPort: PROXY_PORT,
  dbHost: '127.0.0.1',
  dbPort: TARGET_PORT,
  dbName: TEMPLATE_DB,
  nodeVersion: process.version,
  steps: [],
};
const apiLog = path.join(OUT_DIR, 'api-readiness-api-process.log');
const proxyLog1 = path.join(OUT_DIR, 'api-readiness-proxy-1.log');
const proxyLog2 = path.join(OUT_DIR, 'api-readiness-proxy-2.log');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function waitPort(port, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve) => {
    const tryOnce = () => {
      const s = net.connect({ host: '127.0.0.1', port });
      s.once('connect', () => { s.destroy(); resolve(true); });
      s.once('error', () => {
        s.destroy();
        if (Date.now() - started > timeoutMs) resolve(false); else setTimeout(tryOnce, 200);
      });
    };
    tryOnce();
  });
}
async function httpGet(url, timeoutMs = 5000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  const started = Date.now();
  try {
    const r = await fetch(url, { signal: c.signal });
    const text = await r.text();
    let body = null; try { body = JSON.parse(text); } catch (_) {}
    return { ok: true, status: r.status, body, elapsedMs: Date.now() - started };
  } catch (e) {
    return { ok: false, status: null, body: null, error: e && e.name === 'AbortError' ? 'TIMEOUT' : 'REQUEST_FAILED', elapsedMs: Date.now() - started };
  } finally { clearTimeout(t); }
}
function runProbe(url) {
  const r = spawnSync(process.execPath, [PROBE, '--url', url, '--timeout-ms', '2500'], { cwd: SERVER_DIR, encoding: 'utf8', timeout: 15000 });
  let json = null; try { json = JSON.parse(r.stdout); } catch (_) {}
  return { exitCode: r.status, json, stderr: (r.stderr || '').slice(0, 300) };
}
function startProxy(logFile) {
  const out = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, [PROXY, '--listen-port', String(PROXY_PORT), '--target-port', String(TARGET_PORT), '--target-host', '127.0.0.1'], { cwd: SERVER_DIR, stdio: ['ignore', out, out] });
  return child;
}
function step(name, pass, detail) {
  result.steps.push({ name, pass: Boolean(pass), timestamp: new Date().toISOString(), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${JSON.stringify(detail)}`);
}

(async () => {
  let proxy1 = null; let proxy2 = null; let api = null;
  try {
    proxy1 = startProxy(proxyLog1);
    const proxyUp = await waitPort(PROXY_PORT, 10000);
    step('proxy-started', proxyUp, { proxyPort: PROXY_PORT, targetPort: TARGET_PORT });
    if (!proxyUp) throw new Error('proxy did not start');

    const strong = () => crypto.randomBytes(24).toString('hex');
    const dbPass = strong();
    const jwt = strong();
    const jwtRefresh = strong();
    const apiOut = fs.openSync(apiLog, 'w');
    api = spawn(process.execPath, ['app.js'], {
      cwd: SERVER_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        PORT: String(API_PORT),
        DB_HOST: '127.0.0.1',
        DB_PORT: String(PROXY_PORT),
        DB_NAME: TEMPLATE_DB,
        DB_USER: 'postgres',
        DB_PASSWORD: dbPass,
        JWT_SECRET: jwt,
        JWT_REFRESH_SECRET: jwtRefresh,
        FEISHU_SYNC_ENABLED: 'false',
        OUTBOX_IN_PROCESS_WORKER_ENABLED: 'false',
        HSE_AUTO_ASSESSMENT_ENABLED: 'false',
        TRUST_PROXY: '0',
      },
      stdio: ['ignore', apiOut, apiOut],
    });
    let apiExited = false;
    api.on('exit', () => { apiExited = true; });
    const readyUrl = `http://127.0.0.1:${API_PORT}/api/health/ready`;
    const healthUrl = `http://127.0.0.1:${API_PORT}/api/health`;
    // wait API readiness 200
    let initial = null;
    for (let i = 0; i < 90; i += 1) {
      if (apiExited) break;
      const r = await httpGet(readyUrl, 3000);
      if (r.status === 200 && r.body && r.body.status === 'ready') { initial = r; break; }
      await sleep(500);
    }
    step('api-started-and-ready-200', Boolean(initial), { httpStatus: initial && initial.status, body: initial && initial.body, apiExited });
    if (!initial) throw new Error('API did not become ready; see api log');

    const probeReady = runProbe(readyUrl);
    const healthUp = await httpGet(healthUrl);
    step('probe-ready-exit0', probeReady.exitCode === 0 && probeReady.json && probeReady.json.ready === true && probeReady.json.database === 'connected', probeReady);
    step('anonymous-health-still-200-when-ready', healthUp.status === 200 && healthUp.body && healthUp.body.data && healthUp.body.data.status === 'ok', { httpStatus: healthUp.status, body: healthUp.body });

    // 模拟数据库断连：终止代理（API 进程保持运行，不重启）
    proxy1.kill('SIGKILL');
    proxy1 = null;
    await sleep(1000);
    let downResp = null;
    const downDeadline = Date.now() + 12000;
    while (Date.now() < downDeadline) {
      const r = await httpGet(readyUrl, 4000);
      if (r.status === 503 && r.body && r.body.status === 'not_ready' && r.body.database === 'disconnected') { downResp = r; break; }
      await sleep(500);
    }
    const probeDown = runProbe(readyUrl);
    const healthDown = await httpGet(healthUrl);
    step('db-disconnect-ready-503-not_ready-without-api-restart', Boolean(downResp) && !apiExited && api.exitCode === null, { httpStatus: downResp && downResp.status, body: downResp && downResp.body, apiExited, apiAlive: api.exitCode === null });
    step('db-disconnect-probe-exit1', probeDown.exitCode === 1 && probeDown.json && probeDown.json.ready === false && probeDown.json.httpStatus === 503 && probeDown.json.database === 'disconnected', probeDown);
    step('anonymous-health-remains-200-during-db-outage', healthDown.status === 200 && healthDown.body && healthDown.body.data && healthDown.body.data.status === 'ok', { httpStatus: healthDown.status, body: healthDown.body });

    // 恢复代理（数据库网络恢复，API 进程继续运行）
    proxy2 = startProxy(proxyLog2);
    const proxy2Up = await waitPort(PROXY_PORT, 10000);
    let recovered = null;
    const recDeadline = Date.now() + 20000;
    while (Date.now() < recDeadline) {
      const r = await httpGet(readyUrl, 4000);
      if (r.status === 200 && r.body && r.body.status === 'ready' && r.body.database === 'connected') { recovered = r; break; }
      await sleep(500);
    }
    const probeRecovered = runProbe(readyUrl);
    step('db-recovered-ready-200-without-api-restart', proxy2Up && Boolean(recovered) && !apiExited && api.exitCode === null, { proxy2Up, httpStatus: recovered && recovered.status, body: recovered && recovered.body, apiExited });
    step('db-recovered-probe-exit0', probeRecovered.exitCode === 0 && probeRecovered.json && probeRecovered.json.ready === true && probeRecovered.json.database === 'connected', probeRecovered);

    // 探针 CLI 边界：不可达 exit1；参数错误 exit2
    const probeUnreachable = spawnSync(process.execPath, [PROBE, '--url', 'http://127.0.0.1:59999/api/health/ready', '--timeout-ms', '800'], { cwd: SERVER_DIR, encoding: 'utf8', timeout: 10000 });
    let unreachableJson = null; try { unreachableJson = JSON.parse(probeUnreachable.stdout); } catch (_) {}
    step('probe-unreachable-exit1', probeUnreachable.status === 1 && unreachableJson && unreachableJson.ready === false, { exitCode: probeUnreachable.status, json: unreachableJson });
    const probeArgErr = spawnSync(process.execPath, [PROBE, '--timeout-ms', 'abc'], { cwd: SERVER_DIR, encoding: 'utf8', timeout: 10000 });
    let argJson = null; try { argJson = JSON.parse(probeArgErr.stdout); } catch (_) {}
    step('probe-bad-args-exit2', probeArgErr.status === 2 && argJson && argJson.reason === 'ARG_ERROR', { exitCode: probeArgErr.status, json: argJson });

    result.allPassed = result.steps.every((s) => s.pass);
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
    result.allPassed = false;
    process.exitCode = 1;
  } finally {
    if (api && api.exitCode === null) {
      api.kill('SIGTERM');
      await sleep(2500);
      if (api.exitCode === null) { try { api.kill('SIGKILL'); } catch (_) {} }
    }
    if (proxy1 && proxy1.exitCode === null) { try { proxy1.kill('SIGKILL'); } catch (_) {} }
    if (proxy2 && proxy2.exitCode === null) { try { proxy2.kill('SIGTERM'); } catch (_) {} }
    result.endedAt = new Date().toISOString();
    result.apiExitCode = api ? api.exitCode : null;
    result.stepCount = result.steps.length;
    result.passed = result.steps.filter((s) => s.pass).length;
    result.failed = result.steps.filter((s) => !s.pass).length;
    fs.writeFileSync(path.join(OUT_DIR, 'api-readiness-result.json'), JSON.stringify(result, null, 2));
    console.log(`SUMMARY total=${result.stepCount} passed=${result.passed} failed=${result.failed} allPassed=${result.allPassed}`);
    process.exit(result.allPassed ? 0 : 1);
  }
})();
