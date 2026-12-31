/**
 * HSE-LOCAL-TEST-ENVIRONMENT-03 / Task C1：账号连续错误登录锁定真实探针。
 * 说明：Jest 集成测试使用 NODE_ENV=test，routes/auth.js 明确跳过锁定检查；
 * 本脚本必须以 NODE_ENV=production 独立进程运行，验证生产模式真实锁定逻辑（5 次失败 → HTTP 423）。
 * 只允许 127.0.0.1 的 test_* 隔离数据库；使用合成临时账号，结束后清理。
 */
process.env.NODE_ENV = 'production';
process.env.ALLOW_INTEGRATION_TESTS = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'r3-lockout-probe-synthetic-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'r3-lockout-probe-synthetic-refresh-secret';
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../app');
const db = require('../config/db');
const { pool } = db;
const fs = require('fs');

(async () => {
  const outPath = process.argv[2] || 'F:/hse-local-test/logs/r3-auth-lockout-production.json';
  const result = { nodeEnv: process.env.NODE_ENV, db: null, user: null, attempts: [], pass: false };
  try {
    await db.testConnection();
    const dbName = (await pool.query('SELECT current_database() AS db')).rows[0].db;
    if (!/^test_/.test(dbName)) throw new Error(`Refusing non-test DB ${dbName}`);
    result.db = dbName;
    const username = `r3_lock_${Date.now()}`.slice(0, 40);
    result.user = username;
    await pool.query(
      `INSERT INTO public.users (username, password_hash, real_name, role, department, is_active, is_deleted)
       VALUES ($1,$2,$3,'viewer','锁定探针','true',false)`,
      [username, await bcrypt.hash('Correct@2026', 10), '锁定探针'],
    );
    for (let i = 1; i <= 6; i++) {
      const res = await request(app).post('/api/auth/login').send({ username, password: `Wrong@${i}` });
      result.attempts.push({ attempt: i, status: res.status, success: res.body && res.body.success === true, message: res.body && (res.body.message || res.body.msg) });
    }
    const lockedWithCorrect = await request(app).post('/api/auth/login').send({ username, password: 'Correct@2026' });
    result.correctPasswordWhileLocked = { status: lockedWithCorrect.status, success: lockedWithCorrect.body && lockedWithCorrect.body.success === true, message: lockedWithCorrect.body && (lockedWithCorrect.body.message || lockedWithCorrect.body.msg) };
    const any423 = result.attempts.some((a) => a.status === 423);
    result.pass = any423 && result.correctPasswordWhileLocked.status === 423;
    await pool.query('DELETE FROM public.login_attempts WHERE username=$1', [username]).catch(() => {});
    await pool.query('DELETE FROM public.users WHERE username=$1', [username]).catch(() => {});
  } catch (e) {
    result.error = { message: e.message, stack: (e.stack || '').split('\n').slice(0, 5).join('\n') };
  } finally {
    try { fs.writeFileSync(outPath, JSON.stringify(result, null, 2)); } catch (_e) { /* ignore */ }
    try { await pool.end(); } catch (_e) { /* ignore */ }
  }
  console.log(JSON.stringify(result));
  process.exit(result.pass ? 0 : 1);
})();
