/**
 * HSE-R05-CODE-REVIEW-FIX06（WP-C）fail-closed 结构化可观测性与限频专项单测。
 * 仅 mock 验证日志白名单、脱敏、限频与 fail-closed 返回值/HTTP 响应不变；不连数据库、不写日志文件。
 */
'use strict';

jest.mock('../utils/logger', () => ({
  warn: jest.fn(),
  error: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));
jest.mock('../middleware/routeRbac', () => ({
  requireRouteAccess: () => (req, _res, next) => next(),
}));
jest.mock('../config/db', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
  isConnected: jest.fn(() => true),
}));

const express = require('express');
const request = require('supertest');
const logger = require('../utils/logger');
const failClosedObs = require('../services/failClosedObservability');
const orgMapping = require('../services/orgMapping');
const attachmentService = require('../services/attachmentService');
const townshipScope = require('../services/townshipScope');
const t1pg = require('../r04-modules/t1-patrol/pgRepository');

const ALLOWED_KEYS = failClosedObs.ALLOWED_META_KEYS;
const SENSITIVE_TOKENS = [
  'secret_table',
  'secret_crosswalk',
  'secret_patrol_table',
  'permission denied',
  'relation "',
  'SELECT township_code FROM',
  'SELECT m.employee_id',
  '宁津镇',
  'TX001',
  'TX002',
  'password',
  '424242',
];

function allLogPayloads() {
  return [...logger.warn.mock.calls, ...logger.error.mock.calls];
}

function expectSafeStructuredLogs() {
  const calls = allLogPayloads();
  for (const call of calls) {
    expect(typeof call[0]).toBe('string');
    expect(call.length).toBe(2);
    const meta = call[1];
    expect(meta && typeof meta === 'object').toBe(true);
    for (const k of Object.keys(meta)) expect(ALLOWED_KEYS.has(k)).toBe(true);
  }
  const serialized = JSON.stringify(calls);
  for (const token of SENSITIVE_TOKENS) {
    expect(serialized.includes(token)).toBe(false);
  }
  return calls;
}

function findMetaByErrorCode(code) {
  return allLogPayloads().map((c) => c[1]).filter((m) => m && m.errorCode === code);
}

function makeMockDb({ mapRows = [], mapErr = null, cwRowsBySource = [], cwRowsByTarget = [], cwErr = null } = {}) {
  return {
    query: jest.fn(async (sql) => {
      const s = String(sql);
      if (s === 'SELECT employee_id FROM public.users WHERE id = $1') {
        return { rows: [{ employee_id: 424242 }] };
      }
      if (s.includes('submitter_user_id, submitter_employee_id')) {
        return { rows: [{ submitter_user_id: 88888, submitter_employee_id: 77777, subject_employee_id: null }] };
      }
      if (s.includes('SELECT town, submitter_dept')) {
        return { rows: [{ town: '宁津镇', submitter_dept: '秘密部门名' }] };
      }
      if (s.includes('m.employment_status')) {
        if (mapErr) throw mapErr;
        return { rows: mapRows, rowCount: mapRows.length };
      }
      if (s.includes('source_code = $1')) {
        if (cwErr) throw cwErr;
        return { rows: cwRowsBySource, rowCount: cwRowsBySource.length };
      }
      if (s.includes('township_code = $1')) {
        if (cwErr) throw cwErr;
        return { rows: cwRowsByTarget, rowCount: cwRowsByTarget.length };
      }
      throw new Error('Unexpected SQL in unit mock');
    }),
  };
}

function mapRow(township = 'TX001') {
  return {
    employee_id: 424242, township_code: township, project_code: null, grid_code: null, org_unit_id: null,
    valid_from: '2026-01-01', valid_to: null,
  };
}

let savedOrgEnv;
let savedCwEnv;
beforeAll(() => {
  savedOrgEnv = process.env.R04_ORG_MAPPING_TABLE;
  savedCwEnv = process.env.R04_TOWNSHIP_CROSSWALK_TABLE;
  process.env.R04_ORG_MAPPING_TABLE = 'org_map';
  process.env.R04_TOWNSHIP_CROSSWALK_TABLE = 'crosswalk_map';
});
afterAll(() => {
  if (savedOrgEnv === undefined) delete process.env.R04_ORG_MAPPING_TABLE;
  else process.env.R04_ORG_MAPPING_TABLE = savedOrgEnv;
  if (savedCwEnv === undefined) delete process.env.R04_TOWNSHIP_CROSSWALK_TABLE;
  else process.env.R04_TOWNSHIP_CROSSWALK_TABLE = savedCwEnv;
});

beforeEach(() => {
  jest.clearAllMocks();
  failClosedObs._resetRateLimitForTests();
});

