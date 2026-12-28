'use strict';
/**
 * R16 隔离 PostgreSQL + 真实 Express 故障注入脚本。
 * 仅允许连接本机隔离测试库（默认 127.0.0.1:55432/test_hse_r16_fault），绝不连接生产库。
 */
const path = require('path');
const fs = require('fs');
const { execFileSync, spawnSync } = require('child_process');

process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TEST_ONLY_Aa1!66e7c8f7d6c39823f36a824b';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'TEST_ONLY_Aa1!2290896ade60242a7fda09080004';
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.DB_PORT || '55432';
process.env.DB_NAME = process.env.DB_NAME || 'test_hse_r16_fault';
process.env.DB_USER = process.env.DB_USER || 'postgres';
process.env.DB_STATEMENT_TIMEOUT_MS = process.env.DB_STATEMENT_TIMEOUT_MS || '1200';
process.env.DB_CONNECTION_TIMEOUT_MS = process.env.DB_CONNECTION_TIMEOUT_MS || '1000';
process.env.DB_QUERY_TIMEOUT_MS = process.env.DB_QUERY_TIMEOUT_MS || '3000';
process.env.DB_APPLICATION_NAME = process.env.DB_APPLICATION_NAME || 'hse-r16-fault';

const express = require('express');
const { Client } = require('pg');
const { pool, isConnected, isDbHealthy, testConnection } = require('../config/db');
const { authMiddleware, generateAccessToken } = require('../middleware/auth');
const { errorHandler, dbUnavailableResponseGuard, notFound } = require('../middleware/error');

const SCENARIOS = (process.env.R16_SCENARIOS || 'normal-query,normal-empty,normal-write,core-reads').split(',').map((s) => s.trim()).filter(Boolean);
const OUT = process.env.R16_OUT || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(dbUnavailableResponseGuard);
  app.use('/api', authMiddleware);
  app.use('/api/hazards', require('../routes/hazards'));
  app.use('/api/accidents', require('../routes/accidents'));
  app.use('/api/emergency', require('../routes/emergency'));
  app.use('/api/violations', require('../routes/violations'));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

