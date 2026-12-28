/**
 * HSE-R04-P06 WP-A：组织映射只读解析器 + 四态乡镇范围裁决 —— 真实 PG + 真实 JWT HTTP 端到端测试
 *
 * 红线与隔离保证：
 * - 仅连接本机 127.0.0.1:5432 的 test_hse_r04_p06_ 前缀隔离库（默认 test_hse_r04_p06_wpa）。
 * - 自建 Pool 与 server/config/db.pool 在使用前均执行 SELECT current_database() 断言，防止误连其他库。
 * - 映射候选表仅为测试专用 fixture：public.test_p06_org_mapping_fixture（另建缺列测试表
 *   public.test_p06_org_mapping_badcol 验证 42703），开始与结束均 DROP，绝不写 schema_migrations。
 * - seed 前缀：users.username = wp6a_*、employee.employee_code = TEST_P06A_*、openid = wp6a_openid_*、
 *   R04 client_request_id = wp6a_*、login_attempts.username = wp6a_*；finally 幂等清理并断言计数回到基线。
 * - 不修改 JWT 基础设施；角色矩阵/代码断言不包含禁用角色字符串（本文件亦不出现该字面量）。
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'));

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'warn';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '5432';
process.env.DB_USER = 'postgres';
process.env.DB_PASSWORD = 'test-only';
const EXPECTED_DB = process.env.R04_TEST_DB || 'test_hse_r04_p06_wpa';
if (!EXPECTED_DB.startsWith('test_hse_r04_p06_')) {
  throw new Error('拒绝运行：R04_TEST_DB 必须以 test_hse_r04_p06_ 开头，当前=' + EXPECTED_DB);
}
process.env.DB_NAME = EXPECTED_DB;
process.env.JWT_SECRET = 'TEST_ONLY_p06-test-secret-only';
process.env.JWT_REFRESH_SECRET = 'TEST_ONLY_p06-test-refresh-only';
delete process.env.R04_ORG_MAPPING_TABLE;

const express = serverRequire('express');
const supertest = serverRequire('supertest');
const bcryptjs = serverRequire('bcryptjs');
const jwt = serverRequire('jsonwebtoken');
const { Pool } = serverRequire('pg');

const { authMiddleware } = require('../../server/middleware/auth');
const { createMobileAuthGuard } = require('../../server/middleware/mobileAuth');
const { requireRouteAccess, ROUTE_RBAC_MATRIX } = require('../../server/middleware/routeRbac');
const loginRouter = require('../../server/routes/auth');
const r04Read = require('../../server/routes/mobileV1R04Read');
const appDbModule = require('../../server/config/db');
const t1pg = require('../../server/r04-modules/t1-patrol/pgRepository');
const t1tv = require('../../server/r04-modules/t1-patrol/pgThreeViolations');
const t1api = require('../../server/r04-modules/t1-patrol/api');
const orgMapping = require('../../server/services/orgMapping');
const townshipScope = require('../../server/services/townshipScope');

const {
  PRIVILEGED_ROLES,
  IDENTITY_STATES,
  TownshipScopeError,
  resolveTownQueryScope,
  assertRecordInScope,
  resolveTownQueryScopeWithMapping,
  assertTownQueryScopeAllowed,
} = townshipScope;

const APPID = 'wx95fb0d2562b4e5a3';
const FIXTURE_TABLE = 'public.test_p06_org_mapping_fixture';
const MISSING_TABLE = 'public.test_p06_org_mapping_missing';
const BADCOL_TABLE = 'public.test_p06_org_mapping_badcol';
const BANNED_ROLE_NEEDLE = ['safety', 'manager'].join('_');
const MAPPABLE_ROLES = ['township_manager'];

const quietLogger = { warnings: [], warn(msg) { this.warnings.push(String(msg)); } };

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
    console.log('  PASS  ' + name);
  } catch (e) {
    results.push(['FAIL', name + ' :: ' + e.message]);
    console.log('  FAIL  ' + name + '\n        ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n        ') : e));
  }
}

function assertNoLeak(body) {
  const s = JSON.stringify(body == null ? {} : body).toLowerCase();
  for (const kw of ['password', 'sql', 'stack', 'jwt_secret', 'jwt_refresh_secret', 'connectionstring']) {
    assert(!s.includes(kw), '响应泄漏敏感关键词: ' + kw);
  }
}

function sendTestError(res, e) {
  if (e && e.httpStatus) return res.status(e.httpStatus).json({ ok: false, errorCode: e.code, message: e.message });
  return res.status(500).json({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });
}

/**
 * 构造与建议生产接线完全同构的只读测试路由（真实 PG Repository + 真实 RBAC + 真实 scope 裁决）。
 */
function createScopedTestRouter({ resolver, mappableRoles }) {
  const router = express.Router();

  router.get('/patrol/records', requireRouteAccess('patrol/records'), async (req, res) => {
    try {
      const scopeOpts = { mappableRoles };
      // 仅测试路由允许显式 asOfDate 验证半开区间边界（生产接线严禁透传客户端 asOfDate）
      if (req.query.asOfDate !== undefined) scopeOpts.asOfDate = String(req.query.asOfDate);
      const scope = await resolveTownQueryScopeWithMapping(req.actor, req.query.townshipCode, resolver, scopeOpts);
      assertTownQueryScopeAllowed(scope);
      const q = t1api.buildInspectionListQuery({
        ...req.query,
        townshipCode: scope.townshipCode,
        selfEmployeeId: scope.selfEmployeeId,
      });
      const out = await t1pg.listInspections(poolRef, q);
      res.json({ ok: true, data: { rows: out.rows, page: out.page, pageSize: out.pageSize, identityState: scope.identityState } });
    } catch (e) { sendTestError(res, e); }
  });

  router.get('/three-violations', requireRouteAccess('three-violations'), async (req, res) => {
    try {
      const scope = await resolveTownQueryScopeWithMapping(
        req.actor, req.query.townshipCode, resolver, { mappableRoles }
      );
      assertTownQueryScopeAllowed(scope);
      const q = t1api.buildThreeViolationListQuery({
        ...req.query,
        townshipCode: scope.townshipCode,
        violatorEmployeeId: scope.identityState === IDENTITY_STATES.MAPPED ? null : (scope.selfEmployeeId || null),
      });
      const out = await t1tv.listThreeViolations(poolRef, q);
      res.json({ ok: true, data: { rows: out.rows, total: out.total, page: out.page, pageSize: out.pageSize, identityState: scope.identityState } });
    } catch (e) { sendTestError(res, e); }
  });

  router.get('/three-violations/:id', requireRouteAccess('three-violations/:id'), async (req, res) => {
    try {
      const scope = assertTownQueryScopeAllowed(
        await resolveTownQueryScopeWithMapping(req.actor, undefined, resolver, { mappableRoles })
      );
      const out = await t1tv.getThreeViolationById(poolRef, Number(req.params.id));
      assertRecordInScope(req.actor, out && out.record ? out.record : out, scope);
      res.json({ ok: true, data: out });
    } catch (e) { sendTestError(res, e); }
  });

  return router;
}

let poolRef = null;

