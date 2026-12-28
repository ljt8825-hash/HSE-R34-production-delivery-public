/**
 * FIX-03 dev API 隔离端口冒烟：PORT=5893（8093 预留前端，本次未用）
 * DB_NAME=safety_dashboard_dev，SCHEDULER_ENABLED=false，WPS_GRID_SYNC=false
 * 首条 SQL 断言 current_database()；结果自行落盘，不依赖 stdout。
 */
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '5432';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'safety_dashboard_dev';
process.env.SCHEDULER_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const SERVER = path.join(ROOT, 'server');
const { pool } = require(path.join(SERVER, 'config', 'db'));
const OUT = path.join(__dirname, 'fix03-dev-api-smoke-result.json');
const LOG = path.join(__dirname, 'fix03-dev-api-smoke-server.log');

const result = { task: 'FIX-03', port: 5893, dbPrecondition: null, health: null, ok: false, error: null };

async function main() {
  const pre = await pool.query('SELECT current_database() AS db');
  result.dbPrecondition = { expected: 'safety_dashboard_dev', actual: pre.rows[0].db };
  if (pre.rows[0].db !== 'safety_dashboard_dev') throw new Error('数据库前置断言失败');

  const logFd = fs.openSync(LOG, 'w');
  const child = spawn(process.execPath, ['app.js'], {
    cwd: SERVER,
    env: {
      ...process.env,
      PORT: '5893',
      NODE_ENV: 'development',
      JWT_SECRET: 'REDACTED_HISTORICAL_LITERAL_7301a823',
      JWT_REFRESH_SECRET: 'REDACTED_HISTORICAL_LITERAL_da9fa963',
      DB_PASSWORD: 'TEST_ONLY_fix03-smoke-placeholder-trust-auth',
    },
    stdio: ['ignore', logFd, logFd],
  });
  try {
    let body = null;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch('http://127.0.0.1:5893/api/health');
        if (res.ok) { body = await res.json(); break; }
      } catch (_) { /* 启动中 */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!body) throw new Error('5893 /api/health 未在 30 秒内返回 200');
    result.health = {
      status: body.data && body.data.status,
      // /api/health 的 database 段仅认证请求返回；匿名冒烟只断言 status/code。
      database: (body.data && body.data.database && body.data.database.status) || 'not-included-unauthenticated',
      rawCode: body.code,
    };
    const logText = fs.readFileSync(LOG, 'utf8');
    result.startupEvidence = {
      dbPoolInit: logText.includes('PostgreSQL 连接池初始化成功'),
      schedulerDisabled: logText.includes('SCHEDULER_ENABLED=false'),
      wpsNotStarted: logText.includes('调度器未启动'),
    };
    result.ok = result.health.status === 'ok' && result.health.rawCode === 0
      && result.startupEvidence.dbPoolInit
      && result.startupEvidence.schedulerDisabled
      && result.startupEvidence.wpsNotStarted;
  } catch (e) {
    result.error = e.message;
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => { child.once('exit', r); setTimeout(r, 3000); });
    fs.closeSync(logFd);
  }
}

main()
  .catch((e) => { result.error = e.message; })
  .finally(async () => {
    result.finishedAt = new Date().toISOString();
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2), 'utf8');
    await pool.end();
    process.exitCode = result.ok ? 0 : 1;
  });