async function main() {
  const results = [];
  const app = buildApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const token = generateAccessToken({ id: 1, username: 'r16_admin', role: 'admin', realName: 'R16 Admin' });
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  async function request(method, url, body) {
    const started = Date.now();
    const res = await fetch(base + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* keep raw */ }
    return {
      method, url, status: res.status, retryAfter: res.headers.get('retry-after'),
      ms: Date.now() - started,
      body: json || text,
    };
  }

  async function count(sql, params) {
    const r = await pool.query(sql, params || []);
    return r.rows[0];
  }

  async function record(name, fn) {
    try {
      const detail = await fn();
      results.push({ scenario: name, ok: true, ...detail });
    } catch (e) {
      results.push({ scenario: name, ok: false, error: e.message, code: e.code });
    }
  }

  await record('connection-status', async () => ({
    isConnected: isConnected(),
    isDbHealthyBefore: isDbHealthy(),
    testConnection: await testConnection(),
    isDbHealthyAfter: isDbHealthy(),
    env: { NODE_ENV: process.env.NODE_ENV, DB_PORT: process.env.DB_PORT, DB_NAME: process.env.DB_NAME, shouldAllowMemoryFallback: require('../config/dbPoolOptions').shouldAllowMemoryFallback(process.env) },
  }));

  if (SCENARIOS.includes('normal-query')) {
    await record('normal-query', async () => {
      const resp = await request('GET', '/hazards?page=1&pageSize=5');
      const db = await count("SELECT COUNT(*)::int AS n FROM hazards WHERE is_deleted = false AND no = 'R16-SEED-1'");
      return { response: resp, dbSeedRows: db.n, dbIsHealthy: isDbHealthy() };
    });
  }

  if (SCENARIOS.includes('normal-empty')) {
    await record('normal-empty', async () => {
      const resp = await request('GET', '/hazards?keyword=__R16_NO_SUCH_KEYWORD__');
      return { response: resp, emptyList: resp.body && resp.body.data && Array.isArray(resp.body.data.list) && resp.body.data.list.length === 0 && resp.body.data.total === 0 };
    });
  }

  if (SCENARIOS.includes('normal-write')) {
    await record('normal-write', async () => {
      const before = await count('SELECT COUNT(*)::int AS n FROM hazards');
      const resp = await request('POST', '/hazards', { description: 'R16 正常写入验证', measure: '立即整改', checkDate: '2026-12-26' });
      const after = await count('SELECT COUNT(*)::int AS n FROM hazards');
      const id = resp.body && resp.body.data && resp.body.data.id;
      const row = id ? await count('SELECT id, description FROM hazards WHERE id = $1', [id]) : null;
      return { response: resp, rowsBefore: before.n, rowsAfter: after.n, insertedRow: row };
    });
  }

  if (SCENARIOS.includes('core-reads')) {
    await record('core-reads', async () => {
      const accident = await request('GET', '/accidents?page=1&pageSize=5');
      const emergency = await request('GET', '/emergency/plans?page=1&pageSize=5');
      const violation = await request('GET', '/violations/filter-options');
      return { accident, emergency, violation };
    });
  }

  if (SCENARIOS.includes('query-timeout')) {
    await record('query-timeout', async () => {
      const locker = new Client({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME, user: process.env.DB_USER });
      await locker.connect();
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE hazards IN ACCESS EXCLUSIVE MODE');
      let resp;
      try {
        resp = await request('GET', '/hazards?page=1&pageSize=5');
      } finally {
        await locker.query('ROLLBACK').catch(() => {});
        await locker.end().catch(() => {});
      }
      return { response: resp };
    });
  }

  if (SCENARIOS.includes('write-timeout')) {
    await record('write-timeout', async () => {
      const before = await count('SELECT COUNT(*)::int AS n FROM hazards');
      const locker = new Client({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME, user: process.env.DB_USER });
      await locker.connect();
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE hazards IN ACCESS EXCLUSIVE MODE');
      let resp;
      try {
        resp = await request('POST', '/hazards', { description: 'R16 写入超时不应落库', measure: '立即整改', checkDate: '2026-12-26' });
      } finally {
        await locker.query('ROLLBACK').catch(() => {});
        await locker.end().catch(() => {});
      }
      const after = await count('SELECT COUNT(*)::int AS n FROM hazards');
      const leaked = await count("SELECT COUNT(*)::int AS n FROM hazards WHERE description = 'R16 写入超时不应落库'");
      return { response: resp, rowsBefore: before.n, rowsAfter: after.n, leakedRows: leaked.n };
    });
  }

  if (SCENARIOS.includes('tx-rollback')) {
    await record('tx-rollback', async () => {
      const h = await count("SELECT id, status FROM hazards WHERE no = 'R16-SEED-PROCESSING'");
      const beforeVersions = await count('SELECT COUNT(*)::int AS n FROM hazard_versions WHERE hazard_id = $1', [h.id]);
      const resp = await request('PUT', `/hazards/${h.id}/submit-review`, {});
      const after = await count('SELECT id, status FROM hazards WHERE id = $1', [h.id]);
      const afterVersions = await count('SELECT COUNT(*)::int AS n FROM hazard_versions WHERE hazard_id = $1', [h.id]);
      const afterAudit = await count("SELECT COUNT(*)::int AS n FROM sys_operation_log WHERE action = 'submit_review'");
      return { hazardId: h.id, response: resp, statusBefore: h.status, statusAfter: after.status, versionsBefore: beforeVersions.n, versionsAfter: afterVersions.n, auditRows: afterAudit.n, fullyRolledBack: after.status === 'processing' && afterVersions.n === beforeVersions.n && afterAudit.n === 0 };
    });
  }

  if (SCENARIOS.includes('pool-invalidate')) {
    await record('pool-invalidate', async () => {
      const held = await pool.connect();
      let pid;
      let killed = [];
      try {
        pid = (await held.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        const killer = new Client({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME, user: process.env.DB_USER });
        await killer.connect();
        try {
          killed = (await killer.query('SELECT pg_terminate_backend($1) AS killed, $1::int AS pid', [pid])).rows;
        } finally {
          await killer.end().catch(() => {});
        }
      } finally {
        held.release(true);
      }
      await sleep(300);
      const healthyAfterKill = isDbHealthy();
      const first = await request('GET', '/hazards?page=1&pageSize=5');
      const second = await request('GET', '/hazards?page=1&pageSize=5');
      return { killedBackends: killed, healthyAfterKill, firstResponse: first, secondResponse: second, healthyAfterRecovery: isDbHealthy() };
    });
  }

  if (SCENARIOS.includes('connection-refused')) {
    await record('connection-refused', async () => {
      const resp = await request('GET', '/hazards?page=1&pageSize=5');
      const writeResp = await request('POST', '/hazards', { description: 'R16 断连不应落库', measure: '立即整改', checkDate: '2026-12-26' });
      return { dbPort: process.env.DB_PORT, isConnected: isConnected(), isDbHealthy: isDbHealthy(), response: resp, writeResponse: writeResp };
    });
  }

  if (SCENARIOS.includes('db-stop-recover')) {
    await record('db-stop-recover', async () => {
      const bin = process.env.R16_PG_BIN;
      const data = process.env.R16_PG_DATA;
      const log = process.env.R16_PG_LOG;
      const before = await request('GET', '/hazards?page=1&pageSize=5');
      execFileSync(path.join(bin, 'pg_ctl.exe'), ['stop', '-D', data, '-m', 'fast'], { stdio: 'ignore' });
      await sleep(800);
      const stoppedHealthy = isDbHealthy();
      const stopped = await request('GET', '/hazards?page=1&pageSize=5');
      const stoppedWrite = await request('POST', '/hazards', { description: 'R16 停库不应落库', measure: '立即整改', checkDate: '2026-12-26' });
      execFileSync(path.join(bin, 'pg_ctl.exe'), ['start', '-D', data, '-o', '-p 55432', '-l', log], { stdio: 'ignore' });
      for (let i = 0; i < 20; i++) {
        await sleep(500);
        try {
          const r = await testConnection();
          if (r) break;
        } catch (_) { /* retry */ }
      }
      const after = await request('GET', '/hazards?page=1&pageSize=5');
      const leaked = await count("SELECT COUNT(*)::int AS n FROM hazards WHERE description = 'R16 停库不应落库'");
      return { before, stoppedHealthy, stopped, stoppedWrite, after, healthyAfterRecovery: isDbHealthy(), leakedRows: leaked.n };
    });
  }

  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  await Promise.race([new Promise((resolve) => server.close(resolve)), sleep(1500)]);
  await Promise.race([pool.end().catch(() => {}), sleep(1500)]);
  const out = JSON.stringify({ generatedAt: new Date().toISOString(), db: { host: process.env.DB_HOST, port: process.env.DB_PORT, name: process.env.DB_NAME }, results }, null, 2);
  if (OUT) fs.writeFileSync(OUT, out, 'utf8');
  process.stdout.write(out + '\n');
  setTimeout(() => process.exit(0), 50);
}

main().catch((e) => { console.error(e); process.exit(1); });