/**
 * HSE-DESKTOP-HAZARD-UI-BROWSER-AND-EDIT-BOUNDARY-CLOSURE-01 · 后端操作边界单测
 *
 * 覆盖 WP-04 后端九项要求：
 *  1. 普通更新不能修改 status
 *  2. 普通更新不能修改复查相关字段
 *  3. discovered 整改流转边界
 *  4. processing 提交复查边界
 *  5. pending_review 禁止敏感写入（普通编辑 / 整改字段 / 删除）
 *  6. closed 禁止敏感写入
 *  7. 删除接口状态边界（仅 discovered）
 *  8. null / 空串 / 未知状态拒绝敏感写入
 *  9. 失败路径无部分更新（拒绝时零 UPDATE SQL）
 *
 * 隔离：全部外部依赖 mock；不连数据库、零生产写入。
 */
jest.mock('../config/db', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
  isConnected: jest.fn(() => true),
}));
jest.mock('../middleware/upload', () => ({
  getFileUrl: jest.fn((v) => v),
  fixFilenameEncoding: jest.fn((v) => v),
  uploadDocument: { single: jest.fn(() => (req, _res, next) => next()) },
}));
jest.mock('../routes/audit', () => ({ auditLog: jest.fn(() => Promise.resolve()) }));
jest.mock('../services/hseEventSyncService', () => ({ syncHazard: jest.fn(() => Promise.resolve()) }));
jest.mock('../services/notificationService', () => ({ createNotification: jest.fn(() => Promise.resolve()) }));
jest.mock('../config/hseRules', () => ({
  getHazardLevels: jest.fn(() => []),
  getHazardStatusFlow: jest.fn(() => []),
  getHazardSources: jest.fn(() => []),
  getHazardCategories: jest.fn(() => []),
  getHazardExpiryRules: jest.fn(() => ({})),
  getHazardResponsibilityMatrix: jest.fn(() => ({})),
}));

const express = require('express');
const request = require('supertest');
const { pool, isConnected } = require('../config/db');
const service = require('../services/hazardService');
const { getPermissionsForRole } = require('../middleware/auth');
const hazardRouter = require('../routes/hazards/main');

const WRITE_SQL_RE = /^\s*(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP)\b/i;

/** 构造含 query/release 的完整事务 client mock，并记录全部执行语句。 */
function makeTxClient(row) {
  const statements = [];
  const client = {
    query: jest.fn(async (sql) => {
      const s = String(sql);
      statements.push(s);
      if (/^\s*(BEGIN|COMMIT|ROLLBACK)\s*$/i.test(s)) return { rows: [], rowCount: 0 };
      if (s.includes('FOR UPDATE')) {
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (/^\s*UPDATE\s+hazards\b/i.test(s)) {
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      return { rows: [{ id: 1 }], rowCount: 1 };
    }),
    release: jest.fn(),
  };
  return { client, statements };
}

function allSql(statements) {
  return [
    ...pool.query.mock.calls.map((c) => String(c[0])),
    ...statements,
  ];
}

function expectTxRollbackNoWrites(client, statements) {
  expect(statements).toContain('BEGIN');
  expect(statements.some((s) => s.includes('FOR UPDATE'))).toBe(true);
  expect(statements).toContain('ROLLBACK');
  expect(statements.some((s) => /^\s*COMMIT\b/i.test(s))).toBe(false);
  expect(allSql(statements).filter((s) => WRITE_SQL_RE.test(s))).toEqual([]);
  expect(client.release).toHaveBeenCalledTimes(1);
}

function buildHttpApp(user) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = user;
    next();
  });
  app.use('/api/hazards', hazardRouter);
  app.use((err, _req, res, _next) => {
    res.status(500).json({ error: String((err && err.message) || err) });
  });
  return app;
}

const REQ = { user: { id: 1, username: 'tester' }, ip: 'test' };