describe('WP-C orgMapping 结构化日志与 fail-closed 不变', () => {
  test('未配置表名 / 非法表名：返回 null、不发 SQL、输出 not_configured 限频日志且不泄露原始表名', async () => {
    const db = makeMockDb();
    const r1 = await orgMapping.resolveEmployeeTownship(424242, { db, tableName: null, source: 'test:unit' });
    const r2 = await orgMapping.resolveEmployeeTownship(424242, { db, tableName: 'bad; DROP TABLE x--', source: 'test:unit' });
    expect(r1).toBeNull();
    expect(r2).toBeNull();
    expect(db.query).not.toHaveBeenCalled();
    const metas = findMetaByErrorCode('ORG_MAP_NOT_CONFIGURED');
    expect(metas).toHaveLength(1); // 同窗口第二次被限频合并
    expect(metas[0]).toMatchObject({ component: 'org_mapping', outcome: 'not_configured', failureCategory: 'data_mapping' });
    expectSafeStructuredLogs();
  });

  test('无映射(0行) 与 未批准/已撤销(过滤后0行) 均记录 no_approved_active_row 且返回 null', async () => {
    const db = makeMockDb({ mapRows: [] });
    const r = await orgMapping.resolveEmployeeTownship(424242, { db, tableName: 'org_map' });
    expect(r).toBeNull();
    const metas = findMetaByErrorCode('ORG_MAP_NO_APPROVED_ACTIVE_ROW');
    expect(metas).toHaveLength(1);
    expect(metas[0]).toMatchObject({
      outcome: 'no_approved_active_row', rowCountObserved: 0, failureCategory: 'data_mapping',
    });
    expect(metas[0].component).toBe('org_mapping');
    expect(logger.warn).toHaveBeenCalled();
    expectSafeStructuredLogs();
  });

  test('重复/重叠映射（≥2行即使 township 相同）：返回 null 并记录冲突日志（不含 township 值）', async () => {
    const db = makeMockDb({ mapRows: [mapRow('TX001'), mapRow('TX001')] });
    const r = await orgMapping.resolveEmployeeTownship(424242, { db, tableName: 'org_map' });
    expect(r).toBeNull();
    const metas = findMetaByErrorCode('ORG_MAP_MULTIPLE_ACTIVE_ROWS');
    expect(metas).toHaveLength(1);
    expect(metas[0]).toMatchObject({ outcome: 'multiple_active_rows_conflict', failureCategory: 'data_conflict', rowCountObserved: 2 });
    expectSafeStructuredLogs();
  });

  test.each([
    ['42P01', 'relation "secret_table" does not exist'],
    ['42703', 'column m.secret_column does not exist'],
    ['42501', 'permission denied for table secret_table'],
    ['57014', 'canceling statement due to statement timeout'],
  ])('orgMapping 查询异常 SQLSTATE=%s → infrastructure error 日志且 sqlState 准确、返回 null、零泄露', async (code, msg) => {
    const db = makeMockDb({
      mapErr: Object.assign(new Error(msg), {
        code,
        query: 'SELECT m.employee_id FROM secret_table WHERE employee_id = 424242',
        detail: 'Key (employee_id)=(424242)',
        stack: 'Error: ' + msg + '\n    at secret (/app/server.js:1:1)',
      }),
    });
    const r = await orgMapping.resolveEmployeeTownship(424242, { db, tableName: 'org_map' });
    expect(r).toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
    const metas = findMetaByErrorCode('ORG_MAP_QUERY_FAILED');
    expect(metas).toHaveLength(1);
    expect(metas[0]).toMatchObject({ sqlState: code, failureCategory: 'infrastructure', outcome: 'query_failed' });
    expectSafeStructuredLogs();
  });

  test('恶意/非法 err.code 与无 code 异常一律降级 sqlState=UNKNOWN 且不泄露原始字符串', async () => {
    const badCodeErr = Object.assign(new Error('boom 424242'), { code: '42P01\nSELECT secret_table' });
    const r1 = await orgMapping.resolveEmployeeTownship(424242, {
      db: { query: async () => { throw badCodeErr; } }, tableName: 'org_map',
    });
    expect(r1).toBeNull();
    const m1 = findMetaByErrorCode('ORG_MAP_QUERY_FAILED')[0];
    expect(m1.sqlState).toBe('UNKNOWN');
    expectSafeStructuredLogs();

    failClosedObs._resetRateLimitForTests();
    jest.clearAllMocks();
    const r2 = await orgMapping.resolveEmployeeTownship(424242, {
      db: { query: async () => { throw new Error('secret_table timeout at 424242'); } }, tableName: 'org_map',
    });
    expect(r2).toBeNull();
    expect(findMetaByErrorCode('ORG_MAP_QUERY_FAILED')[0].sqlState).toBe('UNKNOWN');
    expectSafeStructuredLogs();
  });

  test('正常唯一映射：返回原映射对象且不产生任何 warn/error 日志', async () => {
    const db = makeMockDb({ mapRows: [mapRow('TX001')] });
    const r = await orgMapping.resolveEmployeeTownship(424242, { db, tableName: 'org_map' });
    expect(r).toMatchObject({ employeeId: 424242, townshipCode: 'TX001' });
    expect(allLogPayloads()).toHaveLength(0);
  });

  test('logger 自身抛异常时绝不改变 fail-closed 返回 null', async () => {
    const db = makeMockDb({ mapErr: Object.assign(new Error('fail'), { code: '42P01' }) });
    const throwingLogger = {
      error() { throw new Error('logger down'); },
      warn() { throw new Error('logger down'); },
    };
    const r = await orgMapping.resolveEmployeeTownship(424242, { db, tableName: 'org_map', logger: throwingLogger });
    expect(r).toBeNull();
  });
});

