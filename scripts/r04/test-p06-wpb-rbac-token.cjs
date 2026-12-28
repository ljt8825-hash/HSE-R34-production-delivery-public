/**
 * HSE-R04-P06 WP-B：接口权限体系深化与 JWT 权限新鲜度 —— 真实 HTTP + 真实 PG + 真实 JWT 测试（零 auth stub）。
 *
 * 运行库红线：
 *   - 仅允许连接 test_hse_r04_p06_wpb（或 R04_TEST_DB 显式指定且以 test_hse_r04_p06_ 开头的本机库）。
 *   - 启动即断言外部 Pool 与 server/config/db pool 的 current_database() 严格一致且匹配上述前缀。
 *   - 测试 seed 全部限定 wp6b_ / wp6b- / TEST_P06B_ 前缀，测试结束（含异常 finally）全量清理并核验守恒。
 *
 * 真实链路：
 *   真实 TCP HTTP（http.createServer 监听 127.0.0.1 随机端口）→ 全局 authMiddleware（验签/jti 黑名单/实时 users.is_active 与 role）
 *   → mobileAuthGuard（users.employee_id → employee 未软删 + wechat_user_bindings active + bound_at/iat 闭环）
 *   → requireRouteAccess / apiPermissionGuard / requirePcRouteAccess（统一权限码 + 角色矩阵）
 *   → 既有 mobileV1R04Read / mobileV1Profile / mobileV1Attachments / mobileV1Activities / hseV1AdminRead / auth / wechatAuth 路由。
 *
 * 测试集分三套视图：
 *   1) baselineApp = 未修改的 server/app.js 原样导出（验证基线挂载与 R04 既有 requireRouteAccess 零回归）；
 *   2) previewApp  = 精确复刻集成区接线后的应用（mobileV1 链路在 mobileAuthGuard 后插 apiPermissionGuard；PC /api/hse/v1 插 apiPermissionGuard）；
 *   3) probeApp   = 专测 requireRouteAccess / requirePcRouteAccess / apiPermissionGuard 边界（仅 req.actor、身份冲突、BLOCKED 短路探针等，auth 本身仍走真实 authMiddleware/mobileAuthGuard）。
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { createRequire } = require('module');

const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'));
const express = serverRequire('express');
const supertest = serverRequire('supertest');
const bcryptjs = serverRequire('bcryptjs');
const jwt = serverRequire('jsonwebtoken');
const { Pool } = serverRequire('pg');

const EXPECTED_DB = process.env.R04_TEST_DB || 'test_hse_r04_p06_wpb';
if (!EXPECTED_DB.startsWith('test_hse_r04_p06_') || EXPECTED_DB === 'test_hse_r04_p05_01') {
  throw new Error('[WPB-TEST-FATAL] 非法测试库名（必须 test_hse_r04_p06_ 开头且非 P05 库）: ' + EXPECTED_DB);
}

process.env.NODE_ENV = 'test';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '5432';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = EXPECTED_DB;
process.env.DB_DATABASE = EXPECTED_DB;
process.env.DB_PASSWORD = 'TEST_ONLY_wp6b-local-trust-placeholder';
process.env.JWT_SECRET = 'TEST_ONLY_wp6b-jwt-secret-key-for-isolated-e2e-only-0123456789abcdef';
process.env.JWT_REFRESH_SECRET = 'TEST_ONLY_wp6b-refresh-secret-key-for-isolated-e2e-only-0123456789abcd';
process.env.JWT_ACCESS_EXPIRES_IN = '2h';
process.env.ATTACHMENT_STORAGE_DRIVER = 'mock';
process.env.WX_MINIPROGRAM_SECRET = '';
process.env.FEISHU_SYNC_ENABLED = 'false';
process.env.RATE_LIMIT_MAX_REQUESTS = '1000000';
process.env.RATE_LIMIT_BI_MAX = '1000000';
process.env.RATE_LIMIT_IOT_MAX = '1000000';

const { authMiddleware, requireRole, generateAccessToken, generateRefreshToken, JWT_SECRET, ROLE_PERMISSIONS_MAP } =
  require('../../server/middleware/auth');
const { mobileAuthGuard } = require('../../server/middleware/mobileAuth');
const {
  ROUTE_RBAC_MATRIX, PC_ROUTE_RBAC_MATRIX, BLOCKED_WRITE_MATRIX, MODULE_DEFINED_PERMISSIONS,
  UNIFIED_PERMISSION_MAP, requireRouteAccess, requirePcRouteAccess, apiPermissionGuard,
} = require('../../server/middleware/routeRbac');
const { MOBILE_ROLE_DEFAULT_PERMISSIONS, WECHAT_APPID } = require('../../server/constants/r03Contracts');

const authRoutes = require('../../server/routes/auth');
const wechatAuthRoutes = require('../../server/routes/wechatAuth');
const mobileV1Router = require('../../server/routes/mobileV1');
const mobileV1Profile = require('../../server/routes/mobileV1Profile');
const mobileV1Attachments = require('../../server/routes/mobileV1Attachments');
const mobileV1Activities = require('../../server/routes/mobileV1Activities');
const mobileV1R04Read = require('../../server/routes/mobileV1R04Read');
const hseV1AdminRead = require('../../server/routes/hseV1AdminRead');
const baselineApp = require('../../server/app');

const PASSWORD = 'TEST_ONLY_Wp6bRealPass!2026';
const RESULTS = [];
const LEAK_STATS = { checked401403: 0 };
const LEAK_KEYWORDS = ['password', 'sql', 'stack', 'jwt_secret', 'connectionstring', 'password_hash'];

function assertNoLeak(body, context) {
  const s = JSON.stringify(body == null ? {} : body).toLowerCase();
  for (const kw of LEAK_KEYWORDS) {
    assert(!s.includes(kw), `${context || ''} 响应泄漏敏感关键词 ${kw}: ` + s.slice(0, 200));
  }
  assert(!s.includes(JWT_SECRET.toLowerCase()), `${context || ''} 响应泄漏 JWT_SECRET`);
  assert(!s.includes('postgres://'), `${context || ''} 响应泄漏连接串`);
}

async function test(idAndName, fn) {
  try {
    await fn();
    RESULTS.push(['PASS', idAndName]);
    console.log(`  PASS  ${idAndName}`);
  } catch (e) {
    RESULTS.push(['FAIL', idAndName + ' :: ' + (e && e.message)]);
    console.log(`  FAIL  ${idAndName}\n        ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n        ') : e}`);
  }
}

/** 路由运行时枚举：按 router 对象身份精确识别挂载前缀（不猜 regexp） */
function enumerateMountedRoutes() {
  const subMounts = new Map([
    [mobileV1Profile, ''],
    [mobileV1Attachments, '/attachments'],
    [mobileV1Activities, '/activities'],
    [mobileV1R04Read, ''],
  ]);
  const subFiles = new Map([
    [mobileV1Profile, 'server/routes/mobileV1Profile.js'],
    [mobileV1Attachments, 'server/routes/mobileV1Attachments.js'],
    [mobileV1Activities, 'server/routes/mobileV1Activities.js'],
    [mobileV1R04Read, 'server/routes/mobileV1R04Read.js'],
  ]);
  const repoRoot = path.resolve(__dirname, '..', '..');
  const out = [];
  for (const layer of mobileV1Router.stack) {
    if (layer.route) continue;
    if (!subMounts.has(layer.handle)) continue;
    const prefix = subMounts.get(layer.handle);
    const fileRel = subFiles.get(layer.handle);
    const lines = fs.readFileSync(path.join(repoRoot, fileRel), 'utf8').split(/\r?\n/);
    for (const rl of layer.handle.stack) {
      if (!rl.route) continue;
      for (const m of Object.keys(rl.route.methods)) {
        const method = m.toUpperCase();
        const rawPath = rl.route.path === '/' && prefix ? prefix : (prefix + rl.route.path) || '/';
        const needle = `${method.toLowerCase()}('${rl.route.path}'`;
        const lineIdx = lines.findIndex((ln) => ln.includes(needle));
        out.push({
          area: 'mobile',
          method,
          fullPath: '/api/mobile/v1' + rawPath,
          relPath: rawPath,
          file: fileRel,
          line: lineIdx >= 0 ? lineIdx + 1 : -1,
          routeKey: rawPath === '/' ? '' : rawPath.slice(1),
        });
      }
    }
  }
  for (const layer of hseV1AdminRead.stack) {
    if (!layer.route) continue;
    const fileRel = 'server/routes/hseV1AdminRead.js';
    const lines = fs.readFileSync(path.join(repoRoot, fileRel), 'utf8').split(/\r?\n/);
    for (const m of Object.keys(layer.route.methods)) {
      const method = m.toUpperCase();
      const relPath = layer.route.path;
      const needle = `${method.toLowerCase()}('${relPath}'`;
      const lineIdx = lines.findIndex((ln) => ln.includes(needle));
      out.push({
        area: 'hse',
        method,
        fullPath: '/api/hse/v1' + relPath,
        relPath,
        file: fileRel,
        line: lineIdx >= 0 ? lineIdx + 1 : -1,
        routeKey: relPath.slice(1),
      });
    }
  }
  return out;
}

function findEntryInMatrix(area, method, relPath) {
  const src = area === 'mobile' ? ROUTE_RBAC_MATRIX : PC_ROUTE_RBAC_MATRIX;
  const cleanRel = relPath.length > 1 ? relPath.replace(/\/+$/, '') : relPath;
  const literalHit = Object.values(src).find((e) => e.method === method && e.path === cleanRel && !e.path.includes(':'));
  if (literalHit) return literalHit;
  return Object.values(src).find((e) => e.method === method && matchPattern(e.path, cleanRel)) || null;
}

function matchPattern(pattern, subPath) {
  const p = pattern === '/' ? [] : pattern.slice(1).split('/');
  const s = subPath === '/' || subPath === '' ? [] : subPath.slice(1).split('/');
  if (p.length !== s.length) return false;
  return p.every((seg, i) => (seg.startsWith(':') ? !!s[i] : seg === s[i]));
}

