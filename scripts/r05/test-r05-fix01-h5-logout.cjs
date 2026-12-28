#!/usr/bin/env node
/**
 * HSE-R05-CODE-REVIEW-FIX01 WP-C：H5 登出令牌独立验证与撤销专项测试
 * 真实 PostgreSQL(test_hse_r05_fix01) + 真实 TCP HTTP(随机 loopback 端口) + 真实 bcrypt 登录 + 真实 authMiddleware 黑名单/禁用校验。
 * 零 auth 桩；仅数据库撤销失败用例对 dbPool 的 INSERT INTO token_blacklist 注入异常（其余透传真实 pool）。
 */
'use strict';

const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { createRequire } = require('module');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..', '..');
const SERVER_DIR = path.join(ROOT, 'server');
const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));
const { Pool } = serverRequire('pg');
const express = serverRequire('express');
const bcrypt = serverRequire('bcryptjs');
const jwt = serverRequire('jsonwebtoken');

const TEST_DB = 'test_hse_r05_fix01';
require('./r05-test-env.cjs').setupIsolatedEnv(TEST_DB, {
  HSE_ENFORCE_HTTPS: 'false',
});
delete process.env.DATABASE_URL;
process.env.DB_DATABASE = TEST_DB;
process.env.SERVE_DIST = '0';

const { authMiddleware, JWT_SECRET, JWT_REFRESH_SECRET } = require('../../server/middleware/auth');
const { pool: configPool } = require('../../server/config/db');
const { createH5AuthRouter } = require('../../server/routes/h5Auth');

const TAG = `R05C_${process.pid}`;
const PASSWORD = 'TEST_ONLY_R05cFix#Pass2026';
let pass = 0;
let fail = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`[PASS] ${name}`);
  } catch (e) {
    fail += 1;
    failures.push({ name, error: (e && e.stack) || String(e) });
    console.log(`[FAIL] ${name} :: ${e && e.message}`);
  }
}

