#!/usr/bin/env node
/**
 * HSE-R05-CODE-REVIEW-FIX02 WP-C：H5 登出 Access Token 渠道校验与跨渠道隔离专项测试
 * 真实 PostgreSQL(test_hse_r05_fix02) + 真实 TCP HTTP + 真实 bcrypt 登录 + 真实 authMiddleware 黑名单/禁用校验。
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

const TEST_DB = process.env.FIX02_DB || 'test_hse_r05_fix02';
if (!TEST_DB.startsWith('test_')) throw new Error('仅允许 test_ 隔离测试库');
require('./r05-test-env.cjs').setupIsolatedEnv(TEST_DB, {
  HSE_ENFORCE_HTTPS: 'false',
});
delete process.env.DATABASE_URL;
process.env.DB_DATABASE = TEST_DB;
process.env.SERVE_DIST = '0';

const { authMiddleware, JWT_SECRET, JWT_REFRESH_SECRET } = require('../../server/middleware/auth');
const { pool: configPool } = require('../../server/config/db');
const { createH5AuthRouter } = require('../../server/routes/h5Auth');

const TAG = `R05C2_${process.pid}`;
const PASSWORD = 'TEST_ONLY_R05c2Fix#Pass2026';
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
  const extraJtis = new Set();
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
    app.use('/direct-fail/auth', createH5AuthRouter({ dbPool: failingPool }));
    app.get('/api/probe-auth', (req, res) => res.json({ ok: true, userId: req.user.id }));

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

    function signToken(payload, secret, opts) {
      const t = jwt.sign(payload, secret, opts);
      const d = jwt.decode(t);
      if (d && d.jti) extraJtis.add(d.jti);
      return t;
    }
    function signAccess(u, extra = {}, secret = JWT_SECRET, opts = { expiresIn: '1h' }) {
      const base = { id: u.id, username: u.username, role: 'grid_inspector', type: 'access', clientChannel: 'h5', ...extra };
      if (!Object.prototype.hasOwnProperty.call(extra, 'jti')) base.jti = crypto.randomUUID();
      else if (extra.jti === null) delete base.jti;
      return signToken(base, secret, opts);
    }
    function signRefresh(u, extra = {}) {
      return signToken({ id: u.id, username: u.username, type: 'refresh', clientChannel: 'h5', jti: crypto.randomUUID(), ...extra }, JWT_REFRESH_SECRET, { expiresIn: '1h' });
    }

    const blCount = async (jti) => Number((await dbPool.query('SELECT count(*)::int AS c FROM public.token_blacklist WHERE token_jti = $1', [jti])).rows[0].c);
    const jtiOf = (t) => jwt.decode(t).jti;

    await check('X-01 miniprogram Access + 同用户有效 H5 Refresh：Access 不撤销且探针仍 200，H5 Refresh 独立撤销', async () => {
      const s = await login(uA);
      const mpAccess = signAccess(uA, { clientChannel: 'miniprogram' });
      const r = await api({ method: 'POST', path: '/api/h5/auth/logout', token: mpAccess, body: { refreshToken: s.refreshToken } });
      assert.strictEqual(r.status, 200, r.text);
      assert.strictEqual(await blCount(jtiOf(mpAccess)), 0, 'miniprogram access jti 不得进入 token_blacklist');
      assert.strictEqual(await blCount(jtiOf(s.accessToken)), 0, '未提交的其它 H5 access 不受影响');
      assert.strictEqual(await blCount(jtiOf(s.refreshToken)), 1, '同请求有效 H5 refresh 应被撤销');
      assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: mpAccess })).status, 200, 'miniprogram access 未被误撤销');
      assert.strictEqual((await api({ method: 'POST', path: '/api/h5/auth/refresh', body: { refreshToken: s.refreshToken } })).status, 401);
    });

    await check('X-02 miniprogram Access(用户B) + 用户A H5 Refresh：不触发跨用户 403，不误撤 B 令牌，仅撤销 A 的 H5 Refresh', async () => {
      const a = await login(uA);
      const bMp = signAccess(uB, { clientChannel: 'miniprogram' });
      const bMpRefresh = signToken({ id: uB.id, type: 'refresh', clientChannel: 'miniprogram', jti: crypto.randomUUID() }, JWT_REFRESH_SECRET, { expiresIn: '1h' });
      const r = await api({ method: 'POST', path: '/api/h5/auth/logout', token: bMp, body: { refreshToken: a.refreshToken } });
      assert.strictEqual(r.status, 200, '非 H5 access 视为无效 access，不应按跨用户双 H5 令牌拒绝: ' + r.text);
      assert.strictEqual(await blCount(jtiOf(bMp)), 0);
      assert.strictEqual(await blCount(jtiOf(bMpRefresh)), 0);
      assert.strictEqual(await blCount(jtiOf(a.refreshToken)), 1);

      const r2 = await api({ method: 'POST', path: '/api/h5/auth/logout', token: bMp, body: { refreshToken: bMpRefresh } });
      assert.strictEqual(r2.status, 200, r2.text);
      assert.strictEqual(await blCount(jtiOf(bMp)), 0);
      assert.strictEqual(await blCount(jtiOf(bMpRefresh)), 0, 'miniprogram refresh 渠道不符不得撤销');
      assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: bMp })).status, 200);
      void a;
    });

    await check('X-03 缺失 clientChannel 或错误渠道(pc/miniapp/空串) Access：绝不作为 H5 有效令牌撤销', async () => {
      for (const ch of [undefined, 'pc', 'miniapp', '']) {
        const extra = ch === undefined ? {} : { clientChannel: ch };
        if (ch === undefined) extra.clientChannel = undefined;
        // 构造对象时显式删除键
        const payload = { id: uB.id, username: uB.username, type: 'access', jti: crypto.randomUUID() };
        if (ch !== undefined) payload.clientChannel = ch;
        void extra;
        const tok = signToken(payload, JWT_SECRET, { expiresIn: '1h' });
        const s = await login(uB);
        const r = await api({ method: 'POST', path: '/api/h5/auth/logout', token: tok, body: { refreshToken: s.refreshToken } });
        assert.strictEqual(r.status, 200, `channel=${String(ch)}: ` + r.text);
        assert.strictEqual(await blCount(jtiOf(tok)), 0, `channel=${String(ch)} access 不应入库黑名单`);
        assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: tok })).status, 200, `channel=${String(ch)} access 仍可通过 authMiddleware`);
        assert.strictEqual(await blCount(jtiOf(s.refreshToken)), 1, '同请求有效 H5 refresh 仍被撤销');
      }
    });

    await check('X-04 伪造签名、过期、错误类型(type=refresh)、无 jti 的 Access：均不作为有效 H5 Access 撤销', async () => {
      const forged = signAccess(uC, { clientChannel: 'h5' }, JWT_SECRET + '-wrong');
      const expired = signToken({ id: uC.id, type: 'access', clientChannel: 'h5', jti: crypto.randomUUID(), exp: Math.floor(Date.now() / 1000) - 10 }, JWT_SECRET);
      const wrongType = signAccess(uC, { type: 'refresh' });
      const noJti = signAccess(uC, { jti: null });
      const h5S = await login(uC);
      const h5Jti = jtiOf(h5S.accessToken);

      for (const [label, tok] of [['伪造签名', forged], ['过期', expired], ['错误类型', wrongType], ['无jti', noJti]]) {
        const s = await login(uC);
        const r = await api({ method: 'POST', path: '/api/h5/auth/logout', token: tok, body: { refreshToken: s.refreshToken } });
        assert.strictEqual(r.status, 200, `${label}: ` + r.text);
        const dj = jwt.decode(tok);
        if (dj && dj.jti) assert.strictEqual(await blCount(dj.jti), 0, `${label} jti 不得黑名单`);
        assert.strictEqual(await blCount(jtiOf(s.refreshToken)), 1, `${label} 时有效 H5 refresh 仍独立撤销`);
        if (['伪造签名', '过期', '错误类型'].includes(label)) {
          assert.strictEqual((await api({ method: 'GET', path: '/api/probe-auth', token: tok })).status, 401, `${label} 本就非有效认证令牌，探针应为 401`);
        }
      }
      assert.strictEqual(await blCount(h5Jti), 0, '未参与登出的其它 H5 access 不被误撤');
    });

    await check('X-05 有效 H5 双令牌同用户：两者都撤销、Cookie 清除；不同用户：403 且双方均不撤销', async () => {
      const s = await login(uA);
      const ok = await api({ method: 'POST', path: '/api/h5/auth/logout', token: s.accessToken, body: { refreshToken: s.refreshToken } });
      assert.strictEqual(ok.status, 200, ok.text);
      assert.strictEqual(cookieClearsRefresh(ok), true);
      assert.strictEqual(await blCount(jtiOf(s.accessToken)), 1);
      assert.strictEqual(await blCount(jtiOf(s.refreshToken)), 1);

      const a = await login(uA);
      const b = await login(uB);
      const bad = await api({ method: 'POST', path: '/api/h5/auth/logout', token: a.accessToken, body: { refreshToken: b.refreshToken } });
      assert.strictEqual(bad.status, 403, bad.text);
      assert.strictEqual(bad.json.errorCode, 'TOKEN_USER_MISMATCH');
      assert.strictEqual(await blCount(jtiOf(a.accessToken)), 0);
      assert.strictEqual(await blCount(jtiOf(b.refreshToken)), 0);
    });

    await check('X-06 Access 缺失或过期 + 有效 H5 Refresh（请求体与 Cookie）：Refresh 独立撤销并清 Cookie', async () => {
      for (const mode of ['missing', 'expired', 'cookie']) {
        const s = await login(uC);
        const access = mode === 'missing' ? undefined : signToken({ id: uC.id, type: 'access', clientChannel: 'h5', jti: crypto.randomUUID(), exp: Math.floor(Date.now() / 1000) - 10 }, JWT_SECRET);
        const viaCookie = mode === 'cookie';
        const r = await api({
          method: 'POST', path: '/api/h5/auth/logout', token: access,
          body: viaCookie ? {} : { refreshToken: s.refreshToken },
          cookie: viaCookie ? `refresh_token=${encodeURIComponent(s.refreshToken)}` : undefined,
        });
        assert.strictEqual(r.status, 200, `${mode}: ` + r.text);
        assert.strictEqual(cookieClearsRefresh(r), true);
        assert.strictEqual(await blCount(jtiOf(s.refreshToken)), 1);
      }
    });

    await check('X-07 数据库撤销失败：Access-only、Refresh-only、双令牌均返回 5xx 且不清 Cookie、不部分落库', async () => {
      const s1 = await login(uA);
      const r1 = await api({ method: 'POST', path: '/api/h5-faildb/auth/logout', token: s1.accessToken, body: {} });
      assert(r1.status >= 500, r1.text);
      assert.strictEqual(cookieClearsRefresh(r1), false, 'Access-only DB 撤销失败不得清 Cookie');
      assert.strictEqual(await blCount(jtiOf(s1.accessToken)), 0);

      const s2 = await login(uA);
      const r2 = await api({ method: 'POST', path: '/direct-fail/auth/logout', body: { refreshToken: s2.refreshToken } });
      assert(r2.status >= 500, r2.text);
      assert.strictEqual(cookieClearsRefresh(r2), false, 'Refresh-only DB 撤销失败不得清 Cookie');
      assert.strictEqual(await blCount(jtiOf(s2.refreshToken)), 0);

      const s3 = await login(uA);
      const r3 = await api({ method: 'POST', path: '/api/h5-faildb/auth/logout', token: s3.accessToken, body: { refreshToken: s3.refreshToken } });
      assert(r3.status >= 500, r3.text);
      assert.strictEqual(cookieClearsRefresh(r3), false, '双令牌 DB 撤销失败不得清 Cookie');
      assert.strictEqual(await blCount(jtiOf(s3.accessToken)), 0);
      assert.strictEqual(await blCount(jtiOf(s3.refreshToken)), 0);
    });
  } catch (fatal) {
    fail += 1;
    failures.push({ name: 'FATAL_SETUP', error: (fatal && fatal.stack) || String(fatal) });
    console.error('[FATAL]', fatal);
  } finally {
    try {
      const jtiArr = [...extraJtis];
      if (userIds.length) await dbPool.query('DELETE FROM public.token_blacklist WHERE user_id = ANY($1::int[])', [userIds]);
      if (jtiArr.length) await dbPool.query('DELETE FROM public.token_blacklist WHERE token_jti = ANY($1::text[])', [jtiArr]).catch(() => {});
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