async function cleanSeed(db) {
  await db.query("DELETE FROM public.r04_three_violation_records WHERE starts_with(client_request_id, 'wp6a_')");
  await db.query("DELETE FROM public.r04_grid_inspection_records WHERE starts_with(client_request_id, 'wp6a_')");
  await db.query("DELETE FROM public.wechat_user_bindings WHERE starts_with(openid, 'wp6a_') OR user_id IN (SELECT id FROM public.users WHERE starts_with(username, 'wp6a_'))");
  await db.query("DELETE FROM public.login_attempts WHERE starts_with(username, 'wp6a_')");
  await db.query("DELETE FROM public.users WHERE starts_with(username, 'wp6a_')");
  await db.query("DELETE FROM public.employee WHERE starts_with(employee_code, 'TEST_P06A_')");
  await db.query('DROP TABLE IF EXISTS ' + FIXTURE_TABLE);
  await db.query('DROP TABLE IF EXISTS ' + BADCOL_TABLE);
  await db.query('DROP TABLE IF EXISTS ' + MISSING_TABLE);
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', password: 'test-only', database: EXPECTED_DB, max: 5 });
  poolRef = pool;
  const appPool = appDbModule.pool;
  const quietGuard = createMobileAuthGuard({ db: pool, appid: APPID });
  const quietResolver = orgMapping.createOrgMappingResolver({ db: pool, tableName: FIXTURE_TABLE, logger: quietLogger });

  // 双路由应用：主前缀（mappableRoles=['township_manager']）+ 不限角色前缀 + 抛错 resolver 前缀 + P05 原路由对照
  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use('/auth', loginRouter);
    app.use('/api/mobile/v1', authMiddleware, quietGuard, createScopedTestRouter({ resolver: quietResolver, mappableRoles: MAPPABLE_ROLES }));
    app.use('/api/p06-allroles', authMiddleware, quietGuard, createScopedTestRouter({ resolver: quietResolver, mappableRoles: null }));
    app.use('/api/p06-failing', authMiddleware, quietGuard, createScopedTestRouter({
      resolver: async () => { throw new Error('simulated mapping store failure with internal detail'); },
      mappableRoles: MAPPABLE_ROLES,
    }));
    // 防御纵深测试：模拟某路由漏挂 mobileAuthGuard 但正确调用 scope+assert，actor.employeeId=null 必须 403 而非全表 200
    app.get('/api/p06-defensive-unbound/patrol/records', authMiddleware, async (req, res) => {
      try {
        req.actor = { userId: req.user.id, employeeId: null, role: req.user.role };
        const scope = await resolveTownQueryScopeWithMapping(req.actor, req.query.townshipCode, quietResolver, { mappableRoles: MAPPABLE_ROLES });
        assertTownQueryScopeAllowed(scope);
        const q = t1api.buildInspectionListQuery({ townshipCode: scope.townshipCode, selfEmployeeId: scope.selfEmployeeId });
        const out = await t1pg.listInspections(pool, q);
        res.json({ ok: true, data: out });
      } catch (e) { sendTestError(res, e); }
    });
    // P05 原只读路由原样挂载（未接线 mobileV1R04Read 修改），验证旧行为不变
    app.use('/p05-mobile', authMiddleware, quietGuard, r04Read);
    return app;
  }

  const baseline = {};
  let empIds = {};
  let userIds = {};
  let seedIds = {};
  const tokens = {};
  let app = null;

  try {
    await test('S-00 连接与隔离守卫：双池 current_database 断言 + 18 表基线与基线计数快照', async () => {
      for (const [label, p] of [['ownPool', pool], ['configDbPool', appPool]]) {
        const r = await p.query('SELECT current_database() AS db');
        assert.strictEqual(r.rows[0].db, EXPECTED_DB, label + ' 库名不符');
        assert(r.rows[0].db.startsWith('test_hse_r04_p06_'), label + ' 非本线隔离库');
      }
      const t = await pool.query("SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public'");
      assert.strictEqual(t.rows[0].c, 18, '隔离库基线应为 18 张 public 表');
      for (const [k, sql] of Object.entries({
        users: 'SELECT count(*)::int AS c FROM public.users',
        employee: 'SELECT count(*)::int AS c FROM public.employee',
        wechat: 'SELECT count(*)::int AS c FROM public.wechat_user_bindings',
        ins: 'SELECT count(*)::int AS c FROM public.r04_grid_inspection_records',
        tv: 'SELECT count(*)::int AS c FROM public.r04_three_violation_records',
        login: 'SELECT count(*)::int AS c FROM public.login_attempts',
        migrations: 'SELECT count(*)::int AS c FROM public.schema_migrations',
      })) {
        baseline[k] = (await pool.query(sql)).rows[0].c;
      }
      await cleanSeed(pool);
    });

    await test('S-01 P05 旧 resolveTownQueryScope / assertRecordInScope 签名与返回键逐字节兼容，且无禁用角色字符串', async () => {
      const p1 = resolveTownQueryScope({ role: 'admin', employeeId: 7 }, 'TX_X');
      assert.strictEqual(JSON.stringify(p1), JSON.stringify({ selfEmployeeId: null, townshipCode: 'TX_X' }));
      const p2 = resolveTownQueryScope({ role: 'township_manager', employeeId: 7 }, 'TX_X');
      assert.strictEqual(JSON.stringify(p2), JSON.stringify({ selfEmployeeId: 7, townshipCode: null }));
      assert.throws(() => resolveTownQueryScope(null, 'TX_X'), (e) => e instanceof TownshipScopeError && e.code === 'TOWNSHIP_SCOPE_UNRESOLVED' && e.httpStatus === 403);
      assert.doesNotThrow(() => assertRecordInScope({ role: 'grid_inspector', employeeId: 7 }, { inspector_employee_id: '7' }));
      assert.throws(() => assertRecordInScope({ role: 'grid_inspector', employeeId: 7 }, { inspector_employee_id: 8 }), (e) => e.code === 'TOWNSHIP_SCOPE_FORBIDDEN' && e.httpStatus === 403);
      assert.doesNotThrow(() => assertRecordInScope({ role: 'hse_manager', employeeId: 7 }, { inspector_employee_id: 8 }));
      assert.deepStrictEqual(PRIVILEGED_ROLES, ['admin', 'hse_manager']);
      assert(!JSON.stringify(ROUTE_RBAC_MATRIX).includes(BANNED_ROLE_NEEDLE), 'RBAC 矩阵不得含禁用角色');
      assert(!JSON.stringify(PRIVILEGED_ROLES).includes(BANNED_ROLE_NEEDLE));
      assert(!JSON.stringify(IDENTITY_STATES).includes(BANNED_ROLE_NEEDLE));
      for (const rel of ['server/services/orgMapping.js', 'server/services/townshipScope.js', 'scripts/r04/test-p06-wpa-org-mapping.cjs']) {
        const src = fs.readFileSync(path.resolve(__dirname, '..', '..', rel), 'utf8');
        assert(!src.includes(BANNED_ROLE_NEEDLE), rel + ' 不得含禁用角色字面量');
      }
    });

    await test('S-02 交付 CSV 模板：29 列表头与报告字段一致，示例行全部 review_status=pending', async () => {
      const csvPath = path.resolve(__dirname, '..', '..', 'docs', 'r04-p06', 'wpa', 'org-township-mapping-template.csv');
      const lines = fs.readFileSync(csvPath, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
      const header = lines[0].split(',');
      assert.strictEqual(header.length, 29, 'CSV 表头应为 29 列');
      for (const col of ['mapping_id', 'employee_id', 'township_code', 'org_unit_id', 'grid_code', 'valid_from', 'valid_to', 'employment_status', 'review_status', 'record_status', 'version']) {
        assert(header.includes(col), 'CSV 缺少列 ' + col);
      }
      const rvIdx = header.indexOf('review_status');
      assert(lines.length >= 3, 'CSV 至少包含 2 行示例');
      for (const line of lines.slice(1)) {
        const cells = line.split(',');
        assert.strictEqual(cells.length, 29, '示例行列数必须等于表头列数');
        assert.strictEqual(cells[rvIdx], 'pending', '示例行必须 pending 防误生效');
      }
    });

    // —— 建测试专用 fixture 表（非生产迁移，测试结束 DROP，不写 schema_migrations）——
    await pool.query('DROP TABLE IF EXISTS ' + FIXTURE_TABLE);
    await pool.query('DROP TABLE IF EXISTS ' + BADCOL_TABLE);
    await pool.query('DROP TABLE IF EXISTS ' + MISSING_TABLE);
    await pool.query(`
      CREATE TABLE public.test_p06_org_mapping_fixture (
        id BIGSERIAL PRIMARY KEY,
        employee_id BIGINT NOT NULL,
        township_code VARCHAR(64),
        project_code VARCHAR(64),
        grid_code VARCHAR(64),
        org_unit_id BIGINT,
        valid_from DATE NOT NULL,
        valid_to DATE,
        employment_status VARCHAR(32) NOT NULL DEFAULT 'active',
        review_status VARCHAR(32) NOT NULL DEFAULT 'approved',
        record_status VARCHAR(32) NOT NULL DEFAULT 'active'
      )`);
    await pool.query(`
      CREATE TABLE public.test_p06_org_mapping_badcol (
        employee_id BIGINT NOT NULL,
        township_code VARCHAR(64),
        valid_from DATE NOT NULL
      )`);
    await pool.query(`INSERT INTO public.test_p06_org_mapping_badcol (employee_id, township_code, valid_from) VALUES (1, 'TX_A', '2026-01-01')`);

    // —— seed 员工与账号 ——
    const pwdHash = bcryptjs.hashSync('Wp6aTestPass!2026', 10);
    async function mkEmp(code, name, isDeleted = false) {
      return (await pool.query(
        'INSERT INTO public.employee (employee_code, name, department, is_deleted) VALUES ($1,$2,$3,$4) RETURNING id',
        [code, name, 'P06A测试部门', isDeleted]
      )).rows[0].id;
    }
    empIds = {
      A: await mkEmp('TEST_P06A_A', 'WP6A员工甲'),
      B: await mkEmp('TEST_P06A_B', 'WP6A员工乙'),
      C: await mkEmp('TEST_P06A_C', 'WP6A员工丙'),
      D: await mkEmp('TEST_P06A_TR', 'WP6A调岗丁'),
      Left: await mkEmp('TEST_P06A_LF', 'WP6A离职测试'),
      SoftHttp: await mkEmp('TEST_P06A_SDH', 'WP6A软删HTTP'),
      Unb: await mkEmp('TEST_P06A_UB', 'WP6A解绑测试'),
      Ina: await mkEmp('TEST_P06A_IA', 'WP6A停用测试'),
      Admin: await mkEmp('TEST_P06A_ADMIN', 'WP6A管理员'),
      Hsem: await mkEmp('TEST_P06A_HSEM', 'WP6A安全经理'),
      Viewer: await mkEmp('TEST_P06A_VW', 'WP6A观察员'),
      Win: await mkEmp('TEST_P06A_WN', 'WP6A窗口边界'),
      ConfA: await mkEmp('TEST_P06A_CF1', 'WP6A冲突异乡镇'),
      ConfB: await mkEmp('TEST_P06A_CF2', 'WP6A冲突同乡镇'),
      Pending: await mkEmp('TEST_P06A_PD', 'WP6A待审核'),
      Revoked: await mkEmp('TEST_P06A_RV', 'WP6A已撤销'),
      SoftUnit: await mkEmp('TEST_P06A_SDU', 'WP6A软删单元', true),
      Blank: await mkEmp('TEST_P06A_BK', 'WP6A空白乡镇'),
      Other: await mkEmp('TEST_P06A_OT', 'WP6A他人归属'),
    };

    const accountSpecs = [
      ['admin', 'admin', empIds.Admin],
      ['hsem', 'hse_manager', empIds.Hsem],
      ['tmA', 'township_manager', empIds.A],
      ['tmB', 'township_manager', empIds.B],
      ['giC', 'grid_inspector', empIds.C],
      ['tmTr', 'township_manager', empIds.D],
      ['tmLeft', 'township_manager', empIds.Left],
      ['tmSoft', 'township_manager', empIds.SoftHttp],
      ['tmUnb', 'township_manager', empIds.Unb],
      ['tmIna', 'township_manager', empIds.Ina],
      ['noemp', 'township_manager', null],
      ['viewer', 'viewer', empIds.Viewer],
    ];
    for (const [key, role, empId] of accountSpecs) {
      const uid = (await pool.query(
        'INSERT INTO public.users (username, password_hash, role, real_name, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,true) RETURNING id',
        ['wp6a_' + key, pwdHash, role, 'WP6A-' + key, empId]
      )).rows[0].id;
      userIds[key] = uid;
      if (empId != null) {
        await pool.query(
          `INSERT INTO public.wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
           VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '1 hour', now())`,
          [APPID, 'wp6a_openid_' + key, uid, empId]
        );
      }
    }

    async function insMap(empId, town, validFrom, validTo = null, opts = {}) {
      await pool.query(
        `INSERT INTO public.test_p06_org_mapping_fixture
           (employee_id, township_code, project_code, grid_code, org_unit_id, valid_from, valid_to, employment_status, review_status, record_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [empId, town, opts.projectCode || 'PROJ_P06A', opts.gridCode || 'g-p06a-01', opts.orgUnitId || 8801,
         validFrom, validTo, opts.employmentStatus || 'active', opts.reviewStatus || 'approved', opts.recordStatus || 'active']
      );
    }

    await insMap(empIds.A, 'TX_A', '2026-01-01', null, { orgUnitId: 8801 });
    await insMap(empIds.C, 'TX_A', '2026-01-01', null);
    await insMap(empIds.D, 'TX_A', '2026-01-01', '2026-07-01');
    await insMap(empIds.D, 'TX_B', '2026-07-01', null, { orgUnitId: 8802 });
    await insMap(empIds.Left, 'TX_A', '2026-01-01', null);
    await insMap(empIds.SoftHttp, 'TX_A', '2026-01-01', null);
    await insMap(empIds.Unb, 'TX_A', '2026-01-01', null);
    await insMap(empIds.Ina, 'TX_A', '2026-01-01', null);
    await insMap(empIds.Win, 'TX_A', '2026-03-10', null);
    await insMap(empIds.ConfA, 'TX_A', '2026-01-01', null);
    await insMap(empIds.ConfA, 'TX_B', '2026-01-01', null);
    await insMap(empIds.ConfB, 'TX_A', '2026-01-01', null);
    await insMap(empIds.ConfB, 'TX_A', '2026-01-01', null);
    await insMap(empIds.Pending, 'TX_A', '2026-01-01', null, { reviewStatus: 'pending' });
    await insMap(empIds.Revoked, 'TX_A', '2026-01-01', null, { recordStatus: 'revoked' });
    await insMap(empIds.SoftUnit, 'TX_A', '2026-01-01', null);
    await insMap(empIds.Blank, '   ', '2026-01-01', null);
    // employment_status='left' 独立验证行（Viewer 被 RBAC 拦截不用于其他映射断言；OM-08 专测其不返回映射）
    await insMap(empIds.Viewer, 'TX_A', '2026-01-01', null, { employmentStatus: 'left' });

    // 业务数据：TX_A 与 TX_B 混合，含本乡镇他人记录、本人在异乡镇记录
    await pool.query(
      `INSERT INTO public.r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES
       ('wp6a_ins_A1','TX_A',$1,now(),'WP6A甲在A'),
       ('wp6a_ins_A2','TX_A',$2,now(),'WP6A丙在A'),
       ('wp6a_ins_A3','TX_A',$3,now(),'WP6A他人在A'),
       ('wp6a_ins_B1','TX_B',$4,now(),'WP6A乙在B'),
       ('wp6a_ins_B2','TX_B',$1,now(),'WP6A甲曾在B'),
       ('wp6a_ins_B3','TX_B',$3,now(),'WP6A他人在B'),
       ('wp6a_ins_D1','TX_B',$5,now(),'WP6A丁在B'),
       ('wp6a_ins_L1','TX_B',$6,now(),'WP6A离职测试员在B')`,
      [empIds.A, empIds.C, empIds.Other, empIds.B, empIds.D, empIds.Left]
    );
    await pool.query(
      `INSERT INTO public.r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id, review_status) VALUES
       ('wp6a_tv_A1','TX_A',now(),$1,$1,'pending'),
       ('wp6a_tv_A2','TX_A',now(),$2,$2,'pending'),
       ('wp6a_tv_B1','TX_B',now(),$3,$3,'pending'),
       ('wp6a_tv_B2','TX_B',now(),$4,$4,'pending')`,
      [empIds.C, empIds.Other, empIds.B, empIds.A]
    );

    const bizIds = (await pool.query("SELECT id, client_request_id FROM public.r04_grid_inspection_records WHERE starts_with(client_request_id,'wp6a_')")).rows;
    const insIdByReq = Object.fromEntries(bizIds.map((r) => [r.client_request_id, Number(r.id)]));
    const tvRows = (await pool.query("SELECT id, client_request_id FROM public.r04_three_violation_records WHERE starts_with(client_request_id,'wp6a_')")).rows;
    const tvIdByReq = Object.fromEntries(tvRows.map((r) => [r.client_request_id, Number(r.id)]));
    seedIds = { insIdByReq, tvIdByReq };

    app = buildApp();

    function httpGet(key, fullPath) {
      return supertest(app).get(fullPath).set('Authorization', 'Bearer ' + tokens[key]);
    }
    function wp6aIds(rows) {
      return rows.filter((r) => r.client_request_id && String(r.client_request_id).startsWith('wp6a_')).map((r) => r.client_request_id).sort();
    }

    // —— orgMapping 真实 PG 测试 ——
    await test('OM-01 未配置 tableName 且未设环境变量：直接返回 null 且 0 次 SQL（绝不默认 employee_assignment/hse_org_unit）', async () => {
      let calls = 0;
      const countingDb = { query: (...a) => { calls++; return pool.query(...a); } };
      const r = orgMapping.createOrgMappingResolver({ db: countingDb, logger: quietLogger });
      assert.strictEqual(await r(empIds.A), null);
      assert.strictEqual(calls, 0, '未配置表名不得发出任何 SQL');
    });

    await test('OM-02 非法/注入 tableName（含显式空串不回落 env）→ null、0 SQL、employee 表行数不变', async () => {
      process.env.R04_ORG_MAPPING_TABLE = FIXTURE_TABLE;
      try {
        const badNames = [
          'x; DROP TABLE public.employee--', 'public.t" OR "1"="1', 'public..mapping', 'public.t;--',
          'public.t where 1=1', '123table', '', '   ', 'a.b.c',
        ];
        const empBefore = (await pool.query('SELECT count(*)::int AS c FROM public.employee')).rows[0].c;
        for (const bad of badNames) {
          let calls = 0;
          const countingDb = { query: (...a) => { calls++; return pool.query(...a); } };
          const r = orgMapping.createOrgMappingResolver({ db: countingDb, tableName: bad, logger: quietLogger });
          assert.strictEqual(await r(empIds.A), null, '非法表名须返回 null: ' + JSON.stringify(bad));
          assert.strictEqual(calls, 0, '非法表名不得发 SQL: ' + bad);
        }
        const empAfter = (await pool.query('SELECT count(*)::int AS c FROM public.employee')).rows[0].c;
        assert.strictEqual(empAfter, empBefore, 'employee 行数不得变化');
      } finally {
        delete process.env.R04_ORG_MAPPING_TABLE;
      }
    });

    await test('OM-03 有效唯一映射真实 PG 命中：返回完整契约字段', async () => {
      const m = await quietResolver(empIds.A, { asOfDate: '2026-06-15' });
      assert(m, '应命中唯一映射');
      assert.strictEqual(m.employeeId, Number(empIds.A));
      assert.strictEqual(m.townshipCode, 'TX_A');
      assert.strictEqual(m.orgUnitId, 8801);
      assert.strictEqual(m.projectCode, 'PROJ_P06A');
      assert.strictEqual(m.gridCode, 'g-p06a-01');
      assert.strictEqual(m.validFrom, '2026-01-01');
      assert.strictEqual(m.validTo, null);
    });

    await test('OM-04 半开区间 valid_from 边界：前一天 null、当天命中、open-ended 远期仍命中', async () => {
      assert.strictEqual(await quietResolver(empIds.Win, { asOfDate: '2026-03-09' }), null);
      const onDay = await quietResolver(empIds.Win, { asOfDate: '2026-03-10' });
      assert(onDay && onDay.townshipCode === 'TX_A');
      const farFuture = await quietResolver(empIds.Win, { asOfDate: '2099-12-31' });
      assert(farFuture && farFuture.townshipCode === 'TX_A');
    });

    await test('OM-05 半开区间 valid_to 调岗边界：前一天命中旧乡镇 TX_A、当天切换新乡镇 TX_B', async () => {
      const before = await quietResolver(empIds.D, { asOfDate: '2026-06-30' });
      assert(before && before.townshipCode === 'TX_A', '6-30 应属旧乡镇 TX_A');
      const onSwitch = await quietResolver(empIds.D, { asOfDate: '2026-07-01' });
      assert(onSwitch && onSwitch.townshipCode === 'TX_B', '7-1 应属新乡镇 TX_B（valid_to 排他）');
      const prevDay = await quietResolver(empIds.D, { asOfDate: '2026-06-29' });
      assert(prevDay && prevDay.townshipCode === 'TX_A');
    });

    await test('OM-06 有效期重叠冲突（两条不同乡镇 approved active）→ 返回 null 不猜', async () => {
      assert.strictEqual(await quietResolver(empIds.ConfA, { asOfDate: '2026-06-15' }), null);
    });

    await test('OM-07 同乡镇重复两行 approved active → 同样返回 null（LIMIT 2 双行即判冲突）', async () => {
      assert.strictEqual(await quietResolver(empIds.ConfB, { asOfDate: '2026-06-15' }), null);
    });

    await test('OM-08 非有效审核/记录/在职状态：pending、revoked、employment_status=left 均返回 null', async () => {
      assert.strictEqual(await quietResolver(empIds.Pending, { asOfDate: '2026-06-15' }), null);
      assert.strictEqual(await quietResolver(empIds.Revoked, { asOfDate: '2026-06-15' }), null);
      assert.strictEqual(await quietResolver(empIds.Viewer, { asOfDate: '2026-06-15' }), null, 'employment_status=left 不得返回映射');
    });

    await test('OM-09 员工已软删（employee.is_deleted=true）→ JOIN 拦截返回 null', async () => {
      assert.strictEqual(await quietResolver(empIds.SoftUnit, { asOfDate: '2026-06-15' }), null);
    });

    await test('OM-10 空白 township_code 与非法 employeeId 均返回 null（非法 employeeId 0 次 SQL）', async () => {
      assert.strictEqual(await quietResolver(empIds.Blank, { asOfDate: '2026-06-15' }), null);
      let calls = 0;
      const countingDb = { query: (...a) => { calls++; return pool.query(...a); } };
      const r = orgMapping.createOrgMappingResolver({ db: countingDb, tableName: FIXTURE_TABLE, logger: quietLogger });
      for (const badId of [null, undefined, '', 'abc', 0, -1, 1.5, true]) {
        assert.strictEqual(await r(badId), null);
      }
      assert.strictEqual(calls, 0);
    });

    await test('OM-11 缺表（42P01）fail-closed：返回 null 不抛异常，logger.warn 仅含脱敏错误码', async () => {
      const localLog = { warnings: [], warn(m) { this.warnings.push(String(m)); } };
      const r = orgMapping.createOrgMappingResolver({ db: pool, tableName: MISSING_TABLE, logger: localLog });
      const out = await r(empIds.A);
      assert.strictEqual(out, null);
      assert.strictEqual(localLog.warnings.length, 1);
      assert(localLog.warnings[0].includes('42P01'), 'warn 应含 PG 错误码 42P01');
      assert(!localLog.warnings[0].includes('does not exist'), 'warn 不得直接拼原始报错消息');
    });

    await test('OM-12 缺列（42703）与连接异常均 fail-closed 返回 null 不抛给调用方', async () => {
      const rBadCol = orgMapping.createOrgMappingResolver({ db: pool, tableName: BADCOL_TABLE, logger: quietLogger });
      assert.strictEqual(await rBadCol(1, { asOfDate: '2026-06-15' }), null);
      const failingDb = { query: async () => { throw Object.assign(new Error('connection refused secret detail'), { code: 'ECONNREFUSED' }); } };
      const rConn = orgMapping.createOrgMappingResolver({ db: failingDb, tableName: FIXTURE_TABLE, logger: quietLogger });
      assert.strictEqual(await rConn(empIds.A), null);
    });

    await test('OM-13 非法日历日 asOfDate 返回 null 且不发 SQL；now 函数注入按本地日期裁决', async () => {
      let calls = 0;
      const countingDb = { query: (...a) => { calls++; return pool.query(...a); } };
      const r = orgMapping.createOrgMappingResolver({ db: countingDb, tableName: FIXTURE_TABLE, logger: quietLogger });
      for (const badDate of ['2026-02-30', '2026-13-01', '2026-1-1', '2026/03/10', 'not-a-date']) {
        assert.strictEqual(await r(empIds.A, { asOfDate: badDate }), null, badDate + ' 应判非法');
      }
      assert.strictEqual(calls, 0, '非法 asOfDate 不得发 SQL 也不得回退今天');
      const rNowBefore = orgMapping.createOrgMappingResolver({ db: pool, tableName: FIXTURE_TABLE, now: () => new Date(2026, 2, 9, 12, 0, 0), logger: quietLogger });
      assert.strictEqual(await rNowBefore(empIds.Win), null);
      const rNowOn = orgMapping.createOrgMappingResolver({ db: pool, tableName: FIXTURE_TABLE, now: () => new Date(2026, 2, 10, 12, 0, 0), logger: quietLogger });
      assert((await rNowOn(empIds.Win)) !== null);
    });

    await test('OM-14 显式设置 R04_ORG_MAPPING_TABLE 环境变量时可作为配置来源（测后清除）', async () => {
      process.env.R04_ORG_MAPPING_TABLE = FIXTURE_TABLE;
      try {
        const r = orgMapping.createOrgMappingResolver({ db: pool, logger: quietLogger });
        const m = await r(empIds.A, { asOfDate: '2026-06-15' });
        assert(m && m.townshipCode === 'TX_A');
        const viaHelper = await orgMapping.resolveEmployeeTownship(empIds.A, { db: pool, asOfDate: '2026-06-15', logger: quietLogger });
        assert(viaHelper && viaHelper.townshipCode === 'TX_A');
      } finally {
        delete process.env.R04_ORG_MAPPING_TABLE;
      }
    });

    // —— townshipScope 四态纯逻辑/注入 ——
    await test('TS-01 PRIVILEGED（admin/hse_manager）：显式 townshipCode 生效，且不调用 resolver（计数桩 0 次）', async () => {
      let calls = 0;
      const spyResolver = async () => { calls++; return { townshipCode: 'TX_A' }; };
      for (const role of ['admin', 'hse_manager']) {
        const s = await resolveTownQueryScopeWithMapping({ role, employeeId: 101 }, 'TX_B', spyResolver, {});
        assert.strictEqual(s.identityState, IDENTITY_STATES.PRIVILEGED);
        assert.strictEqual(s.selfEmployeeId, null);
        assert.strictEqual(s.townshipCode, 'TX_B');
        assertTownQueryScopeAllowed(s);
        assert.doesNotThrow(() => assertRecordInScope({ role, employeeId: 101 }, { township_code: 'TX_A' }, s));
      }
      assert.strictEqual(calls, 0, '特权角色不得查询映射表');
    });

    await test('TS-02 MAPPED（township_manager 唯一映射）：selfEmployeeId=null、townshipCode=映射值，伪造 queryTownshipCode 被忽略', async () => {
      const s = await resolveTownQueryScopeWithMapping({ role: 'township_manager', employeeId: empIds.A }, 'TX_B', quietResolver, { mappableRoles: MAPPABLE_ROLES });
      assert.strictEqual(s.identityState, IDENTITY_STATES.MAPPED);
      assert.strictEqual(s.selfEmployeeId, null);
      assert.strictEqual(s.townshipCode, 'TX_A');
    });

    await test('TS-03 mappableRoles 角色白名单：grid_inspector 有映射仍 SELF 且短路 0 次查询；不限白名单时可 MAPPED', async () => {
      let calls = 0;
      const spyResolver = async () => { calls++; return { employeeId: empIds.C, townshipCode: 'TX_A' }; };
      const s1 = await resolveTownQueryScopeWithMapping({ role: 'grid_inspector', employeeId: empIds.C }, 'TX_B', spyResolver, { mappableRoles: ['township_manager'] });
      assert.strictEqual(s1.identityState, IDENTITY_STATES.SELF);
      assert.strictEqual(s1.selfEmployeeId, Number(empIds.C));
      assert.strictEqual(s1.townshipCode, null);
      assert.strictEqual(s1.reason, 'ROLE_NOT_MAPPABLE');
      assert.strictEqual(calls, 0, '角色不在 mappableRoles 内应直接 SELF 不查映射');
      const s2 = await resolveTownQueryScopeWithMapping({ role: 'grid_inspector', employeeId: empIds.C }, 'TX_B', spyResolver, {});
      assert.strictEqual(s2.identityState, IDENTITY_STATES.MAPPED);
      assert.strictEqual(s2.townshipCode, 'TX_A');
      assert.strictEqual(calls, 1);
    });

    await test('TS-04 SELF 降级矩阵：无映射 / resolver 抛错 / employeeId 不一致 / 空 townshipCode 均 SELF 且忽略伪造参数', async () => {
      const actor = { role: 'township_manager', employeeId: empIds.B };
      const cases = [
        async () => null,
        async () => { throw new Error('resolver crash'); },
        async () => ({ employeeId: empIds.A, townshipCode: 'TX_A' }), // employeeId 与 actor 不符
        async () => ({ employeeId: empIds.B, townshipCode: '   ' }),
        async () => ({ employeeId: empIds.B, townshipCode: 123 }), // 非字符串不猜
      ];
      for (const fn of cases) {
        const s = await resolveTownQueryScopeWithMapping(actor, 'TX_A', fn, {});
        assert.strictEqual(s.identityState, IDENTITY_STATES.SELF);
        assert.strictEqual(s.selfEmployeeId, Number(empIds.B));
        assert.strictEqual(s.townshipCode, null);
      }
      // 未传 resolver 且未配环境变量 → 默认走 orgMapping 默认解析（无表名返回 null）→ SELF
      const sDefault = await resolveTownQueryScopeWithMapping(actor, 'TX_A', null, { db: pool });
      assert.strictEqual(sDefault.identityState, IDENTITY_STATES.SELF);
    });

    await test('TS-05 UNBOUND：actor/employeeId 缺失或非法 → identityState=UNBOUND 且 scope/record 断言均抛 403', async () => {
      const badActors = [null, undefined, {}, { role: 'township_manager', employeeId: null }, { role: 'township_manager', employeeId: '' }, { role: 'township_manager', employeeId: 'abc' }, { role: 'township_manager', employeeId: -5 }];
      for (const a of badActors) {
        const s = await resolveTownQueryScopeWithMapping(a, 'TX_A', quietResolver, {});
        assert.strictEqual(s.identityState, IDENTITY_STATES.UNBOUND);
        assert.strictEqual(s.selfEmployeeId, null);
        assert.strictEqual(s.townshipCode, null);
        assert.strictEqual(s.httpStatus, 403);
        assert.strictEqual(s.errorCode, 'TOWNSHIP_SCOPE_UNBOUND');
        assert.throws(() => assertTownQueryScopeAllowed(s), (e) => e.code === 'TOWNSHIP_SCOPE_UNBOUND' && e.httpStatus === 403);
        assert.throws(() => assertRecordInScope(a || { role: 'township_manager' }, { township_code: 'TX_A' }, s), (e) => e.code === 'TOWNSHIP_SCOPE_UNBOUND' && e.httpStatus === 403);
      }
      assert.throws(() => assertTownQueryScopeAllowed(null), (e) => e.httpStatus === 403);
    });

    await test('TS-06 assertRecordInScope 第 3 参：MAPPED 本乡镇放行/跨乡镇 403/无 township 字段不回退按人放行；SELF 仅本人', async () => {
      const actor = { role: 'township_manager', employeeId: empIds.A };
      const mScope = { identityState: IDENTITY_STATES.MAPPED, selfEmployeeId: null, townshipCode: 'TX_A' };
      assert.doesNotThrow(() => assertRecordInScope(actor, { township_code: 'TX_A', violator_employee_id: empIds.Other }, mScope));
      assert.doesNotThrow(() => assertRecordInScope(actor, { townshipCode: 'TX_A' }, mScope));
      assert.throws(() => assertRecordInScope(actor, { township_code: 'TX_B', violator_employee_id: empIds.A }, mScope), (e) => e.code === 'TOWNSHIP_SCOPE_FORBIDDEN' && e.httpStatus === 403);
      assert.throws(() => assertRecordInScope(actor, { inspector_employee_id: empIds.A }, mScope), (e) => e.code === 'TOWNSHIP_SCOPE_FORBIDDEN', 'MAPPED 下记录无 township 字段绝不能回退按人放行');
      assert.throws(() => assertRecordInScope(actor, { township_code: '', inspector_employee_id: empIds.A }, mScope), (e) => e.code === 'TOWNSHIP_SCOPE_FORBIDDEN');

      const selfScope = { identityState: IDENTITY_STATES.SELF, selfEmployeeId: empIds.A, townshipCode: null };
      assert.doesNotThrow(() => assertRecordInScope(actor, { township_code: 'TX_A', inspector_employee_id: empIds.A }, selfScope));
      assert.throws(() => assertRecordInScope(actor, { township_code: 'TX_A', inspector_employee_id: empIds.C }, selfScope), (e) => e.code === 'TOWNSHIP_SCOPE_FORBIDDEN');
      assert.throws(() => assertRecordInScope(actor, { township_code: 'TX_A' }, { identityState: 'BOGUS_STATE' }), (e) => e.httpStatus === 403);
    });

    // —— 真实登录与 HTTP 集成 ——
    await test('HTTP-01 12 个测试账号经真实 /auth/login（bcrypt 校验）获取系统 JWT access token', async () => {
      for (const key of Object.keys(userIds)) {
        const r = await supertest(app).post('/auth/login').send({ username: 'wp6a_' + key, password: 'TEST_ONLY_Aa1!85e662af754f4955' });
        assert.strictEqual(r.status, 200, key + ' 登录失败: ' + JSON.stringify(r.body).slice(0, 120));
        assert(r.body.data && r.body.data.token, key + ' 应返回 token');
        const decoded = jwt.decode(r.body.data.token);
        assert(decoded && decoded.type === 'access', key + ' 应为 access token');
        tokens[key] = r.body.data.token;
      }
    });

    await test('HTTP-02 MAPPED township_manager：看本乡镇全镇巡查（含他人）、不看异乡镇，伪造 townshipCode 无效', async () => {
      const r1 = await httpGet('tmA', '/api/mobile/v1/patrol/records');
      assert.strictEqual(r1.status, 200, JSON.stringify(r1.body).slice(0, 200));
      assert.strictEqual(r1.body.data.identityState, 'MAPPED');
      assert(r1.body.data.rows.every((x) => x.township_code === 'TX_A'), 'MAPPED 结果必须全部属于 TX_A');
      const ids = wp6aIds(r1.body.data.rows);
      assert(ids.includes('wp6a_ins_A2'), 'MAPPED 应能看到本乡镇他人（丙）的巡查');
      assert(ids.includes('wp6a_ins_A3'), 'MAPPED 应能看到本乡镇他人（他人归属）的巡查');
      assert(!ids.includes('wp6a_ins_B1') && !ids.includes('wp6a_ins_B2') && !ids.includes('wp6a_ins_B3'), 'MAPPED 不得看到 TX_B 记录（含本人曾在 TX_B 的记录）');

      const r2 = await httpGet('tmA', '/api/mobile/v1/patrol/records?townshipCode=TX_B');
      assert.strictEqual(r2.status, 200);
      assert.deepStrictEqual(wp6aIds(r2.body.data.rows), ids, '伪造 townshipCode=TX_B 不得改变 MAPPED 结果');
    });

    await test('HTTP-03 MAPPED 三违：列表含本乡镇他人违章，详情本乡镇他人 200 / 跨乡镇 403 且不透泄', async () => {
      const list = await httpGet('tmA', '/api/mobile/v1/three-violations?townshipCode=TX_B');
      assert.strictEqual(list.status, 200);
      assert(list.body.data.rows.every((x) => x.township_code === 'TX_A'));
      const ids = wp6aIds(list.body.data.rows);
      assert(ids.includes('wp6a_tv_A1') && ids.includes('wp6a_tv_A2'));
      assert(!ids.includes('wp6a_tv_B1') && !ids.includes('wp6a_tv_B2'));

      const ownTownOtherViolator = await httpGet('tmA', '/api/mobile/v1/three-violations/' + seedIds.tvIdByReq.wp6a_tv_A1);
      assert.strictEqual(ownTownOtherViolator.status, 200, 'MAPPED 详情：本乡镇他人违章应放行');
      assert.strictEqual(ownTownOtherViolator.body.data.township_code, 'TX_A');

      const crossTown = await httpGet('tmA', '/api/mobile/v1/three-violations/' + seedIds.tvIdByReq.wp6a_tv_B1);
      assert.strictEqual(crossTown.status, 403);
      assert.strictEqual(crossTown.body.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN');
      assertNoLeak(crossTown.body);
    });

    await test('HTTP-04 无映射 township_manager 降级 SELF：仅本人记录，伪造 townshipCode 与跨乡镇详情均被拒', async () => {
      const r1 = await httpGet('tmB', '/api/mobile/v1/patrol/records');
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.body.data.identityState, 'SELF');
      assert(r1.body.data.rows.length >= 1);
      assert(r1.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empIds.B)), '无映射 township_manager 仅见本人巡查');
      assert.deepStrictEqual(wp6aIds(r1.body.data.rows), ['wp6a_ins_B1']);

      const r2 = await httpGet('tmB', '/api/mobile/v1/patrol/records?townshipCode=TX_A');
      assert.deepStrictEqual(wp6aIds(r2.body.data.rows), ['wp6a_ins_B1'], '伪造 townshipCode 对 SELF 无效');

      const tvList = await httpGet('tmB', '/api/mobile/v1/three-violations?townshipCode=TX_A');
      assert(tvList.body.data.rows.every((x) => Number(x.violator_employee_id) === Number(empIds.B)));

      const ownDetail = await httpGet('tmB', '/api/mobile/v1/three-violations/' + seedIds.tvIdByReq.wp6a_tv_B1);
      assert.strictEqual(ownDetail.status, 200);
      const otherDetail = await httpGet('tmB', '/api/mobile/v1/three-violations/' + seedIds.tvIdByReq.wp6a_tv_A1);
      assert.strictEqual(otherDetail.status, 403);
      assert.strictEqual(otherDetail.body.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN');
    });

    await test('HTTP-05 mappableRoles 限制：grid_inspector 有映射在主前缀仍 SELF，在不限角色前缀下 MAPPED', async () => {
      const rMain = await httpGet('giC', '/api/mobile/v1/patrol/records?townshipCode=TX_B');
      assert.strictEqual(rMain.status, 200);
      assert.strictEqual(rMain.body.data.identityState, 'SELF');
      assert(rMain.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empIds.C)));
      assert.deepStrictEqual(wp6aIds(rMain.body.data.rows), ['wp6a_ins_A2']);

      const rAll = await httpGet('giC', '/api/p06-allroles/patrol/records');
      assert.strictEqual(rAll.status, 200);
      assert.strictEqual(rAll.body.data.identityState, 'MAPPED');
      assert(rAll.body.data.rows.every((x) => x.township_code === 'TX_A'));
      assert(wp6aIds(rAll.body.data.rows).includes('wp6a_ins_A1'), '不限 mappableRoles 时 giC 映射生效可见同乡镇甲的记录');
    });

    await test('HTTP-06 PRIVILEGED：admin 与 hse_manager 全量可见且显式 townshipCode 过滤生效', async () => {
      for (const key of ['admin', 'hsem']) {
        const all = await httpGet(key, '/api/mobile/v1/patrol/records');
        assert.strictEqual(all.status, 200);
        assert.strictEqual(all.body.data.identityState, 'PRIVILEGED');
        const idsAll = wp6aIds(all.body.data.rows);
        assert(idsAll.includes('wp6a_ins_A1') && idsAll.includes('wp6a_ins_B1'), key + ' 应同时可见 TX_A 与 TX_B');
        const filtered = await httpGet(key, '/api/mobile/v1/patrol/records?townshipCode=TX_B');
        assert(filtered.body.data.rows.every((x) => x.township_code === 'TX_B'));
        assert.deepStrictEqual(wp6aIds(filtered.body.data.rows), ['wp6a_ins_B1', 'wp6a_ins_B2', 'wp6a_ins_B3', 'wp6a_ins_D1', 'wp6a_ins_L1']);
      }
    });

    await test('HTTP-07 调岗半开区间 HTTP 边界：asOfDate 切换乡镇，伪造 townshipCode 无效，非法日期降 SELF', async () => {
      const beforeSwitch = await httpGet('tmTr', '/api/mobile/v1/patrol/records?asOfDate=2026-06-30');
      assert.strictEqual(beforeSwitch.status, 200);
      assert.strictEqual(beforeSwitch.body.data.identityState, 'MAPPED');
      assert.deepStrictEqual(wp6aIds(beforeSwitch.body.data.rows), ['wp6a_ins_A1', 'wp6a_ins_A2', 'wp6a_ins_A3']);

      const onSwitch = await httpGet('tmTr', '/api/mobile/v1/patrol/records?asOfDate=2026-07-01&townshipCode=TX_A');
      assert.strictEqual(onSwitch.status, 200);
      assert.strictEqual(onSwitch.body.data.identityState, 'MAPPED');
      assert(onSwitch.body.data.rows.every((x) => x.township_code === 'TX_B'), '7-1 起应只看 TX_B 即便伪造 townshipCode=TX_A');
      assert(wp6aIds(onSwitch.body.data.rows).includes('wp6a_ins_B1') && !wp6aIds(onSwitch.body.data.rows).includes('wp6a_ins_A1'));

      const badDate = await httpGet('tmTr', '/api/mobile/v1/patrol/records?asOfDate=2026-02-30');
      assert.strictEqual(badDate.status, 200);
      assert.strictEqual(badDate.body.data.identityState, 'SELF');
      assert(badDate.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empIds.D)), '非法 asOfDate 降级 SELF 仅本人');
    });

    await test('HTTP-08 UNBOUND 双防线：(a) 未绑员工账号被 mobileAuthGuard 403 拦截；(b) 漏挂守卫时 scope+assert 仍 403 不查全表', async () => {
      const rGuard = await httpGet('noemp', '/api/mobile/v1/patrol/records');
      assert.strictEqual(rGuard.status, 403);
      assert.strictEqual(rGuard.body.errorCode, 'EMPLOYEE_NOT_BOUND');
      assertNoLeak(rGuard.body);

      const rDefensive = await httpGet('tmA', '/api/p06-defensive-unbound/patrol/records');
      assert.strictEqual(rDefensive.status, 403, 'UNBOUND 必须 403 而非空 WHERE 全表查询');
      assert.strictEqual(rDefensive.body.errorCode, 'TOWNSHIP_SCOPE_UNBOUND');
      assertNoLeak(rDefensive.body);
    });

    await test('HTTP-09 resolver 抛异常时 HTTP 不 500 不泄乡镇：自动降级 SELF 仅本人数据', async () => {
      const r = await httpGet('tmA', '/api/p06-failing/patrol/records?townshipCode=TX_A');
      assert.strictEqual(r.status, 200, 'resolver 抛错应 fail-closed 降级 SELF 返回 200 本人数据，而非 500');
      assert.strictEqual(r.body.data.identityState, 'SELF');
      assert(r.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empIds.A)));
      assert(!JSON.stringify(r.body).includes('simulated mapping store failure'), '响应不得泄漏 resolver 内部异常消息');
      assertNoLeak(r.body);
    });

    await test('HTTP-10 离职实时生效（不依赖 JWT 快照）：employment_status 改 left 后同一 token 立即降 SELF', async () => {
      const r1 = await httpGet('tmLeft', '/api/mobile/v1/patrol/records');
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.body.data.identityState, 'MAPPED');
      assert(r1.body.data.rows.every((x) => x.township_code === 'TX_A'));

      await pool.query("UPDATE public.test_p06_org_mapping_fixture SET employment_status='left' WHERE employee_id=$1", [empIds.Left]);
      const r2 = await httpGet('tmLeft', '/api/mobile/v1/patrol/records?townshipCode=TX_A');
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.body.data.identityState, 'SELF', '离职后同一 JWT 应立即降级 SELF');
      assert(r2.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empIds.Left)));
      assert.deepStrictEqual(wp6aIds(r2.body.data.rows), ['wp6a_ins_L1']);
    });

    await test('HTTP-11 员工软删实时生效：is_deleted=true 后同一 JWT 被守卫拒绝（409 EMPLOYEE_DELETED），scope 解析亦 SELF', async () => {
      const before = await httpGet('tmSoft', '/api/mobile/v1/patrol/records');
      assert.strictEqual(before.status, 200);
      assert.strictEqual(before.body.data.identityState, 'MAPPED');

      await pool.query('UPDATE public.employee SET is_deleted=true WHERE id=$1', [empIds.SoftHttp]);
      const after = await httpGet('tmSoft', '/api/mobile/v1/patrol/records');
      assert.strictEqual(after.status, 409, '软删员工应被实时身份解析拒绝');
      assert.strictEqual(after.body.errorCode, 'EMPLOYEE_DELETED');
      assertNoLeak(after.body);

      const s = await resolveTownQueryScopeWithMapping({ role: 'township_manager', employeeId: empIds.SoftHttp }, null, quietResolver, {});
      assert.strictEqual(s.identityState, 'SELF', '映射解析器 JOIN employee 拦截软删 → SELF');
    });

    await test('HTTP-12 微信解绑实时生效：bind_status 改 unbound 后同一 JWT 立即 401（映射仍 active+approved 也无效）', async () => {
      const before = await httpGet('tmUnb', '/api/mobile/v1/patrol/records');
      assert.strictEqual(before.status, 200);
      assert.strictEqual(before.body.data.identityState, 'MAPPED');

      await pool.query("UPDATE public.wechat_user_bindings SET bind_status='unbound', unbound_at=now() WHERE user_id=$1", [userIds.tmUnb]);
      const after = await httpGet('tmUnb', '/api/mobile/v1/patrol/records');
      assert.strictEqual(after.status, 401, '解绑后原 token 必须 401');
      assertNoLeak(after.body);
    });

    await test('HTTP-13 账号停用实时生效：users.is_active=false 后同一 JWT 立即被拦截（403）', async () => {
      const before = await httpGet('tmIna', '/api/mobile/v1/patrol/records');
      assert.strictEqual(before.status, 200);
      assert.strictEqual(before.body.data.identityState, 'MAPPED');

      await pool.query('UPDATE public.users SET is_active=false WHERE id=$1', [userIds.tmIna]);
      const after = await httpGet('tmIna', '/api/mobile/v1/patrol/records');
      assert([401, 403].includes(after.status), '停用账号应 401/403，实际=' + after.status);
      assertNoLeak(after.body);
    });

    await test('HTTP-14 未接线的 P05 原路由行为不变（仍强制 SELF）；RBAC 与 404 受控不旁路', async () => {
      const p05 = await supertest(app).get('/p05-mobile/patrol/records?townshipCode=TX_A').set('Authorization', 'Bearer ' + tokens.tmA);
      assert.strictEqual(p05.status, 200);
      assert(p05.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empIds.A)), '原 mobileV1R04Read 未修改，仍按 P05 强制 SELF');

      const viewerResp = await httpGet('viewer', '/api/mobile/v1/patrol/records');
      assert.strictEqual(viewerResp.status, 403, 'viewer 被 routeRbac 矩阵拦截');
      assert.strictEqual(viewerResp.body.errorCode, 'ROLE_NOT_PERMITTED');
      assertNoLeak(viewerResp.body);

      const notFound = await httpGet('tmA', '/api/mobile/v1/three-violations/999999999');
      assert.strictEqual(notFound.status, 404, '不存在三违应受控 404');
      assertNoLeak(notFound.body);

      const noToken = await supertest(app).get('/api/mobile/v1/patrol/records');
      assert.strictEqual(noToken.status, 401);
      assertNoLeak(noToken.body);
    });
  } finally {
    await test('S-99 清理守恒：seed 全量删除、fixture 表 DROP、各表计数回到基线、schema_migrations 未动、public 表回到 18 张', async () => {
      await cleanSeed(pool);
      for (const [k, sql] of Object.entries({
        users: 'SELECT count(*)::int AS c FROM public.users',
        employee: 'SELECT count(*)::int AS c FROM public.employee',
        wechat: 'SELECT count(*)::int AS c FROM public.wechat_user_bindings',
        ins: 'SELECT count(*)::int AS c FROM public.r04_grid_inspection_records',
        tv: 'SELECT count(*)::int AS c FROM public.r04_three_violation_records',
        login: 'SELECT count(*)::int AS c FROM public.login_attempts',
        migrations: 'SELECT count(*)::int AS c FROM public.schema_migrations',
      })) {
        const c = (await pool.query(sql)).rows[0].c;
        assert.strictEqual(c, baseline[k], k + ' 计数未回到基线：当前=' + c + ' 基线=' + baseline[k]);
      }
      const t = await pool.query("SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public'");
      assert.strictEqual(t.rows[0].c, 18, '清理后 public 表数必须回到 18');
      const leftover = await pool.query("SELECT count(*)::int AS c FROM public.users WHERE starts_with(username,'wp6a_')");
      assert.strictEqual(leftover.rows[0].c, 0);
    });
    await pool.end();
    await appPool.end();
  }

  const pass = results.filter((x) => x[0] === 'PASS').length;
  console.log('\nSUMMARY: ' + pass + '/' + results.length + ' PASS');
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error('FATAL', e && e.stack ? e.stack : e);
  process.exit(1);
});