function rawHttp({ port, method, path: urlPath, token, body, cookie }) {
  return new Promise((resolve, reject) => {
    const headers = { Connection: 'close' };
    let payload = null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout: 15000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_e) { /* ignore */ }
        resolve({ status: res.statusCode, json, text, headers: res.headers });
      });
    });
    req.on('timeout', () => req.destroy(new Error('HTTP_TIMEOUT')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookieClearsRefresh(res) {
  const setCookie = res.headers['set-cookie'] || [];
  return setCookie.some((s) => /^refresh_token=;/.test(s) && /Expires=|Max-Age=0/i.test(s));
}

(async () => {
  const dbPool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', password: 'test-only', database: TEST_DB, max: 10 });
  assert.strictEqual((await dbPool.query('SELECT current_database() AS db')).rows[0].db, TEST_DB);

  let server = null;
  const userIds = [];
  const empIds = [];
  const usernames = [];
  let failingPool;

  try {
    const pwHash = await bcrypt.hash(PASSWORD, 8);
    async function mkUser(key) {
      const uname = `${TAG}_${key}`.toLowerCase();
      const e = await dbPool.query('INSERT INTO public.employee (employee_code, name, department, is_deleted) VALUES ($1,$2,$3,false) RETURNING id', [`E_${TAG}_${key}`, `${TAG}_${key}`, '登出测试部门']);
      const empId = Number(e.rows[0].id);
      empIds.push(empId);
      const u = await dbPool.query('INSERT INTO public.users (username, password_hash, real_name, role, department, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id, username', [uname, pwHash, uname, 'grid_inspector', '登出测试部门', empId]);
      const rec = { id: Number(u.rows[0].id), username: uname, employeeId: empId };
      userIds.push(rec.id);
      usernames.push(uname);
      return rec;
    }

    const uA = await mkUser('A');
    const uB = await mkUser('B');
    const uC = await mkUser('C');
    const uD = await mkUser('D');
    const uDis = await mkUser('DIS');

    failingPool = {
      query(sql, params) {
        if (/INSERT\s+INTO\s+token_blacklist/i.test(String(sql))) {
          return Promise.reject(new Error('SIMULATED_PG_WRITE_FAILURE'));
        }
        return dbPool.query(sql, params);
      },
    };

    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api', authMiddleware);
    app.use('/api/h5/auth', createH5AuthRouter({ dbPool }));
    app.use('/api/h5-faildb/auth', createH5AuthRouter({ dbPool: failingPool }));
    app.get('/api/probe-auth', (req, res) => res.json({ ok: true, userId: req.user.id }));
    app.use('/direct-fail/auth', createH5AuthRouter({ dbPool: failingPool }));

    server = http.createServer(app);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const port = server.address().port;
    assert.notStrictEqual(port, 5876);
    const api = (opts) => rawHttp({ port, ...opts });

    async function login(u) {
      const r = await api({ method: 'POST', path: '/api/h5/auth/login', body: { username: u.username, password: PASSWORD } });
      assert.strictEqual(r.status, 200, 'login failed: ' + r.text);
      return r.json.data;
    }

    function signAccess(u, extra = {}) {
      const nowSec = Math.floor(Date.now() / 1000);
      return jwt.sign({
        id: u.id, username: u.username, role: 'grid_inspector', type: 'access', clientChannel: 'h5',
        jti: crypto.randomUUID(), iat: nowSec - 120, exp: nowSec - 60, ...extra,
      }, JWT_SECRET);
    }

    function signRefresh(u, extra = {}, secret = JWT_REFRESH_SECRET) {
      const nowSec = Math.floor(Date.now() / 1000);
      return jwt.sign({
        id: u.id, username: u.username, type: 'refresh', clientChannel: 'h5',
        jti: crypto.randomUUID(), iat: nowSec - 120, exp: nowSec + 3600, ...extra,
      }, secret);
    }

    const blCount = async (jti) => Number((await dbPool.query('SELECT count(*)::int AS c FROM public.token_blacklist WHERE token_jti = $1', [jti])).rows[0].c);

    await check('C-01 Access Token 过期 + 请求体有效 Refresh Token：撤销该 Refresh、清除 Cookie，refresh 与 access 均失效', async () => {
      const s = await login(uA);
      const sNew = await login(uA); // 用于验证未提交的其它会话不受影响
      const expiredAccess = signAccess(uA);
      const r = await api({ method: 'POST', path: '/api/h5/auth/logout', token: expiredAccess, body: { refreshToken: s.refreshToken } });
      assert.strictEqual(r.status, 200, r.text);
      assert.strictEqual(r.json.success, true);
      assert.strictEqual(cookieClearsRefresh(r), true, JSON.stringify(r.headers['set-cookie']));
      const rjti = jwt.decode(s.refreshToken).jti;
      assert.strictEqual(await blCount(rjti), 1, 'refresh jti 必须写入 token_blacklist');
      assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: s.refreshToken } })).status, 401);
      assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: sNew.refreshToken } })).status, 200, '其它会话 refresh 不受影响');
    });

    await check('C-02 Access Token 缺失 + 请求体有效 Refresh Token：仍撤销 Refresh 并清除 Cookie', async () => {
      const s = await login(uA);
      const r = await api({ method: 'POST', path: '/api/h5/auth/logout', body: { refreshToken: s.refreshToken } });
      assert.strictEqual(r.status, 200, r.text);
      assert.strictEqual(cookieClearsRefresh(r), true);
      assert.strictEqual(await blCount(jwt.decode(s.refreshToken).jti), 1);
      assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: s.refreshToken } })).status, 401);
    });

    await check('C-03 HttpOnly Cookie 携带 Refresh Token（Access 过期与 Access 缺失）均能撤销并清除 Cookie', async () => {
      for (const access of [signAccess(uB), null]) {
        const s = await login(uB);
        const r = await api({
          method: 'POST', path: '/api/h5/auth/logout', token: access || undefined,
          cookie: `other=1; refresh_token=${encodeURIComponent(s.refreshToken)}`, body: {},
        });
        assert.strictEqual(r.status, 200, r.text);
        assert.strictEqual(cookieClearsRefresh(r), true);
        assert.strictEqual(await blCount(jwt.decode(s.refreshToken).jti), 1);
        assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: s.refreshToken } })).status, 401);
      }
    });

    await check('C-04 Refresh 校验签名/类型/渠道/jti/exp：任一不合规绝不写入黑名单（有效 Access 仍独立撤销）', async () => {
      const badCases = [
        ['错误签名', signRefresh(uC, {}, JWT_SECRET + '-wrong')],
        ['非 h5 渠道 clientChannel=miniprogram', signRefresh(uC, { clientChannel: 'miniprogram' })],
        ['type=access 冒充 refresh', signRefresh(uC, { type: 'access' })],
        ['缺少 jti（payload 显式置空）', jwt.sign({ id: uC.id, type: 'refresh', clientChannel: 'h5', exp: Math.floor(Date.now() / 1000) + 3600 }, JWT_REFRESH_SECRET)],
        ['exp 已过期', signRefresh(uC, { exp: Math.floor(Date.now() / 1000) - 10 })],
      ];
      for (const [label, badRefresh] of badCases) {
        const s = await login(uC);
        const r = await api({ method: 'POST', path: '/api/h5/auth/logout', token: s.accessToken, body: { refreshToken: badRefresh } });
        assert.strictEqual(r.status, 200, `${label} 登出幂等 200: ` + r.text);
        const badJti = jwt.decode(badRefresh) && jwt.decode(badRefresh).jti;
        if (badJti) assert.strictEqual(await blCount(badJti), 0, `${label} 非法 refresh 的 jti 不应入库`);
        assert.strictEqual(await blCount(jwt.decode(s.accessToken).jti), 1, `${label} 有效 access 应被撤销`);
        assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: s.accessToken })).status, 401, `${label} 撤销后 access 401`);
      }
    });

    await check('C-05 Access 有效但携带他人 Refresh（请求体与 Cookie 两种）：拒绝且双方令牌均不被撤销', async () => {
      for (const viaCookie of [false, true]) {
        const a = await login(uC);
        const b = await login(uB);
        const r = await api({
          method: 'POST', path: '/api/h5/auth/logout', token: a.accessToken,
          body: viaCookie ? {} : { refreshToken: b.refreshToken },
          cookie: viaCookie ? `refresh_token=${b.refreshToken}` : undefined,
        });
        assert(r.status >= 400 && r.status < 500, '跨用户令牌组合必须返回非 2xx，实得 ' + r.status);
        assert.strictEqual(r.json.success, false);
        assert.strictEqual(await blCount(jwt.decode(a.accessToken).jti), 0, '他人 refresh 组合不得误吊销 access');
        assert.strictEqual(await blCount(jwt.decode(b.refreshToken).jti), 0, '不得撤销他人 refresh');
        assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: a.accessToken })).status, 200, 'A access 仍有效');
        assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: b.refreshToken } })).status, 200, 'B refresh 仍有效');
      }
    });

    await check('C-06 Refresh Token 已在黑名单中：登出幂等返回 200、不重复插行、Cookie 清除', async () => {
      const s = await login(uD);
      const first = await api({ method: 'POST', path: '/api/h5/auth/logout', body: { refreshToken: s.refreshToken } });
      assert.strictEqual(first.status, 200);
      const second = await api({ method: 'POST', path: '/api/h5/auth/logout', body: { refreshToken: s.refreshToken }, cookie: `refresh_token=${s.refreshToken}` });
      assert.strictEqual(second.status, 200, second.text);
      assert.strictEqual(second.json.success, true);
      assert.strictEqual(cookieClearsRefresh(second), true);
      assert.strictEqual(await blCount(jwt.decode(s.refreshToken).jti), 1, 'ON CONFLICT 幂等，仍仅 1 行');
      assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: s.refreshToken } })).status, 401);
    });

    await check('C-07 数据库撤销失败不得伪造登出成功：双 token 有效与 access 过期两种场景均 5xx 且未落库', async () => {
      const s1 = await login(uD);
      const r1 = await api({ method: 'POST', path: '/api/h5-faildb/auth/logout', token: s1.accessToken, body: { refreshToken: s1.refreshToken } });
      assert(r1.status >= 500, 'DB 写失败必须返回 5xx，实得 ' + r1.status);
      assert.strictEqual(r1.json.success, false);
      assert.strictEqual(await blCount(jwt.decode(s1.accessToken).jti), 0, '事务外单条多行 INSERT 原子失败，access 也不应半提交');
      assert.strictEqual(await blCount(jwt.decode(s1.refreshToken).jti), 0, 'refresh 也不应半提交');
      assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: s1.accessToken })).status, 200, 'access 未拉黑仍 200');

      const s2 = await login(uD);
      const r2 = await api({ method: 'POST', path: '/direct-fail/auth/logout', token: signAccess(uD), body: { refreshToken: s2.refreshToken } });
      assert(r2.status >= 500, 'access 过期但 refresh 撤销 DB 失败同样必须返回 5xx，实得 ' + r2.status);
      assert.strictEqual(r2.json.success, false);
      assert.strictEqual(await blCount(jwt.decode(s2.refreshToken).jti), 0);
      assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: s2.refreshToken } })).status, 200, '撤销失败时 refresh 不应被声称已注销');
    });

    await check('C-08 不降低现有认证/黑名单/账户禁用校验：正常双 token 登出后 access 401；禁用账户 refresh 403', async () => {
      const s = await login(uD);
      const out = await api({ method: 'POST', path: '/api/h5/auth/logout', token: s.accessToken, body: { refreshToken: s.refreshToken } });
      assert.strictEqual(out.status, 200);
      assert.strictEqual(out.json.success, true);
      assert.strictEqual(cookieClearsRefresh(out), true);
      assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: s.accessToken })).status, 401);

      const dis = await login(uDis);
      await dbPool.query('UPDATE public.users SET is_active = false WHERE id = $1', [uDis.id]);
      assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: dis.refreshToken } })).status, 403);
      assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: dis.accessToken })).status, 403);
    });
  } catch (fatal) {
    fail += 1;
    failures.push({ name: 'FATAL_SETUP', error: (fatal && fatal.stack) || String(fatal) });
    console.error('[FATAL]', fatal);
  } finally {
    try {
      if (userIds.length) await dbPool.query('DELETE FROM public.token_blacklist WHERE user_id = ANY($1::int[])', [userIds]);
      if (usernames.length) await dbPool.query('DELETE FROM public.login_attempts WHERE username = ANY($1::text[])', [usernames]);
      if (userIds.length) {
        await dbPool.query('DELETE FROM public.sys_operation_log WHERE user_id = ANY($1::int[])', [userIds]).catch(() => {});
        await dbPool.query('DELETE FROM public.users WHERE id = ANY($1::int[])', [userIds]);
      }
      if (empIds.length) await dbPool.query('DELETE FROM public.employee WHERE id = ANY($1::bigint[])', [empIds]);
    } catch (e) {
      console.error('cleanup warn:', e.message);
    }
    if (server) await new Promise((r) => server.close(r));
    await dbPool.end().catch(() => {});
    await configPool.end().catch(() => {});
  }

  console.log(`SUMMARY: total=${pass + fail} pass=${pass} fail=${fail} skip=0`);
  if (failures.length) console.log('FAILURES_DETAIL: ' + JSON.stringify(failures.map((f) => ({ name: f.name, error: f.error.split('\n')[0] })), null, 2));
  process.exit(fail === 0 ? 0 : 1);
})();
