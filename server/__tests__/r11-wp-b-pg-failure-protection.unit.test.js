/* HSE-R11-WP-B：PostgreSQL 故障保护单元测试（不连接真实数据库）
 * 运行：npx jest __tests__/r11-wp-b-pg-failure-protection.unit.test.js
 */
const makeRes = () => ({
  statusCode: 200,
  headers: {},
  body: null,
  status(code) { this.statusCode = code; return this; },
  set(k, v) { this.headers[k] = v; return this; },
  json(body) { this.body = body; return this; },
});

describe('R11-WP-B 内存降级策略默认禁止', () => {
  const { shouldAllowMemoryFallback } = require('../config/dbPoolOptions');
  test('生产环境恒为 false', () => {
    expect(shouldAllowMemoryFallback({ NODE_ENV: 'production', DB_ALLOW_MEMORY_FALLBACK: 'true' })).toBe(false);
  });
  test('开发/预发布默认 false（不再静默降级到内存）', () => {
    expect(shouldAllowMemoryFallback({ NODE_ENV: 'development' })).toBe(false);
    expect(shouldAllowMemoryFallback({ NODE_ENV: 'staging', DB_ALLOW_MEMORY_FALLBACK: 'true' })).toBe(false);
  });
  test('仅 Jest 测试环境显式开启才允许历史夹具', () => {
    expect(shouldAllowMemoryFallback({ NODE_ENV: 'test' })).toBe(false);
    expect(shouldAllowMemoryFallback({ NODE_ENV: 'test', DB_ALLOW_MEMORY_FALLBACK: 'true' })).toBe(true);
    expect(shouldAllowMemoryFallback({ NODE_ENV: 'test', DB_ALLOW_MEMORY_FALLBACK: 'true', DB_DISABLE_MEMORY_FALLBACK: 'true' })).toBe(false);
  });
});

describe('R11-WP-B PG 不可用错误识别与 503 映射', () => {
  const { errorHandler, dbUnavailableResponseGuard, isDatabaseUnavailableError } = require('../middleware/error');

  test.each([
    ['ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:5432'],
    ['ETIMEDOUT', 'timeout'],
    ['57P01', 'terminating connection due to administrator command'],
    ['57P03', 'the database system is starting up'],
    ['08006', 'connection failure'],
    ['53300', 'too many connections'],
    ['57014', 'canceling statement due to statement timeout'],
  ])('错误码 %s 识别为数据库不可用', (code, message) => {
    expect(isDatabaseUnavailableError({ code, message })).toBe(true);
  });

  test('连接超时/连接终止消息被识别，普通业务错误不误判', () => {
    expect(isDatabaseUnavailableError(new Error('timeout exceeded when trying to connect'))).toBe(true);
    expect(isDatabaseUnavailableError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isDatabaseUnavailableError(new Error('Query read timeout'))).toBe(true);
    expect(isDatabaseUnavailableError(new Error('隐患描述不能为空'))).toBe(false);
    expect(isDatabaseUnavailableError({ code: '23505', message: 'duplicate key' })).toBe(false);
  });

  test('errorHandler 对 ECOONNREFUSED/超时返回 HTTP 503 + code -503，而不是 500/200', () => {
    const res = makeRes();
    errorHandler(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }), {}, res, () => {});
    expect(res.statusCode).toBe(503);
    expect(res.headers['Retry-After']).toBe('1');
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe(-503);
  });

  test('历史控制器把连接错误包成 200 error(-1) 时，出口守卫升级为 503', () => {
    const res = makeRes();
    let calledNext = false;
    dbUnavailableResponseGuard({}, res, () => { calledNext = true; });
    expect(calledNext).toBe(true);
    res.json({ success: false, code: -1, message: 'connect ECONNREFUSED 127.0.0.1:5432', data: null });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe(-503);
    expect(res.headers['Retry-After']).toBe('1');
  });

  test('普通业务校验错误不被出口守卫篡改', () => {
    const res = makeRes();
    dbUnavailableResponseGuard({}, res, () => {});
    res.json({ success: false, code: -3, message: '隐患描述不能为空', data: null });
    expect(res.statusCode).toBe(200);
    expect(res.body.code).toBe(-3);
    expect(res.body.message).toBe('隐患描述不能为空');
  });
});

