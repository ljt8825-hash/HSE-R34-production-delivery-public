/**
 * HSE-R05-CODE-REVIEW-FIX07（WP-B + WP-C）RepositoryError 响应脱敏与 cause 链 SQLSTATE 专项单测。
 * 纯 mock + supertest 验证真实路由处理链；不连数据库、不写日志文件。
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
  requirePcRouteAccess: () => (req, _res, next) => next(),
}));
jest.mock('../middleware/auth', () => ({
  requireRole: () => (req, _res, next) => next(),
}));
jest.mock('../config/db', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
  isConnected: jest.fn(() => true),
}));

const express = require('express');
const request = require('supertest');
const logger = require('../utils/logger');
const failClosedObs = require('../services/failClosedObservability');
const pgBase = require('../r04-modules/repository/pgRepositoryBase');
const { RepositoryError, toRepositoryError, queryOne } = pgBase;
const { shouldMaskRepoMessage, safeMessageFor } = require('../r04-modules/repository/repoErrorHttpResponse');
const townshipScope = require('../services/townshipScope');
const t3pg = require('../r04-modules/t3-training/pgRepository');
const t2h = require('../r04-modules/t2-hazard/pgHazardRead');

const mobileRouter = require('../routes/mobileV1R04Read');
const adminRouter = require('../routes/hseV1AdminRead');

const LEAK_TOKENS = [
  'SELECT ', 'select *', 'FROM ', 'relation "', 'column ',
  'secret_table', 'secret_users', 'secret_grid_records', 'secret_uq',
  'password', 'topsecret', 'abc123', '10.20.30.40', '/opt/secret',
  'duplicate key value violates unique constraint',
];

function makeApp(basePath, actor) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.actor = actor || { employeeId: 1001, role: 'admin' };
    req.user = { id: 1, role: 'admin', employee_id: 1001 };
    next();
  });
  app.use(basePath, basePath.startsWith('/api/mobile') ? mobileRouter : adminRouter);
  return app;
}

function allLogs() {
  return [...logger.warn.mock.calls, ...logger.error.mock.calls];
}

function expectLogsSafeAndWhitelisted() {
  for (const call of allLogs()) {
    expect(typeof call[0]).toBe('string');
    expect(call.length).toBe(2);
    const meta = call[1];
    expect(meta && typeof meta === 'object').toBe(true);
    for (const k of Object.keys(meta)) expect(failClosedObs.ALLOWED_META_KEYS.has(k)).toBe(true);
  }
  const s = JSON.stringify(allLogs());
  for (const tok of LEAK_TOKENS) expect(s.includes(tok)).toBe(false);
}

function expectBodySafe(body) {
  const s = JSON.stringify(body);
  for (const tok of LEAK_TOKENS) expect(s.includes(tok)).toBe(false);
}

let savedR04Map;
beforeAll(() => {
  savedR04Map = process.env.R04_ORG_MAPPING_TABLE;
  delete process.env.R04_ORG_MAPPING_TABLE;
});
afterAll(() => {
  if (savedR04Map !== undefined) process.env.R04_ORG_MAPPING_TABLE = savedR04Map;
});
afterEach(() => {
  jest.restoreAllMocks();
});
beforeEach(() => {
  jest.clearAllMocks();
  failClosedObs._resetRateLimitForTests();
});

describe('WP-C cause 链 SQLSTATE 提取（包装前 / 包装后 / 无 SQLSTATE）', () => {
  test('包装前：原始 PG 错误直接按 .code 提取 SQLSTATE，errno 白名单同样支持', () => {
    expect(failClosedObs.extractSqlState({ code: '42P01', message: 'relation "secret_table" does not exist' })).toBe('42P01');
    expect(failClosedObs.extractSqlState(Object.assign(new Error('timeout'), { code: '57014' }))).toBe('57014');
    expect(failClosedObs.extractSqlState({ code: 'ECONNREFUSED', message: 'connect 10.20.30.40:5432' })).toBe('ECONNREFUSED');
  });

  test('包装后：toRepositoryError / queryOne 的 RepositoryError 保留非枚举 cause，提取底层 SQLSTATE', async () => {
    const pgErr = Object.assign(new Error('column m.secret_col does not exist'), { code: '42703' });
    const wrapped = toRepositoryError(pgErr);
    expect(wrapped).toBeInstanceOf(RepositoryError);
    expect(wrapped.code).toBe('DB_ERROR');
    expect(wrapped.httpStatus).toBe(500);
    expect(failClosedObs.extractSqlState(wrapped)).toBe('42703');

    // cause 非枚举：Object.keys 与 JSON.stringify 都不包含 cause，防止对象序列化泄露底层信息
    expect(Object.keys(wrapped)).not.toContain('cause');
    expect(Object.getOwnPropertyDescriptor(wrapped, 'cause').enumerable).toBe(false);
    expect(JSON.stringify(wrapped)).not.toContain('secret_table');
    expect(JSON.stringify(wrapped)).not.toContain('cause');
    expect(failClosedObs.extractSqlState(wrapped.cause)).toBe('42703');

    // queryOne 实际包装路径（二次嵌套外层 Error 亦沿 cause 链找到）
    const pool = { query: async () => { throw pgErr; } };
    let thrown;
    try { await queryOne(pool, 'SELECT 1'); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(RepositoryError);
    expect(failClosedObs.extractSqlState(thrown)).toBe('42703');
    const twice = new Error('adapter wrapper', { cause: thrown });
    expect(failClosedObs.extractSqlState(twice)).toBe('42703');
  });

  test('无 SQLSTATE / 非法 code / 循环引用 cause：明确返回 UNKNOWN，不解析 message 不猜测', () => {
    const noCause = new RepositoryError('DB_ERROR', 'relation "secret_table" does not exist', 500);
    expect(failClosedObs.extractSqlState(noCause)).toBe('UNKNOWN'); // 有 SQL 表名在 message 中也不解析
    expect(failClosedObs.extractSqlState(Object.assign(new Error('x'), { code: '42P01 SELECT * FROM secret_table' }))).toBe('UNKNOWN');
    const a = new Error('a'); const b = new Error('b');
    a.cause = b; b.cause = a;
    expect(failClosedObs.extractSqlState(a)).toBe('UNKNOWN');
  });
});

describe('WP-B 响应脱敏策略纯函数边界', () => {
  test('7 个 PG 包装码与原生 SQLSTATE 一律脱敏；业务 4xx 码保留 message', () => {
    for (const code of pgBase.PG_WRAPPED_ERROR_CODES) {
      expect(shouldMaskRepoMessage(new RepositoryError(code, 'SELECT FROM secret_table', 409))).toBe(true);
      expect(typeof safeMessageFor(new RepositoryError(code, 'x', 409))).toBe('string');
    }
    expect(shouldMaskRepoMessage({ code: 'INVALID_QUERY', httpStatus: 400, message: 'from 格式非法' })).toBe(false);
    expect(shouldMaskRepoMessage(new townshipScope.TownshipScopeError('TOWNSHIP_SCOPE_FORBIDDEN', 403, '禁止跨镇'))).toBe(false);
    expect(shouldMaskRepoMessage({ code: '42501', httpStatus: 403, message: 'permission denied' })).toBe(true); // 原生 SQLSTATE 即便带 403 也脱敏 message
  });
});

describe('WP-B 真实路由端到端响应脱敏（mobileV1R04Read + hseV1AdminRead 双路由）', () => {
  const CASES = [
    { label: 'mobile', prefix: '/api/mobile/v1', app: () => makeApp('/api/mobile/v1', { employeeId: 1001, role: 'admin' }) },
    { label: 'admin', prefix: '/api/hse/v1', app: () => makeApp('/api/hse/v1', { id: 1, role: 'admin' }) },
  ];

  for (const c of CASES) {
    describe(c.label + ' 路由（' + c.prefix + '）', () => {
      test('带 httpStatus 的 RepositoryError（DB_ERROR 500，message 含 SQL/表名/凭据）：状态与结构保留、message 脱敏、日志隔离', async () => {
        jest.spyOn(t3pg, 'listActivities').mockRejectedValueOnce(
          new RepositoryError('DB_ERROR', 'SELECT password FROM secret_users WHERE token=\'abc123\' AND table_secret=1', 500),
        );
        const res = await request(c.app()).get(c.prefix + '/training/activities');
        expect(res.status).toBe(500);
        expect(Object.keys(res.body).sort()).toEqual(['errorCode', 'message', 'ok']);
        expect(res.body.ok).toBe(false);
        expect(res.body.errorCode).toBe('DB_ERROR');
        expect(res.body.message).toBe('服务内部处理失败，请稍后重试');
        expectBodySafe(res.body);
        expectLogsSafeAndWhitelisted();
        expect(allLogs().length).toBeGreaterThanOrEqual(1);
        jest.restoreAllMocks();
      });

      test('自定义 5xx RepositoryError 与含内部连接凭据的 503 错误：HTTP 状态码不变，敏感 message 全部脱敏', async () => {
        jest.spyOn(t3pg, 'listActivities')
          .mockRejectedValueOnce(new RepositoryError('CUSTOM_INTERNAL', 'select * from secret_table limit 1', 502))
          .mockRejectedValueOnce(Object.assign(new Error('connect ECONNREFUSED 10.20.30.40:5432 user=postgres password=topsecret'), { code: 'ECONNREFUSED', httpStatus: 503 }));
        const r1 = await request(c.app()).get(c.prefix + '/training/activities');
        expect(r1.status).toBe(502); // 自定义 502 也原样保留
        expect(r1.body.errorCode).toBe('CUSTOM_INTERNAL');
        expect(r1.body.message).toBe('服务内部处理失败，请稍后重试');
        expectBodySafe(r1.body);

        const r2 = await request(c.app()).get(c.prefix + '/training/activities');
        expect(r2.status).toBe(503);
        expect(r2.body.message).toBe('数据服务连接暂不可用，请稍后重试');
        expectBodySafe(r2.body);
        expectLogsSafeAndWhitelisted();
        jest.restoreAllMocks();
      });

      test('7 个数据库包装码：HTTP 状态码与 errorCode 全部保持 FIX06 原值，message 统一换为安全固定文案', async () => {
        const spec = [
          ['STORAGE_NOT_PROVISIONED', 503, 'relation "secret_table" does not exist'],
          ['CONNECTION_FAILED', 503, 'connect ECONNREFUSED 10.20.30.40:5432'],
          ['DUPLICATE_KEY', 409, 'duplicate key value violates unique constraint "secret_uq"'],
          ['FK_VIOLATION', 409, 'insert or update on table "secret_table" violates foreign key'],
          ['SERIALIZATION_FAILURE', 409, 'could not serialize access due to concurrent update'],
          ['DEADLOCK_DETECTED', 409, 'deadlock detected on secret_table'],
          ['DB_ERROR', 500, 'SELECT * FROM secret_table where password=topsecret'],
        ];
        const spies = [];
        const expectedBodies = [];
        for (const [code, status, rawMsg] of spec) {
          spies.push(jest.spyOn(t3pg, 'listActivities').mockRejectedValueOnce(new RepositoryError(code, rawMsg, status)));
          expectedBodies.push({ status, errorCode: code });
        }
        for (const exp of expectedBodies) {
          const res = await request(c.app()).get(c.prefix + '/training/activities');
          expect(res.status).toBe(exp.status);
          expect(Object.keys(res.body).sort()).toEqual(['errorCode', 'message', 'ok']);
          expect(res.body.errorCode).toBe(exp.errorCode);
          expect(typeof res.body.message).toBe('string');
          expect(res.body.message.length).toBeGreaterThan(0);
          expectBodySafe(res.body);
        }
        expectLogsSafeAndWhitelisted();
        jest.restoreAllMocks();
      });

      test('未包装原始 PostgreSQL 错误：保持各路由既有 HTTP 状态与 errorCode 分支，绝不暴露底层 message', async () => {
        const raw42501 = Object.assign(new Error('permission denied for table secret_table'), { code: '42501' });
        const raw42P01 = Object.assign(new Error('relation "secret_table" does not exist'), { code: '42P01' });
        jest.spyOn(t3pg, 'listActivities')
          .mockRejectedValueOnce(raw42501)
          .mockRejectedValueOnce(raw42P01);

        const r1 = await request(c.app()).get(c.prefix + '/training/activities');
        expect(r1.status).toBe(500);
        expect(r1.body).toEqual({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });
        expectBodySafe(r1.body);

        const r2 = await request(c.app()).get(c.prefix + '/training/activities');
        if (c.label === 'admin') {
          // admin 路由既有 42P01 防御分支：HTTP 503 + STORAGE_NOT_PROVISIONED（FIX06 即此契约）
          expect(r2.status).toBe(503);
          expect(r2.body).toEqual({ ok: false, errorCode: 'STORAGE_NOT_PROVISIONED', message: '数据表未就绪（STORAGE_NOT_PROVISIONED）' });
        } else {
          // mobile 路由对无 httpStatus 的原始 42P01 保持既有 500 INTERNAL（状态码不改写）
          expect(r2.status).toBe(500);
          expect(r2.body).toEqual({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });
        }
        expectBodySafe(r2.body);
        expectLogsSafeAndWhitelisted();
        jest.restoreAllMocks();
      });

      test('经 queryOne 真实包装链的 PG 错误：HTTP 响应无 SQL/表名，内部日志通过 cause 链获得真实 sqlState 而二者完全隔离', async () => {
        const pgErr = Object.assign(new Error('column m.secret_col does not exist'), { code: '42703' });
        const wrapped = toRepositoryError(pgErr); // 真实 toRepositoryError 包装
        jest.spyOn(t3pg, 'listActivities').mockRejectedValueOnce(wrapped);

        const res = await request(c.app()).get(c.prefix + '/training/activities');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ ok: false, errorCode: 'DB_ERROR', message: '服务内部处理失败，请稍后重试' });
        expect(res.body).not.toHaveProperty('sqlState');
        expectBodySafe(res.body);

        // 内部诊断日志确实提取到包装前的 SQLSTATE 42703（WP-C 修复点）
        const logMetas = allLogs().map((x) => x[1]);
        expect(logMetas.some((m) => m.sqlState === '42703' && m.component === 'repository_http')).toBe(true);
        expectLogsSafeAndWhitelisted();
        jest.restoreAllMocks();
      });

      test('业务校验与业务权限错误保留原有 message、HTTP 状态码和 errorCode（含 403/400/404）', async () => {
        if (c.label === 'admin') {
          // 真实 parsePositiveInt 业务校验抛错
          const r400 = await request(c.app()).get(c.prefix + '/hazard/not-a-number');
          expect(r400.status).toBe(400);
          expect(r400.body).toEqual({ ok: false, errorCode: 'INVALID_ID', message: '隐患ID 必须为正整数' });
        } else {
          // 真实 t3api.buildActivityListQuery 业务校验抛错
          const r400m = await request(c.app()).get(c.prefix + '/training/activities?kind=bogus_kind');
          expect(r400m.status).toBe(400);
          expect(r400m.body).toEqual({ ok: false, errorCode: 'UNKNOWN_KIND:bogus_kind', message: 'UNKNOWN_KIND:bogus_kind' });
        }

        // 403 TownshipScopeError：保持 403 与原文案，绝不改 200 或改 500
        jest.spyOn(t2h, 'getHazardById').mockRejectedValueOnce(
          new townshipScope.TownshipScopeError('TOWNSHIP_SCOPE_FORBIDDEN', 403, '禁止访问其他乡镇的隐患记录'),
        );
        const r403 = await request(c.app()).get(c.prefix + '/hazard/123');
        expect(r403.status).toBe(403);
        expect(r403.body).toEqual({ ok: false, errorCode: 'TOWNSHIP_SCOPE_FORBIDDEN', message: '禁止访问其他乡镇的隐患记录' });

        // 404 业务不存在错误（带 httpStatus 但非 DB 码的 RepositoryError 也保留业务提示）
        jest.spyOn(t3pg, 'listActivities').mockRejectedValueOnce(new RepositoryError('NOT_FOUND', '培训记录不存在', 404));
        const r404 = await request(c.app()).get(c.prefix + '/training/activities');
        expect(r404.status).toBe(404);
        expect(r404.body).toEqual({ ok: false, errorCode: 'NOT_FOUND', message: '培训记录不存在' });
        jest.restoreAllMocks();
      });

      test('未知异常（message 含路径/SQL/密码）：返回既有 500 INTERNAL 固定结构，内部日志同样零泄露；logger 抛错不影响 HTTP', async () => {
        jest.spyOn(t3pg, 'listActivities').mockRejectedValue(
          new Error('Crash at /opt/secret/app.js: password=topsecret SELECT * FROM secret_table'),
        );
        const r1 = await request(c.app()).get(c.prefix + '/training/activities');
        expect(r1.status).toBe(500);
        expect(r1.body).toEqual({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });
        expectBodySafe(r1.body);
        expectLogsSafeAndWhitelisted();

        // logger.error 抛异常时，emitFailClosedLog 内部吞掉 logger 错误，HTTP 状态与响应体完全不受影响
        logger.error.mockImplementationOnce(() => { throw new Error('winston write failure'); });
        const r2 = await request(c.app()).get(c.prefix + '/training/activities');
        expect(r2.status).toBe(500);
        expect(r2.body).toEqual({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });
        jest.restoreAllMocks();
      });

      test('巡查列表路由（mobile 带 alreadyLogged 防重复日志）仍返回精确契约，且在包装后正确记录 sqlState', async () => {
        const wrapped = toRepositoryError(Object.assign(new Error('permission denied for table secret_grid_records'), { code: '42501' }));
        jest.spyOn(t3pg, 'listActivities'); // ensure module alive
        const t1pg = require('../r04-modules/t1-patrol/pgRepository');
        jest.spyOn(t1pg, 'listInspections').mockRejectedValueOnce(wrapped);
        const res = await request(c.app()).get(c.prefix + '/patrol/records');
        if (c.label === 'mobile') {
          expect(res.status).toBe(500);
          expect(res.body).toEqual({ ok: false, errorCode: 'DB_ERROR', message: '服务内部处理失败，请稍后重试' });
          const listErrMetas = allLogs().map((x) => x[1]).filter((m) => m.errorCode === 'TOWNSHIP_MANAGER_LIST_QUERY_FAILED');
          expect(listErrMetas).toHaveLength(1); // 未与 sendRepoError 内部日志重复输出
          expect(listErrMetas[0].sqlState).toBe('42501'); // 经 WP-C cause 链提取，不再 UNKNOWN
        } else {
          expect(res.status).toBe(500);
          expect(res.body).toEqual({ ok: false, errorCode: 'DB_ERROR', message: '服务内部处理失败，请稍后重试' });
        }
        expectBodySafe(res.body);
        expectLogsSafeAndWhitelisted();
        jest.restoreAllMocks();
      });
    });
  }
});