describe('WP-C crosswalk 与附件 ACL 可观测性（返回值与 403 契约不变）', () => {
  const baseUser = { id: 77, role: 'township_manager', permissions: ['hse:mobile:activity:view'] };
  const row = { biz_type: 'training_activity', biz_id: 10, status: 'bound', uploader_user_id: 88888 };

  async function runAcl(opts) {
    const db = makeMockDb({
      mapRows: [mapRow('TX001')],
      cwRowsBySource: opts.cwRowsBySource || [],
      cwRowsByTarget: opts.cwRowsByTarget || [],
      cwErr: opts.cwErr || null,
    });
    const canView = await attachmentService.canViewBoundBusiness({
      db, user: baseUser, employeeId: 424242, row,
    });
    let authResult;
    try {
      await attachmentService.authorizeAttachmentRow({
        db: {
          query: async (sql, params) => {
            if (String(sql).includes('public.biz_attachments')) return { rows: [row] };
            return db.query(sql, params);
          },
        },
        user: baseUser, employeeId: 424242, attachmentId: 1,
      });
      authResult = 'ALLOWED';
    } catch (e) {
      authResult = `${e.httpStatus || e.status || e.statusCode || (e.code && typeof e.code === 'number' ? e.code : 'ERR')}:${e.errorCode}`;
    }
    return { canView, authResult, db };
  }

  test('crosswalk 对照组（approved+active 中文映射到 canonical）：放行 true 且无误报日志', async () => {
    const res = await runAcl({ cwRowsBySource: [{ township_code: 'TX001' }] });
    expect(res.canView).toBe(true);
    expect(res.authResult).toBe('ALLOWED');
    expect(allLogPayloads()).toHaveLength(0);
  });

  test('crosswalk 未批准/已失效（approved/active 过滤后 0 行）：false + 403 且产生 crosswalk 日志', async () => {
    const res = await runAcl({ cwRowsBySource: [], cwRowsByTarget: [] });
    expect(res.canView).toBe(false);
    expect(res.authResult).toContain('403');
    expect(res.authResult).toContain('ATTACHMENT_FORBIDDEN');
    expect(findMetaByErrorCode('CROSSWALK_NO_APPROVED_ACTIVE_ROW').length).toBeGreaterThanOrEqual(1);
    expectSafeStructuredLogs();
  });

  test('crosswalk 重复 2 行有效 source：false + 403 且记录冲突（不泄露中文乡镇/canonical 编码）', async () => {
    const res = await runAcl({ cwRowsBySource: [{ township_code: 'TX001' }, { township_code: 'TX002' }] });
    expect(res.canView).toBe(false);
    expect(res.authResult).toContain('403');
    expect(findMetaByErrorCode('CROSSWALK_MULTIPLE_ACTIVE_ROWS')).toHaveLength(1);
    expectSafeStructuredLogs();
  });

  test.each([
    ['42P01', 'relation "secret_crosswalk" does not exist'],
    ['42703', 'column source_code does not exist'],
    ['42501', 'permission denied for table secret_crosswalk'],
    ['57014', 'canceling statement due to statement timeout'],
  ])('crosswalk 基础设施异常 %s：由 0 日志变为 error 级结构化日志，ACL 仍 false + 403', async (code, msg) => {
    const res = await runAcl({ cwErr: Object.assign(new Error(msg), { code, query: 'SELECT township_code FROM secret_crosswalk' }) });
    expect(res.canView).toBe(false);
    expect(res.authResult).toContain('403');
    expect(res.authResult).toContain('ATTACHMENT_FORBIDDEN');
    expect(logger.error).toHaveBeenCalledTimes(1);
    const metas = findMetaByErrorCode('CROSSWALK_QUERY_FAILED');
    expect(metas).toHaveLength(1);
    expect(metas[0]).toMatchObject({ component: 'crosswalk', sqlState: code, failureCategory: 'infrastructure', outcome: 'query_failed' });
    expectSafeStructuredLogs();
  });

  test('crosswalk 未配置表名：ACL false 且输出 not_configured 日志', async () => {
    const prev = process.env.R04_TOWNSHIP_CROSSWALK_TABLE;
    delete process.env.R04_TOWNSHIP_CROSSWALK_TABLE;
    try {
      const res = await runAcl({});
      expect(res.canView).toBe(false);
      expect(findMetaByErrorCode('CROSSWALK_NOT_CONFIGURED')).toHaveLength(1);
      expectSafeStructuredLogs();
    } finally {
      if (prev !== undefined) process.env.R04_TOWNSHIP_CROSSWALK_TABLE = prev;
    }
  });
});

