#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) 演练专用后端启动器（不属于业务生产代码，不入 release 包，只由编排器 spawn）。
 * - 从指定 release 的 server/ 目录真实 require：
 *     config/db.js（真实 pg Pool）、middleware/auth.js、routes/hseV1AdminRead.js（真实 Repository SQL）；
 * - 端点：
 *     GET  /healthz            真实 pool.query('SELECT 1')；ok→200，DB 异常→503 degraded/down；
 *                              REHEARSAL_FAULT_MODE='health503' 时恒 503（故障注入）；
 *     GET  /version            { version, releaseId }；
 *     GET  /shared-file-check  读取 SHARED_UPLOADS_DIR 下的指定文件（默认 sentinel.txt，防路径穿越）；
 *     GET  /api/readiness/summary  固定只读端点（真实 PG count 查询）；
 *     /api/hse/v1/*            与 app.js 一致的 authMiddleware + requireRole('admin','hse_manager') + 真实只读路由；
 *     POST /__rehearsal/shutdown  仅本机 loopback + 进程级随机 token 校验，用于 Windows 上演示优雅关闭；
 * - 故障注入 REHEARSAL_FAULT_MODE='crash-on-start'：监听成功后 500ms process.exit(1)；
 * - 强制 assertSafePort(--port) 且 DB_NAME 必须 test_ 前缀；处理 SIGTERM/SIGINT 优雅关闭。
 */

const fs = require('fs');
const path = require('path');
const {
  assertSafePort,
  assertSafeDbName,
  parseArgs,
} = require('./release-lib.cjs');

function loadFromDir(dir, rel) {
  const full = path.resolve(dir, rel);
  if (!fs.existsSync(full)) throw new Error(`release 缺少文件: ${full}`);
  return require(full);
}

function loadPackageFromDir(dir, pkgName) {
  return require(require.resolve(pkgName, { paths: [dir] }));
}

function main() {
  const args = parseArgs(process.argv.slice(2), { booleans: ['help'] });
  if (args.help) {
    console.log('Usage: node rehearsal-server.cjs --port <port> --release-dir <releaseDir> [--host 127.0.0.1]');
    return;
  }

  // 端口门禁在任何监听/连接之前执行
  const port = assertSafePort(args.port);
  const host = args.host || '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error(`演练后端仅允许监听 loopback 地址，拒绝: ${host}`);
  }

  const dbName = process.env.DB_NAME || '';
  assertSafeDbName(dbName);
  process.env.PGDATABASE = dbName; // 防止外部环境变量把库名带偏
  if (!process.env.JWT_SECRET || !process.env.JWT_REFRESH_SECRET) {
    throw new Error('缺少 JWT_SECRET / JWT_REFRESH_SECRET 环境变量');
  }

  const releaseDir = path.resolve(args.releaseDir || process.env.RELEASE_DIR || process.cwd());
  const serverDir = fs.existsSync(path.join(releaseDir, 'server'))
    ? path.join(releaseDir, 'server')
    : releaseDir;
  const sharedDir = path.resolve(process.env.SHARED_UPLOADS_DIR || path.join(releaseDir, 'uploads'));
  const releaseVersion = process.env.RELEASE_VERSION || 'unknown';
  const releaseId = process.env.RELEASE_ID || null;
  const faultMode = process.env.REHEARSAL_FAULT_MODE || '';

  const express = loadPackageFromDir(serverDir, 'express');
  const { pool } = loadFromDir(serverDir, path.join('config', 'db.js'));
  const { authMiddleware, requireRole } = loadFromDir(serverDir, path.join('middleware', 'auth.js'));
  const hseV1AdminRead = loadFromDir(serverDir, path.join('routes', 'hseV1AdminRead.js'));

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/healthz', async (req, res) => {
    if (faultMode === 'health503') {
      return res.status(503).json({
        status: 'degraded', database: 'down', version: releaseVersion, releaseId,
        fault: 'health503',
      });
    }
    try {
      await pool.query('SELECT 1');
      return res.status(200).json({
        status: 'ok', database: 'up', version: releaseVersion, releaseId,
      });
    } catch (e) {
      return res.status(503).json({
        status: 'degraded', database: 'down', version: releaseVersion, releaseId,
      });
    }
  });

  app.get('/version', (req, res) => {
    res.json({ version: releaseVersion, releaseId });
  });

  app.get('/shared-file-check', (req, res) => {
    const name = typeof req.query.name === 'string' && req.query.name ? req.query.name : 'sentinel.txt';
    if (!/^[A-Za-z0-9_.-]+$/.test(name) || name === '.' || name === '..') {
      return res.status(400).json({ ok: false, error: 'invalid file name' });
    }
    const sharedDirExists = fs.existsSync(sharedDir);
    const filePath = path.join(sharedDir, name);
    const exists = sharedDirExists && fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    const content = exists ? fs.readFileSync(filePath, 'utf8') : null;
    return res.json({
      ok: true,
      sharedDir,
      sharedDirExists,
      name,
      exists,
      size: exists ? Buffer.byteLength(content) : 0,
      content,
    });
  });

  app.get('/api/readiness/summary', async (req, res) => {
    try {
      const r = await pool.query(
        'SELECT (SELECT count(*)::int FROM users) AS users_count, ' +
        '(SELECT count(*)::int FROM r04_grid_inspection_records) AS patrol_count, ' +
        '(SELECT count(*)::int FROM training_activity_records) AS training_count'
      );
      return res.json({ status: 'ok', version: releaseVersion, releaseId, counts: r.rows[0] });
    } catch (e) {
      return res.status(503).json({ status: 'degraded', version: releaseVersion, releaseId });
    }
  });

  // 与 server/app.js 挂载契约一致的真实受保护业务只读路由（真实 JWT + 实时 users 表校验 + 真实 PG SQL）
  app.use('/api/hse/v1', authMiddleware, requireRole('admin', 'hse_manager'), hseV1AdminRead);

  app.post('/__rehearsal/shutdown', (req, res) => {
    const token = process.env.REHEARSAL_SHUTDOWN_TOKEN || '';
    if (!token || req.headers['x-shutdown-token'] !== token) {
      return res.status(403).json({ ok: false });
    }
    res.json({ ok: true, closing: true });
    setImmediate(() => shutdown('http-shutdown'));
  });

  app.use((req, res) => res.status(404).json({ ok: false, code: 'NOT_FOUND' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    res.status(500).json({ ok: false, code: 'INTERNAL_ERROR' });
  });

  const server = app.listen(port, host);
  let closing = false;

  function shutdown(reason) {
    if (closing) return;
    closing = true;
    const forceTimer = setTimeout(() => process.exit(1), 5000);
    if (forceTimer.unref) forceTimer.unref();
    server.close(() => {
      pool.end()
        .then(() => {
          process.stdout.write(`[rehearsal-server] closed cleanly (${reason})\n`);
          process.exit(0);
        })
        .catch(() => process.exit(0));
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  server.on('listening', () => {
    process.stdout.write(`[rehearsal-server] listening http://${host}:${port} version=${releaseVersion} releaseId=${releaseId} pid=${process.pid}\n`);
    if (faultMode === 'crash-on-start') {
      setTimeout(() => {
        process.stderr.write(`[rehearsal-server] fault-mode crash-on-start triggered (pid=${process.pid})\n`);
        process.exit(1);
      }, 500);
    }
  });
  server.on('error', (err) => {
    process.stderr.write(`[rehearsal-server] listen error: ${err.code || err.message}\n`);
    pool.end().finally(() => process.exit(1));
  });
}

main();
