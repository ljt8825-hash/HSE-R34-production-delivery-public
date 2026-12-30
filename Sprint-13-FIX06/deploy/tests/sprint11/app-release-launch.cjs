#!/usr/bin/env node
/**
 * Sprint-11 WP-E 发布门禁 — 隔离原生 Node 发布启动器（不使用 Docker，NODE_ENV=test 模式）
 *
 * 复刻 F:\hse-fix08-preview\express\run-express.cjs 已验证的隔离预演方式：
 *   - NODE_ENV=test：app.js 不自动启动生产调度器 / Outbox 常驻逻辑，仅导出 express 实例；
 *   - 先做隔离库身份校验（current_database / 端口必须与期望一致）；
 *   - 由本启动器显式 listen 在 127.0.0.1:<port>；
 *   - 注入隔离合成密钥（非真实生产秘密），飞书/WPS/AI 同步关闭，附件存储 mock。
 *
 * 用法：
 *   node deploy/tests/sprint11/app-release-launch.cjs \
 *     --release release-a --port 15814 --db-name test_hse_sprint11_gate \
 *     --db-port 55432 --worktree <worktree 根>
 *
 * 退出：启动失败 exit 1；成功后常驻运行，收到 SIGTERM/SIGINT 优雅退出。
 */
'use strict';

const http = require('http');
const path = require('path');

function arg(name, dflt) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const release = arg('--release', 'release-a');
const port = Number(arg('--port', '15814'));
const dbName = arg('--db-name', 'test_hse_sprint11_gate');
const dbPort = Number(arg('--db-port', '55432'));
const worktree = arg('--worktree', process.env.WPT_WORKTREE || process.cwd());

process.env.NODE_ENV = 'test';
process.env.PORT = String(port);
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = String(dbPort);
process.env.DB_USER = 'postgres';
process.env.DB_NAME = dbName;
process.env.DB_DATABASE = dbName;
process.env.DB_PASSWORD = 'sprint11isolatedonlypass00000000000000';
process.env.POSTGRES_PASSWORD = 'sprint11isolatedonlypass00000000000000';
process.env.JWT_SECRET = 'sprint11isolatedjwtsecret0000000000000000000000000000';
process.env.JWT_REFRESH_SECRET = 'sprint11isolatedrefreshsecret000000000000000000000000';
process.env.FEISHU_SYNC_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';
process.env.AI_PROVIDER = 'none';
process.env.ATTACHMENT_STORAGE = 'mock';

const serverDir = path.join(worktree, 'server');
let app;
let pool;
try {
  app = require(path.join(serverDir, 'app.js'));
  ({ pool } = require(path.join(serverDir, 'config', 'db.js')));
} catch (err) {
  console.error(`[${release}] APP_LOAD_FAILED`, err && err.message);
  process.exit(1);
}

(async () => {
  let identity = null;
  try {
    const r = await pool.query(
      'SELECT current_database() AS db, current_user AS usr, inet_server_port() AS port'
    );
    identity = r.rows[0];
    if (identity.db !== dbName || Number(identity.port) !== dbPort) {
      throw new Error(`隔离库身份校验失败: 期望 ${dbName}@${dbPort}, 实际 ${identity.db}@${identity.port}`);
    }
  } catch (err) {
    console.error(`[${release}] DB_IDENTITY_CHECK_FAILED`, err && err.message);
    process.exit(1);
  }

  const server = http.createServer(app);
  server.listen(port, '127.0.0.1', () => {
    console.log(`[${release}] EXPRESS_READY http://127.0.0.1:${port} db=${identity.db} pid=${process.pid}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
})().catch((err) => {
  console.error(`[${release}] START_FAILED`, err && err.message);
  process.exit(1);
});
