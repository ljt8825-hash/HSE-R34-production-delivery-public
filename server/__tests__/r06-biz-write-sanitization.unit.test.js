/**
 * HSE-R06 WP-A：业务写链路 4xx/5xx 脱敏与控制器 500 脱敏专项回归
 * 覆盖：normalizeError、mobile/hse v1 真实路由 sendBizError、6 个 controller 与 assessment 500 描述符。
 * 不连接任何数据库（dbPool 全部内存 stub，service 方法经 jest.spyOn 故障注入）。
 */
'use strict';

jest.mock('../config/db', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
  isConnected: () => true,
  testConnection: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const bizWriteService = require('../services/bizWriteService');
const { RepositoryError, toRepositoryError } = require('../r04-modules/repository/pgRepositoryBase');
const { createMobileV1BizWriteRouter } = require('../routes/mobileV1BizWrite');
const { createHseV1BizWriteRouter } = require('../routes/hseV1BizWrite');

const PG_DUP_MSG = 'duplicate key value violates unique constraint "secret_patrol_uq" DETAIL: Key (phone)=(13800001234) already exists.';
const PG_42P01_MSG = 'relation "public.r04_secret_missing_table" does not exist';
const PG_CONN_MSG = 'connect ECONNREFUSED 10.99.99.99:5432 password=TEST_ONLY_Aa1!aec8084845b41a69';
const PG_FK_MSG = 'insert or update on table "r04_secret_child" violates foreign key constraint "fk_secret_emp"';

function assertNoLeak(text) {
  const s = String(text || '');
  for (const bad of ['secret_', '13800001234', 'duplicate key value', 'constraint', 'relation ', '10.99.99.99', 'password=', 'does not exist']) {
    expect(s).not.toContain(bad);
  }
}

function buildMobileApp(dbPool) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 1, username: 'admin1', role: 'admin' };
    next();
  });
  app.use('/', createMobileV1BizWriteRouter({ dbPool }));
  return app;
}

function buildPcApp(dbPool) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 1, username: 'admin1', role: 'admin' };
    next();
  });
  app.use('/', createHseV1BizWriteRouter({ dbPool }));
  return app;
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('WP-A bizWriteService.normalizeError 脱敏', () => {
  test('RepositoryError(DUPLICATE_KEY, 409, PG 原文 message) → 409 + 安全文案，保留 errorCode', () => {
    const e = bizWriteService.normalizeError(new RepositoryError('DUPLICATE_KEY', PG_DUP_MSG, 409));
    expect(e.httpStatus).toBe(409);
    expect(e.errorCode).toBe('DUPLICATE_KEY');
    assertNoLeak(e.message);
  });

  test('toRepositoryError 包装的 42P01 / 23503 / 连接失败 → 受控状态与安全文案', () => {
    const e42 = bizWriteService.normalizeError(toRepositoryError(Object.assign(new Error(PG_42P01_MSG), { code: '42P01' })));
    expect(e42.httpStatus).toBe(503);
    expect(e42.errorCode).toBe('STORAGE_NOT_PROVISIONED');
    assertNoLeak(e42.message);

    const efk = bizWriteService.normalizeError(toRepositoryError(Object.assign(new Error(PG_FK_MSG), { code: '23503' })));
    expect(efk.httpStatus).toBe(409);
    expect(efk.errorCode).toBe('FK_VIOLATION');
    assertNoLeak(efk.message);

    const econn = bizWriteService.normalizeError(toRepositoryError(Object.assign(new Error(PG_CONN_MSG), { code: 'ECONNREFUSED' })));
    expect(econn.httpStatus).toBe(503);
    assertNoLeak(econn.message);
  });

  test('通用 httpStatus 分支：5xx 或带敏感 code 的 4xx 被脱敏，普通业务 4xx 原文保留', () => {
    const e5 = bizWriteService.normalizeError({ httpStatus: 502, code: 'UPSTREAM_BAD', message: PG_CONN_MSG });
    expect(e5.httpStatus).toBe(502);
    assertNoLeak(e5.message);

    const e4 = bizWriteService.normalizeError({ httpStatus: 409, code: '23505', message: PG_DUP_MSG });
    expect(e4.httpStatus).toBe(409);
    assertNoLeak(e4.message);

    const biz = bizWriteService.normalizeError(new bizWriteService.BizError(400, 'FIELD_REQUIRED', 'content 不能为空'));
    expect(biz.httpStatus).toBe(400);
    expect(biz.message).toBe('content 不能为空');
  });

  test('未知异常：HTTP 500 固定文案，console.error 不打印原始 message', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const e = bizWriteService.normalizeError(Object.assign(new Error(PG_DUP_MSG), { code: 'XX999' }));
    expect(e.httpStatus).toBe(500);
    expect(e.errorCode).toBe('INTERNAL_ERROR');
    assertNoLeak(e.message);
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toContain('secret_patrol_uq');
    expect(logged).not.toContain('13800001234');
  });
});