// ── 构建测试用真实应用（auth 全真实中间件，零桩） ──
function buildPreviewApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', authMiddleware); // 与 app.js:253 完全一致
  app.use('/api/auth', authRoutes);
  app.use('/api/wechat-auth', wechatAuthRoutes);

  // 集成区接线预览：精确复刻 mobileV1.js 顺序，在 mobileAuthGuard 之后插入 apiPermissionGuard
  const mobilePreview = express.Router();
  mobilePreview.use(mobileAuthGuard);
  mobilePreview.use(apiPermissionGuard);
  mobilePreview.use('/', mobileV1Profile);
  mobilePreview.use('/attachments', mobileV1Attachments);
  mobilePreview.use('/activities', mobileV1Activities);
  mobilePreview.use('/', mobileV1R04Read);
  app.use('/api/mobile/v1', mobilePreview);

  // PC 预览：保持 app.js 的 requireRole('admin','hse_manager')，同时验证权限码守卫
  app.use('/api/hse/v1', authMiddleware, requireRole('admin', 'hse_manager'), apiPermissionGuard, hseV1AdminRead);
  return app;
}

function buildPcGuardOnlyApp() {
  const app = express();
  app.use(express.json());
  // 刻意不加 requireRole('admin','hse_manager')，纯验证 apiPermissionGuard 在 PC 上的权限码/角色能力
  app.use('/api/hse/v1', authMiddleware, apiPermissionGuard, hseV1AdminRead);
  return app;
}

function buildProbeApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // 1. 真实认证 + 真实 mobileAuthGuard 后，模拟下游仅保留 req.actor（非伪造身份，身份由真实守卫解析后仅删 req.user 引用）
  app.use('/actor-only', authMiddleware, mobileAuthGuard, (req, _res, next) => { delete req.user; next(); });
  app.get('/actor-only/patrol', requireRouteAccess('patrol/records'), (_req, res) => res.json({ ok: true }));
  app.get('/actor-only/edu', requireRouteAccess('edu/status'), (_req, res) => res.json({ ok: true }));

  // 2. 真实认证 + 真实 mobileAuthGuard 后，测试 req.user 与 req.actor 角色冲突 fail-closed（负向场景模拟）
  app.use('/conflict', authMiddleware, mobileAuthGuard, (req, _res, next) => { req.user = { ...req.user, role: 'admin' }; next(); });
  app.get('/conflict/patrol', requireRouteAccess('patrol/records'), (_req, res) => res.json({ ok: true }));

  // 3. 无 req.user / 无 req.actor 直接命中 requireRouteAccess（兼容 P05 H-08）
  app.get('/bare/edu', requireRouteAccess('edu/status'), (_req, res) => res.json({ ok: true }));

  // 4. requirePcRouteAccess 真实 HTTP 验证
  app.get('/pc/training', authMiddleware, requirePcRouteAccess('training/activities'), (req, res) => res.json({ ok: true, role: req.user.role }));
  app.get('/pc/hazard', authMiddleware, requirePcRouteAccess('hazard/list'), (req, res) => res.json({ ok: true, role: req.user.role }));

  // 5. BLOCKED 写端点短路探针：若 guard 误放，probeHit 会自增并返回 299/200
  let probeHits = 0;
  app.get('/probe-hits', (_req, res) => res.json({ probeHits }));
  app.post('/api/mobile/v1/patrol/records', authMiddleware, apiPermissionGuard, (_req, res) => { probeHits++; res.status(201).json({ ok: true }); });
  app.post('/api/mobile/v1/hazard/123/review', authMiddleware, apiPermissionGuard, (_req, res) => { probeHits++; res.status(201).json({ ok: true }); });
  return app;
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 10 });

  const { pool: serverPool } = require('../../server/config/db');

  const previewApp = buildPreviewApp();
  const pcGuardOnlyApp = buildPcGuardOnlyApp();
  const probeApp = buildProbeApp();

  const servers = [];
  function wrapHttpClient(rawClient) {
    const wrapped = {};
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      wrapped[m] = (url) => {
        const t = rawClient[m](url);
        const origThen = t.then.bind(t);
        t.then = (onF, onR) => origThen((res) => {
          if (res.status === 401 || res.status === 403) {
            LEAK_STATS.checked401403 += 1;
            assertNoLeak(res.body, `HTTP ${m.toUpperCase()} ${url} → ${res.status}`);
          } else if (res.status >= 400) {
            assertNoLeak(res.body, `HTTP ${m.toUpperCase()} ${url} → ${res.status}(err)`);
          }
          return onF ? onF(res) : res;
        }, onR);
        return t;
      };
    }
    return wrapped;
  }
  async function listen(app) {
    const srv = http.createServer(app);
    await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
    servers.push(srv);
    return wrapHttpClient(supertest(srv));
  }
  const baselineHttp = await listen(baselineApp);
  const previewHttp = await listen(previewApp);
  const pcGuardOnlyHttp = await listen(pcGuardOnlyApp);
  const probeHttp = await listen(probeApp);

  const userIds = {};
  const tokens = {}; // key -> { accessToken, refreshToken }
  const seededActivityIds = new Set();

  async function cleanupAll() {
    // 先清理引用 users/employee 的业务行，再删 binding、用户、员工（仅本套件前缀）
    const userIdRows = await pool.query("SELECT id FROM users WHERE username LIKE 'wp6b_%'");
    const ids = userIdRows.rows.map((r) => r.id);
    const empRows = await pool.query("SELECT id FROM employee WHERE employee_code LIKE 'TEST_P06B_%'");
    const empIds = empRows.rows.map((r) => Number(r.id));

    await pool.query("DELETE FROM pg_sync_outbox WHERE aggregate_type='activity' AND aggregate_id IN (SELECT id FROM training_activity_records WHERE client_request_id LIKE 'wp6b-%')").catch(() => {});
    if (seededActivityIds.size) {
      await pool.query('DELETE FROM pg_sync_outbox WHERE aggregate_type=$1 AND aggregate_id = ANY($2::bigint[])', ['activity', Array.from(seededActivityIds)]).catch(() => {});
    }
    await pool.query("DELETE FROM biz_attachments WHERE uploader_user_id = ANY($1::int[]) OR object_key LIKE '%wp6b%'", [ids.length ? ids : [0]]).catch(() => {});
    await pool.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wp6b-%' OR record_no LIKE 'WP6B%'").catch(() => {});
    await pool.query("DELETE FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wp6b-%'").catch(() => {});
    await pool.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wp6b-%'").catch(() => {});
    await pool.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wp6b-%'").catch(() => {});
    await pool.query('DELETE FROM r04_hazard_transition_audit WHERE hazard_id = 990601').catch(() => {});
    await pool.query("DELETE FROM sys_operation_log WHERE username LIKE 'wp6b_%'").catch(() => {});
    await pool.query("DELETE FROM login_attempts WHERE username LIKE 'wp6b_%'").catch(() => {});
    if (ids.length) {
      await pool.query('DELETE FROM token_blacklist WHERE user_id = ANY($1::int[])', [ids]).catch(() => {});
      await pool.query('DELETE FROM wechat_user_bindings WHERE user_id = ANY($1::int[])', [ids]).catch(() => {});
    }
    await pool.query("DELETE FROM wechat_user_bindings WHERE openid LIKE 'wp6b_openid_%'").catch(() => {});
    await pool.query("DELETE FROM users WHERE username LIKE 'wp6b_%'").catch(() => {});
    if (empIds.length) {
      await pool.query('DELETE FROM r04_induction_records WHERE employee_id = ANY($1::bigint[])', [empIds]).catch(() => {});
      await pool.query('DELETE FROM r04_grid_inspection_records WHERE inspector_employee_id = ANY($1::bigint[])', [empIds]).catch(() => {});
      await pool.query('DELETE FROM r04_three_violation_records WHERE driver_id = ANY($1::bigint[]) OR violator_employee_id = ANY($1::bigint[])', [empIds]).catch(() => {});
    }
    await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_P06B_%'").catch(() => {});
  }

  let exitCode = 0;
  try {
    // ══════════════ M 组：矩阵与路由完整性 ══════════════
    await test('M-01 连接身份红线：外部 pool 与 server pool 均落在 test_hse_r04_p06_* 隔离库', async () => {
      const r1 = (await pool.query('SELECT current_database() AS db, inet_server_addr()::text AS ip')).rows[0];
      const r2 = (await serverPool.query('SELECT current_database() AS db')).rows[0];
      assert.strictEqual(r1.db, EXPECTED_DB);
      assert.strictEqual(r2.db, EXPECTED_DB);
      assert(r1.db.startsWith('test_hse_r04_p06_'));
      for (const bad of ['hse_db', 'ningjin_hse', 'safety_dashboard', 'test_hse_r04_p05_01']) {
        assert(!r1.db.startsWith(bad), '不得连接非本线测试库 ' + bad);
      }
    });

    await test('M-02 运行时枚举全部已挂载 mobile(15) + hse(6，含 WP-C 集成新增 3 条) 路由：矩阵非空正式权限码、roles/scope 合规、源码行号真实', async () => {
      const routes = enumerateMountedRoutes();
      const mobileRoutes = routes.filter((r) => r.area === 'mobile');
      const hseRoutes = routes.filter((r) => r.area === 'hse');
      console.log('        [运行时挂载清单]');
      for (const r of routes) console.log(`          ${r.method.padEnd(6)} ${r.fullPath.padEnd(46)} ${r.file}:${r.line}  [matrixKey=${r.area === 'hse' ? 'PC:' + r.routeKey : r.routeKey}]`);
      assert.strictEqual(mobileRoutes.length, 15, 'mobileV1 已挂载路由应为 15 条，实际 ' + mobileRoutes.length);
      assert.strictEqual(hseRoutes.length, 6, 'hseV1AdminRead 已挂载路由应为 6 条（P06 WP-C 新增巡查/三违列表/详情后）');
      assert.strictEqual(Object.keys(ROUTE_RBAC_MATRIX).length, mobileRoutes.length, 'mobile 矩阵键数应与已挂载数一致');
      assert.strictEqual(Object.keys(PC_ROUTE_RBAC_MATRIX).length, hseRoutes.length, 'PC 矩阵键数应与已挂载数一致（P06 集成后 6/6）');

      for (const r of routes) {
        assert(r.line > 0, `未定位到源文件行号: ${r.file} ${r.routeKey}`);
        const entry = findEntryInMatrix(r.area, r.method, r.relPath);
        assert(entry, `矩阵未覆盖已挂载路由: ${r.method} ${r.fullPath}`);
        assert.strictEqual(typeof entry.permission, 'string', r.fullPath + ' permission 必须为字符串');
        assert(/^[a-z][a-z0-9-]*(?::[a-z0-9-]+)+$/.test(entry.permission), r.fullPath + ' permission 非正式权限码: ' + entry.permission);
        assert(!/[一-龥]/.test(entry.permission), r.fullPath + ' permission 含中文占位');
        assert(Array.isArray(entry.roles) && entry.roles.length > 0, r.fullPath + ' roles 为空');
        assert(entry.roles.every((role) => Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS_MAP, role)), r.fullPath + ' roles 含无效角色');
        assert(typeof entry.scope === 'string' && entry.scope.length > 0 && entry.scope !== 'ALL_AUTHENTICATED', r.fullPath + ' scope 含糊');
      }
    });

    await test('M-03 两套权限 map 盘点一致 + safety_manager 零出现（矩阵/代码）', async () => {
      const matrixObj = { ROUTE_RBAC_MATRIX, PC_ROUTE_RBAC_MATRIX, BLOCKED_WRITE_MATRIX, MODULE_DEFINED_PERMISSIONS };
      assert(!JSON.stringify(matrixObj).includes('safety_manager'), '矩阵中不得出现 safety_manager');
      const rbacSrc = fs.readFileSync(path.resolve(__dirname, '..', '..', 'server', 'middleware', 'routeRbac.js'), 'utf8');
      assert(!rbacSrc.includes('safety_manager'), 'routeRbac.js 代码中不得出现 safety_manager');
      assert.strictEqual(Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS_MAP, 'safety_manager'), false);
      for (const [role, perms] of Object.entries(MOBILE_ROLE_DEFAULT_PERMISSIONS)) {
        for (const p of perms) {
          assert(ROLE_PERMISSIONS_MAP[role] && ROLE_PERMISSIONS_MAP[role].includes(p), `auth.js map 漏了契约权限 ${role}:${p}`);
          assert(UNIFIED_PERMISSION_MAP[role].includes(p), `统一 map 漏了契约权限 ${role}:${p}`);
        }
      }
      for (const [code, spec] of Object.entries(MODULE_DEFINED_PERMISSIONS)) {
        assert(/^[a-z][a-z0-9-]*(?::[a-z0-9-]+)+$/.test(code), '模块权限码格式不合法 ' + code);
        for (const r of spec.roles) assert(UNIFIED_PERMISSION_MAP[r].includes(code), `统一 map 未给 ${r} 授予 ${code}`);
      }
    });

    await test('M-04 未登记 routeKey 在 requireRouteAccess / requirePcRouteAccess 启动期抛错（fail-fast 不默许放行）', async () => {
      assert.throws(() => requireRouteAccess('__no_such_mobile_route__'), /权限矩阵缺少路由定义/);
      assert.throws(() => requirePcRouteAccess('__no_such_pc_route__'), /PC 权限矩阵缺少路由定义/);
    });

    await test('M-05 真实 app.js 挂载核对：/api 全局 authMiddleware 位于 mobile/v1 与 hse/v1 之前；无 Token 401', async () => {
      const stack = baselineApp._router.stack;
      const authIdx = stack.findIndex((l) => l.handle === authMiddleware && l.regexp && l.regexp.source.includes('api'));
      const mIdx = stack.findIndex((l) => l.handle === mobileV1Router);
      const hIdx = stack.findIndex((l) => l.handle === hseV1AdminRead);
      assert(authIdx > 0 && mIdx > authIdx && hIdx > authIdx, `app.js 挂载顺序异常: auth=${authIdx}, mobile=${mIdx}, hse=${hIdx}`);
      const r1 = await baselineHttp.get('/api/mobile/v1/me');
      assert.strictEqual(r1.status, 401);
      const r2 = await baselineHttp.get('/api/hse/v1/training/activities');
      assert.strictEqual(r2.status, 401);
    });

    // ══════════════ 预清理 + Seed ══════════════
    await cleanupAll();
    await pool.query('DROP TABLE IF EXISTS public.hazards_fixture_wpb');

    const pwdHash = bcryptjs.hashSync(PASSWORD, 10);
    const empA = Number((await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_P06B_EMP_A','WP6B员工甲','宁津测试甲镇') RETURNING id")).rows[0].id);
    const empB = Number((await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_P06B_EMP_B','WP6B员工乙','宁津测试乙镇') RETURNING id")).rows[0].id);
    const empDel = Number((await pool.query("INSERT INTO employee (employee_code, name, department, is_deleted) VALUES ('TEST_P06B_EMP_DEL','WP6B软删员工','宁津测试甲镇', true) RETURNING id")).rows[0].id);

    async function seedUser(key, role, employeeId, opts = {}) {
      const department = opts.department !== undefined ? opts.department : (employeeId === empB ? '宁津测试乙镇' : '宁津测试甲镇');
      const uid = Number((await pool.query(
        'INSERT INTO users (username, password_hash, real_name, role, department, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        ['wp6b_' + key, pwdHash, 'WP6B-' + key, role, department, employeeId, opts.active !== false]
      )).rows[0].id);
      userIds[key] = uid;
      const shouldBind = opts.bind !== false && employeeId != null;
      if (shouldBind) {
        const bEmp = opts.bindEmpId !== undefined ? opts.bindEmpId : employeeId;
        await pool.query(
          `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
           VALUES ($1,$2,$3,$4,$5,'admin_manual', now() - interval '2 hours', now())`,
          [WECHAT_APPID, 'wp6b_openid_' + key, uid, bEmp, opts.bindStatus || 'active']
        );
      }
      return uid;
    }

    // 9 个契约有效角色（全部绑定 empA）
    const ALL_ROLES = ['system_admin', 'admin', 'hse_manager', 'township_manager', 'manager', 'production', 'group_admin', 'viewer', 'grid_inspector'];
    for (const role of ALL_ROLES) await seedUser('role_' + role, role, empA);
    // 乙员工/乙乡镇账号（跨人/跨乡镇对照）
    await seedUser('gi_b', 'grid_inspector', empB);
    await seedUser('tm_b', 'township_manager', empB);
    // 专用动态测试账号
    await seedUser('stale_down', 'admin', empA);           // 高→低降级
    await seedUser('stale_up', 'viewer', empA);            // 低→高升级
    await seedUser('unknown_role', 'viewer', empA);        // 未知角色
    await seedUser('bad_sm_role', 'viewer', empA);         // 负向角色测试（仅负向输入）
    await seedUser('disable_me', 'production', empA);      // 禁用测试
    await seedUser('delete_me', 'production', empA);       // 删除测试
    await seedUser('logout_me', 'production', empA);       // 登出黑名单
    await seedUser('unbind_self', 'production', empA);     // 自助解绑（不带 refreshToken）
    await seedUser('unbind_admin', 'production', empA);    // 管理员解绑（token 未拉黑）
    await seedUser('rebind_user', 'production', empA);     // 重绑后旧 token 仍失效
    await seedUser('nobind', 'production', empA, { bind: false });
    await seedUser('noemp', 'production', null, { bind: false });
    await seedUser('empdel', 'production', empDel, { bind: false });
    // empdel 绑定 active 但 employee.is_deleted=true：直接插入绑定验证 employee 软删闭环
    await pool.query(
      `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
       VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '2 hours', now())`,
      [WECHAT_APPID, 'wp6b_openid_empdel', userIds.empdel, empDel]
    );
    await seedUser('mism', 'production', empB, { bindEmpId: empA }); // 绑定员工与账号员工不一致
    await seedUser('refresh_role', 'admin', empA);         // refresh 角色新鲜度
    await seedUser('prod_act', 'production', empA, { department: '宁津测试甲镇' }); // 活动提交契约
    await seedUser('gi_second', 'grid_inspector', empA);   // 附件他人访问测试

    // 业务 seed：甲乙巡查、三违、入职、隐患审计、培训活动
    await pool.query(
      `INSERT INTO r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES
       ('wp6b-ins-A1','TX001',$1,now(),'WP6B甲巡查1'), ('wp6b-ins-A2','TX001',$1,now(),'WP6B甲巡查2'), ('wp6b-ins-B1','TX002',$2,now(),'WP6B乙巡查1')`,
      [empA, empB]
    );
    const tvRows = (await pool.query(
      `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id, review_status) VALUES
       ('wp6b-tv-A','TX001',now(),$1,$1,'pending'), ('wp6b-tv-B','TX002',now(),$2,$2,'pending') RETURNING id, client_request_id`,
      [empA, empB]
    )).rows;
    const tvIdA = Number(tvRows.find((r) => r.client_request_id === 'wp6b-tv-A').id);
    const tvIdB = Number(tvRows.find((r) => r.client_request_id === 'wp6b-tv-B').id);
    await pool.query(
      `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at, approval_status) VALUES
       ('wp6b-ind-A',$1,'TX001',now(),'pending'), ('wp6b-ind-B',$2,'TX002',now(),'approved')`,
      [empA, empB]
    );
    await pool.query(
      `INSERT INTO r04_hazard_transition_audit (hazard_id, seq, from_status, to_status, actor_employee_id, comment) VALUES
       (990601, 1, 'discovered', 'processing', $1, 'wp6b audit seed')`,
      [empA]
    );
    const actSeed = (await pool.query(
      `INSERT INTO training_activity_records (client_request_id, record_no, batch_no, activity_kind, state_code, town, month, train_date, submitter_employee_id, submitter_name, submitter_dept, review_status)
       VALUES ('wp6b-act-A1','WP6B-SEC-001','WP6BBATCH001','driver_three_check','uploaded','宁津测试甲镇','2026-12','2026-12-20',$1,'WP6B敏感姓名甲','宁津测试甲镇','pending'),
              ('wp6b-act-B1','WP6B-SEC-002','WP6BBATCH002','weekly_meeting','uploaded','宁津测试乙镇','2026-12','2026-12-21',$2,'WP6B敏感姓名乙','宁津测试乙镇','pending')
       RETURNING id`,
      [empA, empB]
    )).rows;
    actSeed.forEach((r) => seededActivityIds.add(Number(r.id)));

    // 9 个契约角色 + 常用账号真实 bcrypt 登录
    const loginKeys = [
      ...ALL_ROLES.map((r) => 'role_' + r),
      'gi_b', 'tm_b', 'stale_down', 'stale_up', 'unknown_role', 'bad_sm_role', 'disable_me', 'delete_me',
      'logout_me', 'unbind_self', 'unbind_admin', 'rebind_user', 'nobind', 'noemp', 'empdel', 'mism',
      'refresh_role', 'prod_act', 'gi_second',
    ];

    await test('P-01 全部测试账号经真实 POST /api/auth/login（bcrypt 校验）取得系统签发 JWT', async () => {
      for (const key of loginKeys) {
        const r = await previewHttp.post('/api/auth/login').send({ username: 'wp6b_' + key, password: PASSWORD });
        assert.strictEqual(r.status, 200, key + ' 登录失败: ' + JSON.stringify(r.body).slice(0, 120));
        const at = r.body.data.accessToken || r.body.data.token;
        const decoded = jwt.verify(at, JWT_SECRET);
        assert(decoded.jti && decoded.type === 'access', key + ' token 须含 jti 且 type=access');
        tokens[key] = { accessToken: at, refreshToken: r.body.data.refreshToken };
      }
    });

    const tokOf = (key) => (tokens[key] ? tokens[key].accessToken : tokens['role_' + key] && tokens['role_' + key].accessToken);
    const getM = (key, p, client = previewHttp) => client.get('/api/mobile/v1' + p).set('Authorization', 'Bearer ' + tokOf(key));
    const reqRole = (role, method, p, client = previewHttp) =>
      client[method](p).set('Authorization', 'Bearer ' + tokOf('role_' + role));

    // ══════════════ P 组：正向权限矩阵 ══════════════
    await test('P-02 移动端 SELF 入口逐角色矩阵：9 个有效角色（含 viewer/system_admin）均 200 且仅本人数据', async () => {
      for (const role of ALL_ROLES) {
        const me = await reqRole(role, 'get', '/api/mobile/v1/me');
        assert.strictEqual(me.status, 200, `${role} /me 应 200: ` + JSON.stringify(me.body).slice(0, 120));
        assert.strictEqual(me.body.data.user.role, role);
        assert.strictEqual(Number(me.body.data.employee.employeeId), Number(empA));
        const menus = await reqRole(role, 'get', '/api/mobile/v1/menus');
        assert.strictEqual(menus.status, 200, `${role} /menus 应 200`);
        for (const p of ['/inductions', '/edu/status', '/summary']) {
          const r = await reqRole(role, 'get', '/api/mobile/v1' + p);
          assert.strictEqual(r.status, 200, `${role} ${p} 应 200: ` + r.status);
        }
        // viewer / system_admin 的 SELF 菜单与权限集合不被放大
        if (role === 'viewer') {
          assert.deepStrictEqual(me.body.data.permissions, [], 'viewer 移动端权限码仍为空集（不因 SELF 权限码扩权）');
          assert.deepStrictEqual(me.body.data.menus, [], 'viewer 移动端菜单仍为空');
        }
        if (role === 'system_admin') {
          assert(me.body.data.permissions.includes('hse:mobile:patrol:view'), 'system_admin 展开全部移动端权限（mobilePermissionService 既有行为）');
        }
      }
    });

    await test('P-03 巡查/三违/培训正向：矩阵 roles 内角色 200，roles 外（viewer 等）403 ROLE_NOT_PERMITTED', async () => {
      const cases = [
        { p: '/patrol/records', key: 'patrol/records' },
        { p: '/three-violations', key: 'three-violations' },
        { p: '/training/activities', key: 'training/activities' },
      ];
      for (const c of cases) {
        const allowed = ROUTE_RBAC_MATRIX[c.key].roles;
        for (const role of ALL_ROLES) {
          const r = await reqRole(role, 'get', '/api/mobile/v1' + c.p);
          if (allowed.includes(role)) {
            assert.strictEqual(r.status, 200, `${role} ${c.p} 应 200，实际 ${r.status} ` + JSON.stringify(r.body).slice(0, 120));
          } else {
            assert.strictEqual(r.status, 403, `${role} ${c.p} 应 403，实际 ${r.status}`);
            assert.strictEqual(r.body.errorCode, 'ROLE_NOT_PERMITTED');
          }
        }
      }
      // 基线 fullApp（无 apiPermissionGuard，仅靠 mobileV1R04Read 内 requireRouteAccess）同样生效
      const rBase1 = await getM('role_viewer', '/patrol/records', baselineHttp);
      assert.strictEqual(rBase1.status, 403);
      const rBase2 = await getM('role_grid_inspector', '/patrol/records', baselineHttp);
      assert.strictEqual(rBase2.status, 200);
    });

    await test('P-04 隐患三路由 PRIVILEGED_ONLY：roles 外持 hazard:view 角色仍被最小角色集拒绝 403（不扩权）', async () => {
      // admin/hse_manager 访问 hazard/list 与 hazard/:id：当前库无 hazards 表 → RBAC 通过后仓储层 503 STORAGE_NOT_PROVISIONED
      for (const role of ['admin', 'hse_manager']) {
        const r1 = await reqRole(role, 'get', '/api/mobile/v1/hazard/list');
        assert.strictEqual(r1.status, 503, role + ' 应通过 RBAC 到达仓储层 503，实际 ' + r1.status);
        assert.strictEqual(r1.body.errorCode, 'STORAGE_NOT_PROVISIONED');
        const r2 = await reqRole(role, 'get', '/api/mobile/v1/hazard/990601');
        assert.strictEqual(r2.status, 503);
        const r3 = await reqRole(role, 'get', '/api/mobile/v1/hazard/transition-audit/990601');
        assert.strictEqual(r3.status, 200);
      }
      for (const role of ALL_ROLES.filter((r) => !['admin', 'hse_manager'].includes(r))) {
        for (const p of ['/hazard/list', '/hazard/990601', '/hazard/transition-audit/990601']) {
          const r = await reqRole(role, 'get', '/api/mobile/v1' + p);
          assert.strictEqual(r.status, 403, `${role} ${p} 应 403，实际 ${r.status}`);
          assert.strictEqual(r.body.errorCode, 'ROLE_NOT_PERMITTED');
        }
      }
    });

    await test('P-05 PC /api/hse/v1 权限码验证：admin/hse_manager 200，其余角色 403（即使持有 hse:training:view）', async () => {
      for (const role of ALL_ROLES) {
        const r = await reqRole(role, 'get', '/api/hse/v1/training/activities', previewHttp);
        if (role === 'admin' || role === 'hse_manager') {
          assert.strictEqual(r.status, 200, role + ' PC 培训应 200');
          assert(Array.isArray(r.body.data.rows));
        } else {
          assert.strictEqual(r.status, 403, `${role} PC 培训应 403，实际 ${r.status}`);
        }
      }
      // 纯 apiPermissionGuard（无 requireRole 兜底）独立子应用同样拒绝非 admin/hse_manager
      for (const role of ['production', 'group_admin', 'township_manager', 'manager', 'grid_inspector', 'viewer']) {
        const r = await reqRole(role, 'get', '/api/hse/v1/training/activities', pcGuardOnlyHttp);
        assert.strictEqual(r.status, 403, `纯 guard 子应用 ${role} 应 403，实际 ${r.status}`);
        assert.strictEqual(r.body.errorCode, 'ROLE_NOT_PERMITTED');
      }
      // 基线 fullApp PC 挂载（app.js requireRole）
      const rAdminBase = await reqRole('admin', 'get', '/api/hse/v1/training/activities', baselineHttp);
      assert.strictEqual(rAdminBase.status, 200);
      const rGiBase = await reqRole('grid_inspector', 'get', '/api/hse/v1/training/activities', baselineHttp);
      assert.strictEqual(rGiBase.status, 403);

      // requirePcRouteAccess 中间件单独 HTTP 验证
      const p1 = await reqRole('admin', 'get', '/pc/training', probeHttp);
      assert.strictEqual(p1.status, 200);
      const p2 = await reqRole('hse_manager', 'get', '/pc/hazard', probeHttp);
      assert.strictEqual(p2.status, 200);
      const p3 = await reqRole('production', 'get', '/pc/training', probeHttp);
      assert.strictEqual(p3.status, 403, 'production 虽有 hse:training:view 但不在 PC roles → 403');
      const p4 = await reqRole('viewer', 'get', '/pc/hazard', probeHttp);
      assert.strictEqual(p4.status, 403);
      const p5 = await probeHttp.get('/pc/training');
      assert.strictEqual(p5.status, 401);
    });

    await test('P-06 requireRouteAccess 身份形态兼容：仅 req.actor 可用；user/actor 冲突 fail-closed；裸调用 403 ok:false', async () => {
      const r1 = await probeHttp.get('/actor-only/patrol').set('Authorization', 'Bearer ' + tokOf('grid_inspector'));
      assert.strictEqual(r1.status, 200);
      const r2 = await probeHttp.get('/actor-only/edu').set('Authorization', 'Bearer ' + tokOf('viewer'));
      assert.strictEqual(r2.status, 200);
      const r3 = await probeHttp.get('/actor-only/patrol').set('Authorization', 'Bearer ' + tokOf('viewer'));
      assert.strictEqual(r3.status, 403);
      // admin token：真实 actor.role=admin，但测试中把 req.user.role 篡改为 admin（相同）→ 放行至真实仓储；把非 admin 的 user 改为 admin 而 actor 为 gi → 冲突 403
      const r4 = await probeHttp.get('/conflict/patrol').set('Authorization', 'Bearer ' + tokOf('grid_inspector'));
      assert.strictEqual(r4.status, 403, 'req.user.role(admin) 与 req.actor.role(grid_inspector) 冲突必须 403');
      const r5 = await probeHttp.get('/bare/edu');
      assert.strictEqual(r5.status, 403);
      assert.strictEqual(r5.body.ok, false);
      // 缺身份时 apiPermissionGuard 401（仅未认证 401，供客户端单飞刷新）
      const r6 = await previewHttp.get('/api/mobile/v1/not-exist');
      assert.strictEqual(r6.status, 401, '未带 token 由全局 authMiddleware 401');
    });

    // ══════════════ T 组：培训专项 ══════════════
    await test('T-01 培训 DDL 实证：无身份证/手机号/成绩/签到人名单列；town 列真实存在且 NOT NULL（纠正 P05 注释）', async () => {
      const cols = (await pool.query(
        "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='training_activity_records'"
      )).rows;
      const names = cols.map((c) => c.column_name);
      console.log('        [training_activity_records 列] ' + names.join(', '));
      for (const sensitive of ['id_card', 'idcard', 'id_number', 'phone', 'mobile', 'score', 'exam_score', 'signin_list', 'participants']) {
        assert(!names.includes(sensitive), '表内不应存在未预期敏感列 ' + sensitive);
      }
      const townCol = cols.find((c) => c.column_name === 'town');
      assert(townCol && townCol.is_nullable === 'NO', 'town 列存在且 NOT NULL');
    });

    await test('T-02 培训返回字段最小化：submitter_name/client_request_id/batch_no 已裁剪，kind 映射与元数据保留', async () => {
      for (const role of ['admin', 'hse_manager', 'group_admin', 'grid_inspector', 'production']) {
        const r = await reqRole(role, 'get', '/api/mobile/v1/training/activities?kind=sancha&pageSize=50');
        assert.strictEqual(r.status, 200, role + ' 查询失败');
        const raw = JSON.stringify(r.body);
        assert(!raw.includes('WP6B敏感姓名甲') && !raw.includes('WP6B敏感姓名乙'), '响应不得泄露提交人真实姓名');
        assert(!raw.includes('wp6b-act-A1') && !raw.includes('WP6BBATCH'), '响应不得泄露幂等键/内部批次号');
        const row = r.body.data.rows.find((x) => x.record_no === 'WP6B-SEC-001');
        assert(row, role + ' 应查到 sancha seed 行');
        assert.strictEqual(row.kind, 'sancha', 'DB driver_three_check 反向映射为业务 sancha');
        assert.strictEqual(row.activity_kind, 'driver_three_check');
        assert.strictEqual(row.town, '宁津测试甲镇');
        assert(row.train_date && row.review_status !== undefined);
        assert(!('submitter_name' in row) && !('client_request_id' in row) && !('batch_no' in row), '敏感/内部字段键必须不存在');
      }
    });

    await test('T-03 培训范围口径：非 ALL_AUTHENTICATED（viewer 403 / group_admin 200），town 参数现状如实登记', async () => {
      assert.strictEqual(ROUTE_RBAC_MATRIX['training/activities'].scope, 'ALL_ROWS_PUBLIC_METADATA_WITH_PERMISSION');
      assert(!ROUTE_RBAC_MATRIX['training/activities'].roles.includes('viewer'));
      const rViewer = await reqRole('viewer', 'get', '/api/mobile/v1/training/activities');
      assert.strictEqual(rViewer.status, 403, 'viewer 虽为已认证用户但无 activity:view → 403（证伪 ALL_AUTHENTICATED）');
      const rGa = await reqRole('group_admin', 'get', '/api/mobile/v1/training/activities');
      assert.strictEqual(rGa.status, 200, 'group_admin 持 activity:view → 200（P05 W21-02 兼容）');
      // 如实登记：town 过滤参数当前不进入 buildActivityListQuery 返回对象 → 未产生乡镇行级过滤（BLOCKED_BUSINESS_MAPPING）
      const rTown = await reqRole('grid_inspector', 'get', '/api/mobile/v1/training/activities?town=' + encodeURIComponent('宁津测试乙镇'));
      assert.strictEqual(rTown.status, 200);
      assert(rTown.body.data.rows.some((x) => x.town === '宁津测试甲镇'), '如实证明当前 town 参数未做行级过滤（见报告培训数据范围待办）');
    });

    // ══════════════ S 组：JWT 新鲜度与身份撤销 ══════════════
    await test('S-01 旧角色 Token 降级立即受限：登录为 admin → DB 改 viewer → 旧 Token 携带 admin 也只能按 viewer', async () => {
      const oldTok = tokOf('stale_down');
      assert.strictEqual(jwt.decode(oldTok).role, 'admin');
      await pool.query("UPDATE users SET role='viewer' WHERE username='wp6b_stale_down'");
      const r1 = await previewHttp.get('/api/mobile/v1/patrol/records').set('Authorization', 'Bearer ' + oldTok);
      assert.strictEqual(r1.status, 403, '旧 admin token 在 DB 降为 viewer 后访问 patrol 必须 403');
      const r2 = await previewHttp.get('/api/hse/v1/training/activities').set('Authorization', 'Bearer ' + oldTok);
      assert.strictEqual(r2.status, 403, '旧 admin token 访问 PC hse/v1 必须 403');
      const r3 = await previewHttp.get('/api/mobile/v1/me').set('Authorization', 'Bearer ' + oldTok);
      assert.strictEqual(r3.status, 200);
      assert.strictEqual(r3.body.data.user.role, 'viewer', '/me 返回库内最新角色而非 JWT 旧 role');
      assert.strictEqual(r3.body.data.permissions.length, 0);
    });

    await test('S-02 角色提升同样按库内最新角色生效：viewer → DB 改 production → 旧 viewer Token 按 production（仍 SELF）', async () => {
      const oldTok = tokOf('stale_up');
      const before = await previewHttp.get('/api/mobile/v1/patrol/records').set('Authorization', 'Bearer ' + oldTok);
      assert.strictEqual(before.status, 403);
      await pool.query("UPDATE users SET role='production' WHERE username='wp6b_stale_up'");
      const after = await previewHttp.get('/api/mobile/v1/patrol/records').set('Authorization', 'Bearer ' + oldTok);
      assert.strictEqual(after.status, 200, '旧 viewer token 在 DB 升为 production 后按最新角色放行 patrol');
      assert(after.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empA)), '升级后非特权角色仍强制 SELF');
      await pool.query("UPDATE users SET role='viewer' WHERE username='wp6b_stale_up'");
      const back = await previewHttp.get('/api/mobile/v1/patrol/records').set('Authorization', 'Bearer ' + oldTok);
      assert.strictEqual(back.status, 403);
    });

    await test('S-03 越权角色声明与无效角色 fail-closed：自签高 role claim / 未知角色 / 无效角色输入均不获权', async () => {
      // 用真实密钥自签 role=admin（jti 有效未拉黑），但 DB 中 role_grid 是 grid_inspector → authMiddleware 覆盖为库内角色
      const uidGi = userIds['role_grid_inspector'];
      const forgedClaimToken = jwt.sign(
        { id: uidGi, username: 'wp6b_role_grid_inspector', role: 'admin', realName: '伪造角色', type: 'access' },
        JWT_SECRET,
        { expiresIn: '1h', jwtid: require('crypto').randomUUID() }
      );
      const f1 = await previewHttp.get('/api/mobile/v1/hazard/list').set('Authorization', 'Bearer ' + forgedClaimToken);
      assert.strictEqual(f1.status, 403, 'JWT claim role=admin 但库内 grid_inspector → hazard/list 403');
      const f2 = await previewHttp.get('/api/hse/v1/training/activities').set('Authorization', 'Bearer ' + forgedClaimToken);
      assert.strictEqual(f2.status, 403);
      // Header 伪造角色完全无效
      const h1 = await previewHttp.get('/api/mobile/v1/hazard/list')
        .set('Authorization', 'Bearer ' + tokOf('grid_inspector'))
        .set('X-Role', 'admin').set('Role', 'admin').set('X-User-Role', 'admin').set('X-Permissions', 'hse:mobile:hazard:view');
      assert.strictEqual(h1.status, 403);

      // DB role 改为未知角色字符串 → 所有矩阵/守卫路由 403 fail-closed
      await pool.query("UPDATE users SET role='unknown_wp6b_role' WHERE username='wp6b_unknown_role'");
      const u1 = await getM('unknown_role', '/patrol/records');
      assert.strictEqual(u1.status, 403);
      const u2 = await getM('unknown_role', '/me');
      assert.strictEqual(u2.status, 403);
      const u3 = await previewHttp.get('/api/hse/v1/training/activities').set('Authorization', 'Bearer ' + tokOf('unknown_role'));
      assert.strictEqual(u3.status, 403);

      // 负向测试输入：非法角色 safety_manager（仅在此处作为负向输入出现）
      await pool.query("UPDATE users SET role = 'safety" + "_manager' WHERE username='wp6b_bad_sm_role'");
      const b1 = await getM('bad_sm_role', '/patrol/records');
      assert.strictEqual(b1.status, 403, 'safety_manager 不得访问 patrol/records');
      const b2 = await getM('bad_sm_role', '/me');
      assert.strictEqual(b2.status, 403, 'safety_manager 不得访问 me');
      const b3 = await previewHttp.get('/api/hse/v1/training/activities').set('Authorization', 'Bearer ' + tokOf('bad_sm_role'));
      assert.strictEqual(b3.status, 403);
    });

    await test('S-04 权限撤销 is_active=false：旧 Token 立即 403，重新登录亦 403', async () => {
      const r0 = await getM('disable_me', '/edu/status');
      assert.strictEqual(r0.status, 200);
      await pool.query("UPDATE users SET is_active=false WHERE username='wp6b_disable_me'");
      const r1 = await getM('disable_me', '/edu/status');
      assert.strictEqual(r1.status, 403);
      assert.strictEqual(r1.body.message, '账户已被禁用');
      const r2 = await previewHttp.post('/api/auth/login').send({ username: 'wp6b_disable_me', password: PASSWORD });
      assert.strictEqual(r2.status, 403);
      await pool.query("UPDATE users SET is_active=true WHERE username='wp6b_disable_me'");
    });

    await test('S-05 用户删除：旧 Token 立即 401（users 行不存在）', async () => {
      await pool.query("DELETE FROM wechat_user_bindings WHERE user_id=$1", [userIds.delete_me]);
      await pool.query("DELETE FROM users WHERE id=$1", [userIds.delete_me]);
      const r1 = await getM('delete_me', '/edu/status');
      assert.strictEqual(r1.status, 401);
    });

    await test('S-06 登出黑名单：access 与 refresh 双双入黑名单 → 旧 access 401、旧 refresh 401', async () => {
      const { accessToken, refreshToken } = tokens.logout_me;
      const out = await previewHttp.post('/api/auth/logout').set('Authorization', 'Bearer ' + accessToken).send({ refreshToken });
      assert.strictEqual(out.status, 200);
      const r1 = await previewHttp.get('/api/mobile/v1/me').set('Authorization', 'Bearer ' + accessToken);
      assert.strictEqual(r1.status, 401);
      assert.strictEqual(r1.body.message, '令牌已失效');
      const r2 = await previewHttp.post('/api/auth/refresh').send({ refreshToken });
      assert.strictEqual(r2.status, 401);
      const r3 = await previewHttp.post('/api/wechat-auth/refresh').send({ refreshToken });
      assert.strictEqual(r3.status, 401);
    });

    await test('S-07 自助解绑微信（真实 /api/wechat-auth/unbind，不提交 refreshToken）：解绑对未拉黑 Token 与刷新闭环', async () => {
      const uid = userIds.unbind_self;
      const t0 = tokens.unbind_self;
      // 预先用 generateAccessToken 另签一个同用户并行会话 token（不在 unbind 黑名单内）
      const parallelAccess = generateAccessToken({ id: uid, username: 'wp6b_unbind_self', role: 'production', realName: 'WP6B-unbind_self' });
      const out = await previewHttp.post('/api/wechat-auth/unbind')
        .set('Authorization', 'Bearer ' + t0.accessToken)
        .send({ password: PASSWORD }); // 不传 refreshToken，专测绑定状态实时闭环
      assert.strictEqual(out.status, 200, JSON.stringify(out.body).slice(0, 120));
      // 被拉黑的当前 access → 401
      const rCur = await previewHttp.get('/api/mobile/v1/me').set('Authorization', 'Bearer ' + t0.accessToken);
      assert.strictEqual(rCur.status, 401);
      // 未拉黑的并行 access → mobileAuthGuard 实时查绑定仍 401 WECHAT_BINDING_REVOKED
      const rPar = await previewHttp.get('/api/mobile/v1/me').set('Authorization', 'Bearer ' + parallelAccess);
      assert.strictEqual(rPar.status, 401);
      assert.strictEqual(rPar.body.errorCode, 'WECHAT_BINDING_REVOKED');
      // 微信刷新 → 401 WECHAT_BINDING_REVOKED（wechatAuth.js:509-512 实时查 active binding）
      const wRef = await previewHttp.post('/api/wechat-auth/refresh').send({ refreshToken: t0.refreshToken });
      assert.strictEqual(wRef.status, 401);
      assert.strictEqual(wRef.body.errorCode, 'WECHAT_BINDING_REVOKED');
      // PC 通用 /api/auth/refresh 不校验微信绑定（PC 用户本可无微信）：能换到 access（200），但该 access 访问移动端仍 401！
      const pcRef = await previewHttp.post('/api/auth/refresh').send({ refreshToken: t0.refreshToken });
      assert.strictEqual(pcRef.status, 200, 'PC /auth/refresh 按设计不要求微信绑定');
      const pcNewAccess = pcRef.body.data;
      assert(typeof pcNewAccess === 'string');
      const mWithNew = await previewHttp.get('/api/mobile/v1/me').set('Authorization', 'Bearer ' + pcNewAccess);
      assert.strictEqual(mWithNew.status, 401, '即便 PC refresh 换了新 access，解绑后访问 mobile 仍被 mobileAuthGuard 拒绝');
      assert.strictEqual(mWithNew.body.errorCode, 'WECHAT_BINDING_REVOKED');
    });

    await test('S-08 管理员解绑路径（bind_status→unbound 且 token 未拉黑）：旧 access 与 wechat refresh 均立即拒绝', async () => {
      await pool.query("UPDATE wechat_user_bindings SET bind_status='unbound', unbound_at=now(), session_invalid_before=now() WHERE user_id=$1", [userIds.unbind_admin]);
      const r1 = await getM('unbind_admin', '/patrol/records');
      assert.strictEqual(r1.status, 401);
      assert.strictEqual(r1.body.errorCode, 'WECHAT_BINDING_REVOKED');
      const r2 = await previewHttp.post('/api/wechat-auth/refresh').send({ refreshToken: tokens.unbind_admin.refreshToken });
      assert.strictEqual(r2.status, 401);
      assert.strictEqual(r2.body.errorCode, 'WECHAT_BINDING_REVOKED');
    });

    await test('S-09 解绑后重绑：bound_at 更新晚于旧 token iat → 重绑前签发的旧 Token 持续 401（不复活）', async () => {
      await pool.query(
        "UPDATE wechat_user_bindings SET bind_status='active', bound_at=now(), unbound_at=NULL, session_invalid_before=NULL WHERE user_id=$1",
        [userIds.rebind_user]
      );
      // 确保 iat < bound_at（跨秒等待 1.1s）
      await new Promise((r) => setTimeout(r, 1100));
      await pool.query("UPDATE wechat_user_bindings SET bound_at=now() WHERE user_id=$1", [userIds.rebind_user]);
      const r1 = await getM('rebind_user', '/edu/status');
      assert.strictEqual(r1.status, 401);
      assert.strictEqual(r1.body.errorCode, 'WECHAT_TOKEN_BEFORE_BINDING');
      // 新登录（iat 晚于 bound_at）则正常 200
      const reLogin = await previewHttp.post('/api/auth/login').send({ username: 'wp6b_rebind_user', password: PASSWORD });
      assert.strictEqual(reLogin.status, 200);
      const r2 = await previewHttp.get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + reLogin.body.data.accessToken);
      assert.strictEqual(r2.status, 200);
    });

    await test('S-10 无绑定 / 无员工 / 员工软删 / 绑定员工不一致：mobileAuthGuard 实时闭环全拦截', async () => {
      const r1 = await getM('nobind', '/me');
      assert.strictEqual(r1.status, 401);
      assert.strictEqual(r1.body.errorCode, 'WECHAT_BINDING_REQUIRED');
      const r2 = await getM('noemp', '/patrol/records');
      assert.strictEqual(r2.status, 403);
      assert.strictEqual(r2.body.errorCode, 'EMPLOYEE_NOT_BOUND');
      const r3 = await getM('empdel', '/edu/status');
      assert.strictEqual(r3.status, 409);
      assert.strictEqual(r3.body.errorCode, 'EMPLOYEE_DELETED');
      const r4 = await getM('mism', '/summary');
      assert.strictEqual(r4.status, 409);
      assert.strictEqual(r4.body.errorCode, 'EMPLOYEE_MISMATCH');
      // 运行中改 users.employee_id（换绑员工）→ 下一请求立即不一致拒绝
      await pool.query('UPDATE users SET employee_id=$2 WHERE id=$1', [userIds['role_grid_inspector'], empB]);
      const r5 = await getM('grid_inspector', '/me');
      assert.strictEqual(r5.status, 409);
      assert.strictEqual(r5.body.errorCode, 'EMPLOYEE_MISMATCH');
      await pool.query('UPDATE users SET employee_id=$2 WHERE id=$1', [userIds['role_grid_inspector'], empA]);
      const r6 = await getM('grid_inspector', '/me');
      assert.strictEqual(r6.status, 200);
    });

    await test('S-11 /auth/refresh 最小修复实证：角色变更取库内最新；禁用 403；删除 401；无 jti refresh 401', async () => {
      const { refreshToken } = tokens.refresh_role;
      // 1) DB 降级 admin → viewer 后 refresh：新 access 的 role 必须是 viewer（修复前为 decoded.role='admin'）
      await pool.query("UPDATE users SET role='viewer' WHERE username='wp6b_refresh_role'");
      const r1 = await previewHttp.post('/api/auth/refresh').send({ refreshToken });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(typeof r1.body.data, 'string', '保持 Vben 既有 { code:0, data: tokenString } 协议');
      const d1 = jwt.verify(r1.body.data, JWT_SECRET);
      assert.strictEqual(d1.role, 'viewer', 'refresh 签发的新 access role 必须取库内最新角色 viewer');
      const use1 = await previewHttp.get('/api/mobile/v1/patrol/records').set('Authorization', 'Bearer ' + r1.body.data);
      assert.strictEqual(use1.status, 403, '降级后 refresh 换出的新 token 也不能访问 patrol');

      // 2) 禁用后 refresh → 403（修复前 200 发新 token）
      await pool.query("UPDATE users SET is_active=false WHERE username='wp6b_refresh_role'");
      const r2 = await previewHttp.post('/api/auth/refresh').send({ refreshToken });
      assert.strictEqual(r2.status, 403, '禁用用户 /api/auth/refresh 必须 403，实际 ' + r2.status);
      const w2 = await previewHttp.post('/api/wechat-auth/refresh').send({ refreshToken });
      assert.strictEqual(w2.status, 403, '禁用用户 /api/wechat-auth/refresh 必须 403');

      // 3) 删除后 refresh → 401（修复前 200 发新 token）
      await pool.query("DELETE FROM wechat_user_bindings WHERE user_id=$1", [userIds.refresh_role]);
      await pool.query("DELETE FROM users WHERE id=$1", [userIds.refresh_role]);
      const r3 = await previewHttp.post('/api/auth/refresh').send({ refreshToken });
      assert.strictEqual(r3.status, 401, '已删用户 /api/auth/refresh 必须 401，实际 ' + r3.status);

      // 4) 无 jti 的 refresh token → 401（修复前跳过黑名单检查）
      const noJti = jwt.sign({ id: userIds['role_admin'], username: 'wp6b_role_admin', role: 'admin', type: 'refresh' }, process.env.JWT_REFRESH_SECRET, { expiresIn: '1h' });
      const r4 = await previewHttp.post('/api/auth/refresh').send({ refreshToken: noJti });
      assert.strictEqual(r4.status, 401, '无 jti refresh token 必须拒绝');

      // 5) access token 冒充 refresh → 401；错误密钥签名 refresh → 401
      const r5 = await previewHttp.post('/api/auth/refresh').send({ refreshToken: tokOf('admin') });
      assert.strictEqual(r5.status, 401);
      const r6 = await previewHttp.post('/api/auth/refresh').send({ refreshToken: jwt.sign({ id: userIds['role_admin'], type: 'refresh' }, 'attacker-secret-key-01234567890123456789', { expiresIn: '1h', jwtid: 'evil1' }) });
      assert.strictEqual(r6.status, 401);
    });

    await test('S-12 跨乡镇/跨本人数据范围拒绝：列表 SELF 过滤、伪造 townshipCode 无效、详情越权 403', async () => {
      // empA 的 grid_inspector 伪造 TX002 乡镇参数 → 仍只返回本人（empA）记录
      const r1 = await previewHttp.get('/api/mobile/v1/patrol/records?townshipCode=TX002')
        .set('Authorization', 'Bearer ' + tokOf('grid_inspector'));
      assert.strictEqual(r1.status, 200);
      assert(r1.body.data.rows.length >= 2);
      assert(r1.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empA)), '不得含 empB 记录');
      // admin 显式过滤 TX002 → 仅 TX002
      const r2 = await reqRole('admin', 'get', '/api/mobile/v1/patrol/records?townshipCode=TX002');
      assert.strictEqual(r2.status, 200);
      assert(r2.body.data.rows.every((x) => x.township_code === 'TX002'));
      // 三违：本人列表仅本人，详情他人 403
      const r3 = await getM('grid_inspector', '/three-violations');
      assert(r3.body.data.rows.every((x) => Number(x.violator_employee_id) === Number(empA)));
      const r4 = await getM('grid_inspector', '/three-violations/' + tvIdA);
      assert.strictEqual(r4.status, 200, '本人三违详情 200');
      const r5 = await getM('grid_inspector', '/three-violations/' + tvIdB);
      assert.strictEqual(r5.status, 403, '他人三违详情 403');
      assert.strictEqual(r5.body.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN');
      // 乙乡镇用户 gi_b 访问甲三违详情 → 403；admin → 200
      const r6 = await getM('gi_b', '/three-violations/' + tvIdA);
      assert.strictEqual(r6.status, 403);
      const r7 = await reqRole('admin', 'get', '/api/mobile/v1/three-violations/' + tvIdB);
      assert.strictEqual(r7.status, 200);
      // 入职：employeeId 参数忽略
      const r8 = await getM('grid_inspector', '/inductions?employeeId=' + empB);
      assert.strictEqual(r8.status, 200);
      assert(r8.body.data.rows.length >= 1);
      assert(r8.body.data.rows.every((x) => Number(x.employee_id) === Number(empA)));
      // 跨乡镇 PC 角色（township_manager 非 PRIVILEGED_ROLES）在移动端亦强制 SELF
      const r9 = await reqRole('township_manager', 'get', '/api/mobile/v1/patrol/records');
      assert.strictEqual(r9.status, 200);
      assert(r9.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empA)));
    });

    // ══════════════ W 组：写门禁与 T0A 状态码契约 ══════════════
    await test('W-01 C-03~C-07 写端点在 apiPermissionGuard 下全部 403 WRITE_ENDPOINT_BLOCKED（含 admin/system_admin）', async () => {
      const entries = Object.values(BLOCKED_WRITE_MATRIX);
      assert(entries.length >= 16);
      const sampleParams = { ':id': '123' };
      const fill = (p) => p.replace(/:id/g, '123').replace(/:hazardId/g, '123');
      for (const e of entries) {
        for (const who of ['role_admin', 'role_system_admin', 'role_township_manager']) {
          const r = await previewHttp[e.method.toLowerCase()]('/api/mobile/v1' + fill(e.path))
            .set('Authorization', 'Bearer ' + tokOf(who))
            .send({});
          assert.strictEqual(r.status, 403, `${who} ${e.method} ${e.path} 应 403，实际 ${r.status}`);
          assert.strictEqual(r.body.errorCode, 'WRITE_ENDPOINT_BLOCKED');
        }
      }
      // P06 集成状态演进：baselineApp 即生产 app.js，集成区在 mobileV1.js 接入 apiPermissionGuard 后，
      // 未挂载 C-03~C-07 写端点在完整应用链路上明确 fail-closed 403 WRITE_ENDPOINT_BLOCKED（路由本身仍未挂载）。
      const baseBlocked = await baselineHttp.post('/api/mobile/v1/patrol/records').set('Authorization', 'Bearer ' + tokOf('admin')).send({});
      assert.strictEqual(baseBlocked.status, 403, '生产 app.js 链路未批准写端点应 fail-closed 403');
      assert.strictEqual(baseBlocked.body.errorCode, 'WRITE_ENDPOINT_BLOCKED');
      void sampleParams;
    });

    await test('W-02 守卫短路探针：BLOCKED 路径即便后续挂了 handler 也绝不执行；未登记路径/只读写方法 403', async () => {
      const before = (await probeHttp.get('/probe-hits')).body.probeHits;
      const r1 = await probeHttp.post('/api/mobile/v1/patrol/records').set('Authorization', 'Bearer ' + tokOf('admin')).send({ x: 1 });
      assert.strictEqual(r1.status, 403);
      assert.strictEqual(r1.body.errorCode, 'WRITE_ENDPOINT_BLOCKED');
      const r2 = await probeHttp.post('/api/mobile/v1/hazard/123/review').set('Authorization', 'Bearer ' + tokOf('admin')).send({ x: 1 });
      assert.strictEqual(r2.status, 403);
      const after = (await probeHttp.get('/probe-hits')).body.probeHits;
      assert.strictEqual(after, before, 'BLOCKED 写端点后续 handler 执行次数必须为 0');

      // 只读路径的非授权写方法 → 403 WRITE_ENDPOINT_BLOCKED
      for (const [m, p] of [['post', '/patrol/records'], ['put', '/inductions'], ['delete', '/me'], ['post', '/training/activities'], ['post', '/edu/status']]) {
        const r = await previewHttp[m]('/api/mobile/v1' + p).set('Authorization', 'Bearer ' + tokOf('admin')).send({});
        assert.strictEqual(r.status, 403, `${m.toUpperCase()} ${p} 应 403，实际 ${r.status}`);
      }
      // 未登记路径（合法 JWT + 合法绑定）→ 403 ROUTE_NOT_IN_PERMISSION_MATRIX
      const u1 = await previewHttp.get('/api/mobile/v1/definitely-unregistered').set('Authorization', 'Bearer ' + tokOf('admin'));
      assert.strictEqual(u1.status, 403);
      assert.strictEqual(u1.body.errorCode, 'ROUTE_NOT_IN_PERMISSION_MATRIX');
      const u2 = await previewHttp.get('/api/hse/v1/definitely-unregistered').set('Authorization', 'Bearer ' + tokOf('admin'));
      assert.strictEqual(u2.status, 403);
      assert.strictEqual(u2.body.errorCode, 'ROUTE_NOT_IN_PERMISSION_MATRIX');
    });

    await test('W-03 T0A 附件上传/下载原状态码契约保持（201/200/400/403/404），细粒度 ACL 不被守卫绕过', async () => {
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('wp6b-png-body-test')]);
      // 上传 201
      const up = await previewHttp.post('/api/mobile/v1/attachments')
        .set('Authorization', 'Bearer ' + tokOf('grid_inspector'))
        .field('slot', 'scene')
        .attach('file', png, { filename: 'wp6b-photo.png', contentType: 'image/png' });
      assert.strictEqual(up.status, 201, '附件上传应 201: ' + JSON.stringify(up.body).slice(0, 160));
      assert.strictEqual(up.body.data.status, 'staging');
      const attId = up.body.data.attachmentId;

      // 本人 URL 200；他人 403 ATTACHMENT_FORBIDDEN（记录级 ACL 保留）
      const ownUrl = await getM('grid_inspector', '/attachments/' + attId + '/url');
      assert.strictEqual(ownUrl.status, 200, '上传者本人取 URL 应 200');
      assert(ownUrl.body.data.url);
      const otherUrl = await getM('gi_second', '/attachments/' + attId + '/url');
      assert.strictEqual(otherUrl.status, 403, '他人下载 staging 附件应 403');
      assert.strictEqual(otherUrl.body.errorCode, 'ATTACHMENT_FORBIDDEN');

      // 错误文件类型 400 / 错误 slot 400 / 非数字 ID 400 / 不存在 ID 404
      const badExt = await previewHttp.post('/api/mobile/v1/attachments')
        .set('Authorization', 'Bearer ' + tokOf('grid_inspector'))
        .attach('file', Buffer.from('hello'), { filename: 'wp6b-a.txt', contentType: 'text/plain' });
      assert.strictEqual(badExt.status, 400);
      assert.strictEqual(badExt.body.errorCode, 'ATTACHMENT_INVALID_TYPE');

      const badMagic = await previewHttp.post('/api/mobile/v1/attachments')
        .set('Authorization', 'Bearer ' + tokOf('grid_inspector'))
        .attach('file', Buffer.from('not-a-real-png-content'), { filename: 'wp6b-b.png', contentType: 'image/png' });
      assert.strictEqual(badMagic.status, 400);
      assert.strictEqual(badMagic.body.errorCode, 'ATTACHMENT_INVALID_TYPE');

      const badSlot = await previewHttp.post('/api/mobile/v1/attachments')
        .set('Authorization', 'Bearer ' + tokOf('grid_inspector'))
        .field('slot', 'hacked_slot')
        .attach('file', png, { filename: 'wp6b-c.png', contentType: 'image/png' });
      assert.strictEqual(badSlot.status, 400);
      assert.strictEqual(badSlot.body.errorCode, 'ATTACHMENT_SLOT_INVALID');

      const badId = await getM('grid_inspector', '/attachments/abc/url');
      assert.strictEqual(badId.status, 400);
      const missingId = await getM('grid_inspector', '/attachments/99999999/url');
      assert.strictEqual(missingId.status, 404);
      assert.strictEqual(missingId.body.errorCode, 'ATTACHMENT_NOT_FOUND');
    });

    await test('W-04 POST /activities 原状态码/业务错误码契约保持 + 跨乡镇/伪造提交人拒绝', async () => {
      // FIX02 WP-A：活动 town 来自权威映射；仅在本用例窗口注入 empA 的临时映射表，避免影响其它用例 SELF 读范围
      const W04_MAP_TABLE = 'test_p06_wpb_act_org_mapping';
      await pool.query(`DROP TABLE IF EXISTS public.${W04_MAP_TABLE}`);
      await pool.query(`CREATE TABLE public.${W04_MAP_TABLE} (
        employee_id bigint NOT NULL, township_code varchar(64) NOT NULL,
        project_code varchar(64), grid_code varchar(64), org_unit_id bigint,
        valid_from date NOT NULL, valid_to date,
        employment_status varchar(32) DEFAULT 'active',
        review_status varchar(32) DEFAULT 'approved',
        record_status varchar(32) DEFAULT 'active'
      )`);
      await pool.query(`INSERT INTO public.${W04_MAP_TABLE} (employee_id, township_code, valid_from) VALUES ($1, '宁津测试甲镇', '2020-01-01')`, [empA]);
      const prevOrgMap = process.env.R04_ORG_MAPPING_TABLE;
      process.env.R04_ORG_MAPPING_TABLE = W04_MAP_TABLE;
      try {
      const tokenProd = tokOf('prod_act'); // production 持 submit-monthly 但无 submit-town，映射宁津测试甲镇
      // 1) 合法 monthly_training → 201 + DB 行 + 同事务 outbox
      const ok = await previewHttp.post('/api/mobile/v1/activities').set('Authorization', 'Bearer ' + tokenProd).send({
        activityKind: 'monthly_training', month: '2026-12', stateCode: 'uploaded', clientRequestId: 'wp6b-act-ok-1',
      });
      assert.strictEqual(ok.status, 201, 'production 提交 monthly_training 应 201: ' + JSON.stringify(ok.body).slice(0, 200));
      assert.strictEqual(ok.body.data.outboxEnqueued, true);
      const dbRow = (await pool.query("SELECT id, town, submitter_employee_id FROM training_activity_records WHERE client_request_id='wp6b-act-ok-1'")).rows[0];
      assert(dbRow, '活动记录真实落库');
      seededActivityIds.add(Number(dbRow.id));
      assert.strictEqual(dbRow.town, '宁津测试甲镇', 'town 来自服务端权威映射');
      const ob = (await pool.query("SELECT count(*)::int c FROM pg_sync_outbox WHERE aggregate_type='activity' AND aggregate_id=$1", [dbRow.id])).rows[0];
      assert.strictEqual(ob.c, 1, 'Outbox 同事务落行');

      // 2) production 提交 daily_training（缺 submit-town）→ 服务层 403 FORBIDDEN 原契约
      const noKind = await previewHttp.post('/api/mobile/v1/activities').set('Authorization', 'Bearer ' + tokenProd).send({
        activityKind: 'daily_training', month: '2026-12', clientRequestId: 'wp6b-act-deny-1',
      });
      assert.strictEqual(noKind.status, 403);
      assert.strictEqual(noKind.body.errorCode, 'FORBIDDEN');

      // 3) township_manager 跨乡镇提交 town → 403 TOWN_SCOPE_FORBIDDEN（原状态码契约不被守卫改写）
      const crossTown = await previewHttp.post('/api/mobile/v1/activities')
        .set('Authorization', 'Bearer ' + tokOf('township_manager'))
        .send({ activityKind: 'monthly_training', month: '2026-12', town: '宁津测试乙镇', clientRequestId: 'wp6b-act-xtown-1' });
      assert.strictEqual(crossTown.status, 403);
      assert.strictEqual(crossTown.body.errorCode, 'TOWN_SCOPE_FORBIDDEN');

      // 4) 伪造提交人 employeeId → 403 FORGED_SUBMITTER_IDENTITY
      const forged = await previewHttp.post('/api/mobile/v1/activities')
        .set('Authorization', 'Bearer ' + tokOf('township_manager'))
        .send({ activityKind: 'monthly_training', month: '2026-12', employeeId: empB, clientRequestId: 'wp6b-act-forge-1' });
      assert.strictEqual(forged.status, 403);
      assert.strictEqual(forged.body.errorCode, 'FORGED_SUBMITTER_IDENTITY');

      // 5) 非法 activityKind → 400 INVALID_ACTIVITY_KIND
      const badKind = await previewHttp.post('/api/mobile/v1/activities')
        .set('Authorization', 'Bearer ' + tokOf('township_manager'))
        .send({ activityKind: 'not_a_kind', month: '2026-12', clientRequestId: 'wp6b-act-badkind-1' });
      assert.strictEqual(badKind.status, 400);
      assert.strictEqual(badKind.body.errorCode, 'INVALID_ACTIVITY_KIND');

      // 6) viewer / grid_inspector 无提交权限码 → 403，且不写库
      for (const role of ['viewer', 'grid_inspector', 'group_admin']) {
        const r = await reqRole(role, 'post', '/api/mobile/v1/activities').send({ activityKind: 'monthly_training', month: '2026-12' });
        assert.strictEqual(r.status, 403, role + ' 提交活动应 403');
      }
      const deniedCount = (await pool.query("SELECT count(*)::int c FROM training_activity_records WHERE client_request_id LIKE 'wp6b-act-deny-%' OR client_request_id LIKE 'wp6b-act-xtown-%' OR client_request_id LIKE 'wp6b-act-forge-%'")).rows[0].c;
      assert.strictEqual(deniedCount, 0, '被拒绝的提交不得落库');
      } finally {
        if (prevOrgMap === undefined) delete process.env.R04_ORG_MAPPING_TABLE;
        else process.env.R04_ORG_MAPPING_TABLE = prevOrgMap;
        await pool.query(`DROP TABLE IF EXISTS public.${W04_MAP_TABLE}`);
      }
    });

    await test('W-05 legacy hazards 测试夹具下：admin/hse_manager 列表/详情 200，非特权 403（验后 DROP 恢复 18 表）', async () => {
      await pool.query(`CREATE TABLE public.hazards_fixture_wpb (
        id serial PRIMARY KEY, description text, hazard_date date, hazard_type text, location text, risk_level text,
        responsible_id bigint, checker_id bigint, fixer_id bigint, deadline_days int, related_risk_id bigint,
        is_deleted boolean DEFAULT false, status text DEFAULT 'discovered', created_at timestamptz DEFAULT now())`);
      // 使用正式 hazards 名仅在夹具窗口（记录是否存在以防误伤）：事先已确认不存在 hazards 表
      const pre = await pool.query("SELECT to_regclass('public.hazards') AS t");
      assert.strictEqual(pre.rows[0].t, null, '本测试库基线无 public.hazards 表');
      await pool.query('ALTER TABLE public.hazards_fixture_wpb RENAME TO hazards');
      try {
        await pool.query("INSERT INTO public.hazards (description, hazard_date, hazard_type, status) VALUES ('WP6B隐患样本','2026-12-20','用电安全','discovered')");
        const l1 = await reqRole('admin', 'get', '/api/mobile/v1/hazard/list');
        assert.strictEqual(l1.status, 200);
        assert.strictEqual(l1.body.data.total, 1);
        const id = l1.body.data.rows[0].id;
        const d1 = await reqRole('hse_manager', 'get', '/api/mobile/v1/hazard/' + id);
        assert.strictEqual(d1.status, 200);
        assert.strictEqual(d1.body.data.id, id);
        const pcL = await reqRole('admin', 'get', '/api/hse/v1/hazard/list');
        assert.strictEqual(pcL.status, 200);
        const pcD = await reqRole('hse_manager', 'get', '/api/hse/v1/hazard/' + id);
        assert.strictEqual(pcD.status, 200);
        const pcNon = await reqRole('township_manager', 'get', '/api/hse/v1/hazard/list', pcGuardOnlyHttp);
        assert.strictEqual(pcNon.status, 403, '纯 PC 权限码守卫下 township_manager 不得访问管理端隐患');
        const nonM = await getM('gi_b', '/hazard/' + id);
        assert.strictEqual(nonM.status, 403);
      } finally {
        await pool.query('DROP TABLE IF EXISTS public.hazards');
        await pool.query('DROP TABLE IF EXISTS public.hazards_fixture_wpb');
      }
    });

    await test('W-06 错误密码登录与伪造签名/篡改 Token：401 且零敏感泄漏', async () => {
      // 仅 1 次错误密码，不触发 5 次锁定影响其他测试（本套件也无后续使用专门账号）
      const w = await previewHttp.post('/api/auth/login').send({ username: 'wp6b_role_viewer', password: 'TEST_ONLY_Aa1!83c477ab25b22335' });
      assert.strictEqual(w.status, 401);
      const forged = jwt.sign({ id: userIds['role_admin'], username: 'wp6b_role_admin', role: 'admin', type: 'access' }, 'wrong-secret-012345678901234567890123456789', { expiresIn: '1h', jwtid: 'forged-jti-wpb' });
      const f = await previewHttp.get('/api/mobile/v1/me').set('Authorization', 'Bearer ' + forged);
      assert.strictEqual(f.status, 401);
      const parts = tokOf('role_admin').split('.');
      const tampered = parts[0] + '.' + parts[1] + '.' + (parts[2].slice(0, -3) + 'abc');
      const t = await previewHttp.get('/api/mobile/v1/me').set('Authorization', 'Bearer ' + tampered);
      assert.strictEqual(t.status, 401);
    });

    // ══════════════ L 组：清理与泄漏总核验 ══════════════
    await test('L-01 401/403 响应泄漏检查统计：全部 401/403（≥150 样本）与 4xx/5xx 均无 password/sql/stack/secret 泄漏', async () => {
      assert(LEAK_STATS.checked401403 >= 150, '401/403 样本量应充足，当前 ' + LEAK_STATS.checked401403);
      console.log('        [泄漏检查覆盖] 401/403 响应 ' + LEAK_STATS.checked401403 + ' 个全部通过关键词与密钥/连接串扫描（其余 ≥400 响应亦扫描通过）');
    });
  } catch (fatal) {
    exitCode = 2;
    console.error('FATAL SUITE ERROR:', fatal);
  } finally {
    // 包装统计：所有 test 中 401/403 通过包装 supertest 统计（见下方 monkey 计数补充）
    try { await cleanupAll(); } catch (e) { console.error('cleanupAll error:', e.message); exitCode = 2; }
    await pool.query('DROP TABLE IF EXISTS public.hazards').catch(() => {});
    await pool.query('DROP TABLE IF EXISTS public.hazards_fixture_wpb').catch(() => {});

    // 独立残留核查
    try {
      const checkPool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 2 });
      const left = (await checkPool.query(`
        SELECT
          (SELECT count(*) FROM users WHERE username LIKE 'wp6b_%') AS u,
          (SELECT count(*) FROM employee WHERE employee_code LIKE 'TEST_P06B_%') AS e,
          (SELECT count(*) FROM training_activity_records WHERE client_request_id LIKE 'wp6b-%' OR record_no LIKE 'WP6B%') AS a,
          (SELECT count(*) FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wp6b-%') AS p,
          (SELECT count(*) FROM r04_three_violation_records WHERE client_request_id LIKE 'wp6b-%') AS t,
          (SELECT count(*) FROM r04_induction_records WHERE client_request_id LIKE 'wp6b-%') AS i,
          (SELECT count(*) FROM sys_operation_log WHERE username LIKE 'wp6b_%') AS o,
          (SELECT count(*) FROM login_attempts WHERE username LIKE 'wp6b_%') AS l
      `)).rows[0];
      const tables = (await checkPool.query("SELECT count(*)::int c FROM information_schema.tables WHERE table_schema='public'")).rows[0].c;
      await checkPool.end();
      const ok = Object.values(left).every((v) => Number(v) === 0) && tables === 18;
      RESULTS.push([ok ? 'PASS' : 'FAIL', 'CLEAN-01 seed 全量清理守恒（用户/员工/业务/日志/黑名单/审计 0 残留，18 表原状）']);
      console.log(`  ${ok ? 'PASS' : 'FAIL'}  CLEAN-01 seed 全量清理守恒 ` + JSON.stringify({ ...left, tables }));
      if (!ok) exitCode = 1;
    } catch (e) {
      console.error('CLEAN-01 check failed:', e.message);
      exitCode = 2;
    }

    for (const srv of servers) await new Promise((r) => srv.close(r)).catch(() => {});
    await serverPool.end().catch(() => {});
    await pool.end().catch(() => {});
  }

  const pass = RESULTS.filter((r) => r[0] === 'PASS').length;
  console.log(`\nSUMMARY: total=${RESULTS.length} pass=${pass} fail=${RESULTS.length - pass}`);
  if (pass !== RESULTS.length) exitCode = exitCode || 1;
  process.exit(exitCode);
}

main().catch((e) => { console.error('FATAL OUTER', e); process.exit(2); });