describe('WP-C townshipScope 降级 SELF 可观测性与限频', () => {
  test('township_manager 映射不可用降级 SELF 时记录 degraded_to_self 日志，返回对象逐字节不变', async () => {
    const scope = await townshipScope.resolveTownQueryScopeWithMapping(
      { employeeId: 424242, role: 'township_manager' }, 'TX002',
      async () => null,
      { mappableRoles: ['township_manager'], source: 'http:mobile_v1_patrol_list', logger },
    );
    expect(scope).toEqual({
      identityState: 'SELF', selfEmployeeId: 424242, townshipCode: null, reason: 'MAPPING_UNAVAILABLE',
    });
    const metas = findMetaByErrorCode('TOWNSHIP_SCOPE_MAPPING_UNAVAILABLE');
    expect(metas).toHaveLength(1);
    expect(metas[0]).toMatchObject({ outcome: 'degraded_to_self', source: 'http:mobile_v1_patrol_list' });
    expectSafeStructuredLogs();
  });

  test('60s 窗口内 100 次相同异常仅输出 1 条，下一窗口首条携带准确 dedupSuppressed=99', () => {
    const t0 = 1_800_000_000_000;
    for (let i = 0; i < 100; i++) {
      failClosedObs.emitFailClosedLog({
        component: 'org_mapping', operation: 'resolve_mapping', errorCode: 'ORG_MAP_NOT_CONFIGURED',
        outcome: 'not_configured', failureCategory: 'data_mapping', logger, nowMs: t0 + i * 10,
      });
    }
    expect(logger.warn).toHaveBeenCalledTimes(1);
    failClosedObs.emitFailClosedLog({
      component: 'org_mapping', operation: 'resolve_mapping', errorCode: 'ORG_MAP_NOT_CONFIGURED',
      outcome: 'not_configured', failureCategory: 'data_mapping', logger, nowMs: t0 + 61_000,
    });
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(logger.warn.mock.calls[1][1].dedupSuppressed).toBe(99);
    expect(logger.warn.mock.calls[0][1].dedupSuppressed).toBe(0);
    expectSafeStructuredLogs();
  });
});

describe('WP-C township_manager 列表路由故障可观测性与 HTTP 契约不变', () => {
  test('列表查询异常（42501）返回既有 500 INTERNAL 响应体且产生脱敏 error 日志；无泄露', async () => {
    const t1tv = require('../r04-modules/t1-patrol/pgThreeViolations');
    const spyPatrol = jest.spyOn(t1pg, 'listInspections').mockRejectedValue(
      Object.assign(new Error('permission denied for table secret_patrol_table'), { code: '42501' }),
    );
    const spyTv = jest.spyOn(t1tv, 'listThreeViolations').mockRejectedValue(
      Object.assign(new Error('relation "secret_patrol_table" does not exist'), { code: '42P01' }),
    );
    try {
      const router = require('../routes/mobileV1R04Read');
      const app = express();
      app.use((req, _res, next) => {
        req.actor = { employeeId: 424242, role: 'township_manager' };
        req.user = { id: 77, role: 'township_manager' };
        next();
      });
      app.use('/api/mobile/v1', router);

      const r1 = await request(app).get('/api/mobile/v1/patrol/records');
      expect(r1.status).toBe(500);
      expect(r1.body).toEqual({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });

      failClosedObs._resetRateLimitForTests();
      const r2 = await request(app).get('/api/mobile/v1/three-violations');
      expect(r2.status).toBe(500);
      expect(r2.body).toEqual({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });

      const listErrMetas = findMetaByErrorCode('TOWNSHIP_MANAGER_LIST_QUERY_FAILED');
      expect(listErrMetas.length).toBeGreaterThanOrEqual(2);
      for (const m of listErrMetas) {
        expect(m.component).toBe('township_scope');
        expect(m.failureCategory).toBe('infrastructure');
      }
      expectSafeStructuredLogs();
    } finally {
      spyPatrol.mockRestore();
      spyTv.mockRestore();
    }
  });
});