/** 设置当前 hazards 行状态；UPDATE 仅在状态准入时返回行，模拟带状态条件的原子 UPDATE。 */
function setRowStatus(status) {
  pool.query.mockReset();
  pool.query.mockImplementation(async (sql) => {
    const s = String(sql);
    if (/^SELECT status FROM hazards/i.test(s)) {
      return { rows: [{ status }], rowCount: 1 };
    }
    if (/UPDATE hazards SET is_deleted/i.test(s)) {
      if (status !== 'discovered') return { rows: [], rowCount: 0 };
      return { rows: [{ id: 9 }], rowCount: 1 };
    }
    if (/UPDATE hazards SET/i.test(s)) {
      const allowed = status === 'discovered' || status === 'processing';
      if (!allowed) return { rows: [], rowCount: 0 };
      return {
        rows: [{ id: 9, status, hazard_date: null, deadline_days: 30, description: '测试隐患' }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });
  pool.connect.mockReset();
  const defaultTx = makeTxClient(status === 'discovered' || status === 'processing' || status === 'pending_review'
    ? { id: 9, status, review_result: null, reviewer_id: null, review_date: null, hazard_date: null, deadline_days: 30, description: '测试隐患' }
    : { id: 9, status, review_result: null, reviewer_id: null, review_date: null });
  pool.connect.mockResolvedValue(defaultTx.client);
}

function sqlCalls(pattern) {
  return pool.query.mock.calls.filter(([sql]) => pattern.test(String(sql)));
}

beforeEach(() => {
  isConnected.mockReturnValue(true);
  setRowStatus('discovered');
});

describe('WP-04 普通编辑边界', () => {
  test('1. 普通更新不能修改 status（显式 -3，零 SQL）', async () => {
    const r = await service.update({ id: '9' }, { description: 'x', status: 'closed' }, REQ);
    expect(r.error?.code).toBe(-3);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('2. 普通更新不能修改复查字段（reviewerId / reviewResult / reviewDate / isResolved）', async () => {
    for (const f of ['reviewerId', 'reviewResult', 'reviewDate', 'isResolved']) {
      const r = await service.update({ id: '9' }, { [f]: 'x' }, REQ);
      expect(r.error?.code).toBe(-3);
    }
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('2b. 整改结果字段不得夹带进普通编辑（rectification / rectifyDate / correctorId）', async () => {
    for (const f of ['rectification', 'rectifyDate', 'correctorId']) {
      const r = await service.update({ id: '9' }, { [f]: 'x' }, REQ);
      expect(r.error?.code).toBe(-3);
      expect(String(r.error.message)).toContain('整改字段');
    }
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('3. discovered 普通编辑放行且 UPDATE 不含状态/复查列', async () => {
    const r = await service.update({ id: '9' }, { description: '改描述' }, REQ);
    expect(r.error).toBeUndefined();
    const updates = sqlCalls(/UPDATE hazards SET/);
    expect(updates).toHaveLength(1);
    expect(String(updates[0][0])).not.toMatch(/status\s*=/);
    expect(String(updates[0][0])).not.toMatch(/reviewer_id|review_result|review_date/);
  });

  test('4. processing 普通编辑仍放行', async () => {
    setRowStatus('processing');
    const r = await service.update({ id: '9' }, { description: '改描述' }, REQ);
    expect(r.error).toBeUndefined();
  });

  test('5. pending_review 禁止敏感写入且无部分更新', async () => {
    setRowStatus('pending_review');
    const r = await service.update({ id: '9' }, { description: '改描述' }, REQ);
    expect(r.error?.code).toBe(-3);
    expect(String(r.error.message)).toContain('pending_review');
    // 唯一写尝试是带状态准入的原子 UPDATE（WHERE status IN），未产生任何行变更；
    // 不允许出现第二条无条件 UPDATE。
    expect(sqlCalls(/UPDATE hazards SET/)).toHaveLength(1);
    expect(String(sqlCalls(/UPDATE hazards SET/)[0][0])).toContain('status IN');
  });

  test('6. closed 禁止敏感写入且无部分更新', async () => {
    setRowStatus('closed');
    const r = await service.update({ id: '9' }, { description: '改描述' }, REQ);
    expect(r.error?.code).toBe(-3);
    expect(sqlCalls(/UPDATE hazards SET/)).toHaveLength(1);
    expect(String(sqlCalls(/UPDATE hazards SET/)[0][0])).toContain('status IN');
  });

  test('8. null / 空串 / 未知状态一律只读', async () => {
    for (const status of [null, '', 'unknown_status']) {
      setRowStatus(status);
      const r = await service.update({ id: '9' }, { description: '改描述' }, REQ);
      expect(r.error?.code).toBe(-3);
      expect(sqlCalls(/UPDATE hazards SET/)).toHaveLength(1);
    }
  });
});

describe('WP-04 状态流转与删除边界', () => {
  function lockedClient(status) {
    const client = {
      query: jest.fn(async (sql) => {
        const s = String(sql);
        if (s.includes('FOR UPDATE')) return { rows: [{ id: 9, status }], rowCount: 1 };
        if (/UPDATE hazards\s+SET status/i.test(s)) {
          const next = s.includes("'processing'") ? 'processing' : 'pending_review';
          return {
            rows: [{
              id: 9, status: next, hazard_date: null, deadline_days: 30,
              description: '测试隐患', location: '', rectification: null,
            }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValue(client);
    return client;
  }

  test('3b. discovered 可提交整改；其它状态拒绝（事务回滚）', async () => {
    lockedClient('discovered');
    const ok = await service.rectify({ id: '9' }, { rectification: '已整改' }, REQ);
    expect(ok.error).toBeUndefined();
    lockedClient('closed');
    const bad = await service.rectify({ id: '9' }, { rectification: 'x' }, REQ);
    expect(bad.error?.code).toBe(-3);
  });

  test('4b. processing 可提交复查；discovered 拒绝（事务回滚）', async () => {
    lockedClient('processing');
    const ok = await service.submitReview({ id: '9' }, REQ);
    expect(ok.error).toBeUndefined();
    lockedClient('discovered');
    const bad = await service.submitReview({ id: '9' }, REQ);
    expect(bad.error?.code).toBe(-3);
  });

  test('7. 删除仅 discovered；pending_review / closed / 异常状态拒绝', async () => {
    setRowStatus('discovered');
    expect((await service.remove({ id: '9' }, REQ)).error).toBeUndefined();
    for (const status of ['processing', 'pending_review', 'closed', '', 'unknown_status']) {
      setRowStatus(status);
      const r = await service.remove({ id: '9' }, REQ);
      expect(r.error?.code).toBe(-3);
      // 删除尝试带 status = $2 条件，未命中任何行；不得出现无条件删除。
      const deletes = sqlCalls(/UPDATE hazards SET is_deleted/);
      expect(deletes).toHaveLength(1);
      expect(String(deletes[0][0])).toContain('status = $2');
    }
  });

  test('9a. 无权限请求缺少 hse:hazard:review / close 时路由层返回 HTTP 403 且零连接零 SQL 零写入', async () => {
    const role = 'production';
    expect(getPermissionsForRole(role)).not.toContain('hse:hazard:review');
    expect(getPermissionsForRole(role)).not.toContain('hse:hazard:close');

    pool.query.mockClear();
    pool.connect.mockClear();
    const app = buildHttpApp({ id: 5, username: 'no-perm-user', role });

    const r1 = await request(app).put('/api/hazards/9/review').send({ reviewResult: 'pass' });
    const r2 = await request(app).put('/api/hazards/9/close').send({});

    expect(r1.status).toBe(403);
    expect(r1.body).toMatchObject({ success: false, code: 403 });
    expect(r2.status).toBe(403);
    expect(r2.body).toMatchObject({ success: false, code: 403 });
    expect(pool.connect).not.toHaveBeenCalled();
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('9b. review 状态不允许（非 pending_review / 已复查合格）时 -3、事务 ROLLBACK、零业务写入、释放连接', async () => {
    const cases = [
      { status: 'discovered', review_result: null },
      { status: 'processing', review_result: null },
      { status: 'closed', review_result: 'pass', reviewer_id: 1, review_date: '2026-12-01' },
      { status: 'pending_review', review_result: 'pass', reviewer_id: 1, review_date: '2026-12-01' },
    ];
    for (const row of cases) {
      pool.query.mockClear();
      const { client, statements } = makeTxClient({ id: 9, ...row });
      pool.connect.mockReset();
      pool.connect.mockResolvedValue(client);

      const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, { ...REQ, user: { id: 1, username: 'tester', role: 'admin' } });
      expect(r.error?.code).toBe(-3);
      expectTxRollbackNoWrites(client, statements);
    }
  });

  test('9c. close 状态/前提不允许（非 pending_review、未 pass、记录不全）时 -3、ROLLBACK、零业务写入', async () => {
    const cases = [
      { status: 'discovered', review_result: null },
      { status: 'processing', review_result: null },
      { status: 'closed', review_result: 'pass', reviewer_id: 1, review_date: '2026-12-01' },
      { status: 'pending_review', review_result: 'fail', reviewer_id: 1, review_date: '2026-12-01' },
      { status: 'pending_review', review_result: null, reviewer_id: null, review_date: null },
      { status: 'pending_review', review_result: 'pass', reviewer_id: null, review_date: '2026-12-01' },
    ];
    for (const row of cases) {
      pool.query.mockClear();
      const { client, statements } = makeTxClient({ id: 9, ...row });
      pool.connect.mockReset();
      pool.connect.mockResolvedValue(client);

      const r = await service.close({ id: '9' }, {}, { ...REQ, user: { id: 2, username: 'closer', role: 'admin' } });
      expect(r.error?.code).toBe(-3);
      expectTxRollbackNoWrites(client, statements);
    }
  });

  test('9d. 阳性对照：持权限且 pending_review 复查合格可进入正常写事务并 COMMIT（非恒 -3）', async () => {
    pool.query.mockClear();
    const { client, statements } = makeTxClient({
      id: 9, status: 'pending_review', review_result: null, reviewer_id: null, review_date: null,
      hazard_date: null, deadline_days: 30, description: '测试隐患', related_risk_id: null,
    });
    pool.connect.mockReset();
    pool.connect.mockResolvedValue(client);

    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, { ...REQ, user: { id: 1, username: 'tester', role: 'admin' } });
    expect(r.error).toBeUndefined();
    expect(statements).toContain('COMMIT');
    expect(statements).not.toContain('ROLLBACK');
    expect(allSql(statements).filter((s) => WRITE_SQL_RE.test(s)).length).toBeGreaterThan(0);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