describe('R11-WP-B db.js 运行态强制走 SQL 路径，不回落内存', () => {
  const OLD_ENV = { ...process.env };
  afterEach(() => { process.env = { ...OLD_ENV }; jest.resetModules(); });

  function loadDbWithFakePool() {
    jest.resetModules();
    jest.doMock('pg', () => {
      class FakePool {
        on() {}
        connect() { return Promise.reject(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })); }
      }
      return { Pool: FakePool };
    });
    process.env.DB_NAME = 'safety_dashboard';
    process.env.DB_PASSWORD = 'TEST_ONLY_mock-password';
    process.env.DB_HOST = '127.0.0.1';
    delete process.env.DB_ALLOW_MEMORY_FALLBACK;
    delete process.env.DB_DISABLE_MEMORY_FALLBACK;
    return require('../config/db');
  }

  test('生产环境 testConnection 失败后：isDbHealthy=false，但 isConnected=true 强制 SQL 路径（不再进入内存分支）', async () => {
    process.env.NODE_ENV = 'production';
    const db = loadDbWithFakePool();
    await db.testConnection();
    expect(db.isDbHealthy()).toBe(false);
    expect(db.isConnected()).toBe(true);
  });

  test('非测试运行态（development）同样不回落内存', async () => {
    process.env.NODE_ENV = 'development';
    const db = loadDbWithFakePool();
    await db.testConnection();
    expect(db.isDbHealthy()).toBe(false);
    expect(db.isConnected()).toBe(true);
  });

  test('仅 NODE_ENV=test 保留真实连接态以兼容既有 Jest 夹具', async () => {
    process.env.NODE_ENV = 'test';
    const db = loadDbWithFakePool();
    await db.testConnection();
    expect(db.isDbHealthy()).toBe(false);
    expect(db.isConnected()).toBe(false);
  });
});

describe('R11-WP-B hazardService 在连接失败时抛出错误，不返回内存假成功', () => {
  let pool;
  let service;
  const connErr = () => Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });

  beforeEach(() => {
    jest.resetModules();
    jest.doMock('../config/db', () => ({
      pool: { query: jest.fn(), connect: jest.fn(), end: jest.fn() },
      isConnected: jest.fn(() => true), // 运行态语义：数据库断开也必须走 SQL 分支
      isDbHealthy: jest.fn(() => false),
      testConnection: jest.fn(),
    }));
    jest.doMock('../routes/audit', () => ({ auditLog: jest.fn().mockResolvedValue() }));
    jest.doMock('../services/notificationService', () => ({ createNotification: jest.fn().mockResolvedValue() }));
    jest.doMock('../services/hseEventSyncService', () => ({ syncHazard: jest.fn().mockResolvedValue() }));
    pool = require('../config/db').pool;
    service = require('../services/hazardService');
  });

  test('读列表：PG 连接拒绝时 rejects（由上层映射 503），而不是返回空列表/内存数据', async () => {
    pool.connect.mockRejectedValue(connErr());
    pool.query.mockRejectedValue(connErr());
    await expect(service.list({ page: 1, pageSize: 20 }, { user: null })).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  test('写入：PG 连接拒绝时 rejects，不返回“创建成功(内存模式)”', async () => {
    pool.connect.mockRejectedValue(connErr());
    pool.query.mockRejectedValue(connErr());
    await expect(service.create({ description: '测试隐患', measure: '整改' }, { user: null }))
      .rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  test('PG 正常但空结果：返回空列表，不误判为连接故障', async () => {
    pool.connect.mockRejectedValue(new Error('skip town names'));
    pool.query
      .mockResolvedValueOnce({ rows: [{ total: 0 }] }) // COUNT
      .mockResolvedValueOnce({ rows: [] });            // SELECT
    const r = await service.list({ page: 1, pageSize: 20 }, { user: null });
    expect(r.__t).toBe('json');
    expect(r.payload.list).toEqual([]);
    expect(r.payload.total).toBe(0);
    expect(r.error).toBeUndefined();
  });
});