describe('WP-A 移动端 /api/mobile/v1 路由 sendBizError', () => {
  test('开启写开关后 23505 RepositoryError：HTTP 409 + DUPLICATE_KEY + 脱敏文案 + 结构不变', async () => {
    const prev = process.env.HSE_WRITE_PATROL_ENABLED;
    process.env.HSE_WRITE_PATROL_ENABLED = 'true';
    try {
      jest.spyOn(bizWriteService, 'createPatrol').mockRejectedValue(new RepositoryError('DUPLICATE_KEY', PG_DUP_MSG, 409));
      const r = await request(buildMobileApp({})).post('/patrol/records').send({ content: 'x' });
      expect(r.status).toBe(409);
      expect(r.body.ok).toBe(false);
      expect(r.body.success).toBe(false);
      expect(r.body.code).toBe(409);
      expect(r.body.errorCode).toBe('DUPLICATE_KEY');
      assertNoLeak(r.body.message);
    } finally {
      if (prev === undefined) delete process.env.HSE_WRITE_PATROL_ENABLED;
      else process.env.HSE_WRITE_PATROL_ENABLED = prev;
    }
  });

  test('缺表 RepositoryError：HTTP 503 不泄露表名', async () => {
    jest.spyOn(bizWriteService, 'getPatrolDetail').mockRejectedValue(new RepositoryError('STORAGE_NOT_PROVISIONED', PG_42P01_MSG, 503));
    const r = await request(buildMobileApp({})).get('/patrol/records/1');
    expect(r.status).toBe(503);
    expect(r.body.code).toBe(503);
    assertNoLeak(r.body.message);
  });

  test('业务 4xx 不被过度脱敏：23505 手机号冲突仍提示中文业务文案，403 权限拒绝保持 403 与文案', async () => {
    const dbPool = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ id: 1, username: 'admin1', role: 'admin', department: null, employee_id: 1001, is_active: true }] })
        .mockRejectedValueOnce(Object.assign(new Error(PG_DUP_MSG), { code: '23505' })),
    };
    const r = await request(buildMobileApp(dbPool)).put('/me/profile').send({ phone: '13800001234' });
    expect(r.status).toBe(409);
    expect(r.body.errorCode).toBe('PHONE_CONFLICT');
    expect(r.body.message).toBe('联系方式已被其他账号占用');

    jest.spyOn(bizWriteService, 'getPatrolDetail').mockRejectedValue(new bizWriteService.BizError(403, 'TOWNSHIP_SCOPE_FORBIDDEN', '无权访问该乡镇巡查记录'));
    const r403 = await request(buildMobileApp(dbPool)).get('/patrol/records/2');
    expect(r403.status).toBe(403);
    expect(r403.body.message).toBe('无权访问该乡镇巡查记录');
  });
});

describe('WP-A PC /api/hse/v1 路由 sendBizError', () => {
  test.each([
    ['DUPLICATE_KEY', 409, PG_DUP_MSG],
    ['FK_VIOLATION', 409, PG_FK_MSG],
    ['STORAGE_NOT_PROVISIONED', 503, PG_42P01_MSG],
    ['DB_ERROR', 500, PG_CONN_MSG],
  ])('%s (%i) → 状态码保持且不泄露底层 PG 原文', async (code, status, rawMsg) => {
    jest.spyOn(bizWriteService, 'getPatrolDetail').mockRejectedValue(new RepositoryError(code, rawMsg, status));
    const r = await request(buildPcApp({})).get('/patrol/records/1');
    expect(r.status).toBe(status);
    expect(r.body.code).toBe(status);
    expect(r.body.ok).toBe(false);
    assertNoLeak(r.body.message);
  });
});

describe('WP-A 6 个 controller 500 脱敏', () => {
  const SECRET_ERR = Object.assign(new Error('relation "public.secret_hazards_2026" does not exist'), { code: '42P01' });

  test('leaderDashboard / bi / hseAssessmentAnalysis / executiveCockpit controller 抛错返回固定 500 文案', async () => {
    const cases = [
      { ctrl: require('../controllers/leaderDashboardController'), method: 'centers' },
      { ctrl: require('../controllers/biController'), method: 'overview' },
      { ctrl: require('../controllers/hseAssessmentAnalysisController'), method: 'overview' },
      { ctrl: require('../controllers/executiveCockpitController'), method: 'overview' },
    ];
    const svcModules = [
      require('../services/leaderDashboardService'),
      require('../services/biService'),
      require('../services/hseAssessmentAnalysisService'),
      require('../services/executiveCockpitService'),
    ];
    for (let i = 0; i < svcModules.length; i++) {
      jest.spyOn(svcModules[i], cases[i].method).mockRejectedValue(SECRET_ERR);
    }
    for (const { ctrl, method } of cases) {
      const app = express();
      app.get('/t', (req, res) => ctrl[method](req, res));
      const r = await request(app).get('/t');
      expect(r.status).toBe(500);
      expect(r.body.code).toBe(1);
      assertNoLeak(r.body.message);
    }
  });

  test('hseDashboardController 与 assessmentController（含 service 500 描述符）脱敏', async () => {
    const hdSvc = require('../services/hseDashboardService');
    jest.spyOn(hdSvc, 'overview').mockRejectedValue(SECRET_ERR);
    const dashApp = express();
    dashApp.get('/t', (req, res) => require('../controllers/hseDashboardController').overview(req, res));
    const r1 = await request(dashApp).get('/t');
    expect(r1.status).toBe(500);
    expect(r1.body).toEqual({ success: false, message: '服务器内部错误' });

    const assSvc = require('../services/assessmentService');
    jest.spyOn(assSvc, 'overview').mockResolvedValue({ __t: 'json', error: { code: 1, message: SECRET_ERR.message }, httpStatus: 500 });
    const assApp = express();
    assApp.get('/t', (req, res) => require('../controllers/assessmentController').overview(req, res));
    const r2 = await request(assApp).get('/t');
    expect(r2.status).toBe(500);
    assertNoLeak(r2.body.message);

    const assApp2 = express();
    assApp2.get('/t', (req, res) => require('../controllers/assessmentController').overview(req, res));
    jest.spyOn(assSvc, 'overview').mockRejectedValue(SECRET_ERR);
    const r3 = await request(assApp2).get('/t');
    expect(r3.status).toBe(500);
    assertNoLeak(r3.body.message);
  });
});
