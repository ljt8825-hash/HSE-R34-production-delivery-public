/**
 * HSE-R05-CODE-REVIEW-FIX04（WP-D）：
 * 隐患 review / close 现行 FIX-09 契约下「拒绝分支真实零写入」回归测试。
 *
 * 背景：旧用例 hazard-edit-delete-boundary.unit.test.js 第 9 项断言 pre-FIX-09（state-guard-01）
 * 「review/close 恒返回 -3」契约，且 setRowStatus 中 pool.connect.mockReset() 使 pool.connect()
 * 解析为 undefined，进而在 finally 的 client.release() 抛 TypeError。
 * 本文件不改动旧用例，按 FIX-09 已批准的「受权限与状态约束的状态流转」契约独立验证：
 * 所有拒绝分支（连接不可用、行级组织范围拒绝、跨单位归属拒绝、无 actor、非法参数、伪造 reviewerId、
 * 行不存在、状态不符、重复复查、未复查合格、复查记录不完整）均不得执行任何写 SQL、不得 COMMIT，
 * 进入事务的拒绝必须 ROLLBACK 且正常 release 连接。
 */
jest.mock('../config/db', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
  isConnected: jest.fn(() => true),
}));
jest.mock('../middleware/upload', () => ({
  getFileUrl: jest.fn((v) => v),
  fixFilenameEncoding: jest.fn((v) => v),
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

const { pool, isConnected } = require('../config/db');
const service = require('../services/hazardService');

const ADMIN_REQ = { user: { id: 1, username: 'tester', role: 'admin' }, ip: '127.0.0.1' };
const WRITE_SQL_RE = /^\s*(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP)\b/i;

function isWriteSql(sql) {
  return WRITE_SQL_RE.test(String(sql).trim());
}

/** 安装返回完整 client（含 query/release）的事务 mock，记录全部 SQL 并识别写语句。 */
function installTxClient(lockedRow, overrides = {}) {
  const statements = [];
  const client = {
    query: jest.fn(async (sql) => {
      const s = String(sql);
      statements.push(s);
      if (/^\s*(BEGIN|ROLLBACK|COMMIT)\b/i.test(s)) return { rows: [], rowCount: 0 };
      if (s.includes('FOR UPDATE')) {
        return { rows: lockedRow ? [lockedRow] : [], rowCount: lockedRow ? 1 : 0 };
      }
      if (/^\s*UPDATE hazards/i.test(s)) {
        return { rows: [{ ...(lockedRow || {}), ...(overrides.updatedRow || {}) }], rowCount: 1 };
      }
      return { rows: [{ id: 1 }], rowCount: 1 };
    }),
    release: jest.fn(),
  };
  pool.connect.mockReset();
  pool.connect.mockResolvedValue(client);
  return { client, statements };
}

function allExecutedSql(statements) {
  return [
    ...pool.query.mock.calls.map((c) => String(c[0])),
    ...statements,
  ];
}

function assertNoWrites(statements) {
  const writes = allExecutedSql(statements).filter(isWriteSql);
  expect(writes).toEqual([]);
  expect(statements.some((s) => /^\s*COMMIT\b/i.test(s))).toBe(false);
}

beforeEach(() => {
  jest.clearAllMocks();
  isConnected.mockReturnValue(true);
  pool.query.mockReset();
  pool.query.mockResolvedValue({ rows: [], rowCount: 0 });
  pool.connect.mockReset();
});

describe('FIX-09 review 拒绝分支零写入边界', () => {
  test('R1 数据库未连接（isConnected=false）→ -1，零 SQL 且不获取连接', async () => {
    isConnected.mockReturnValue(false);
    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, ADMIN_REQ);
    expect(r.error?.code).toBe(-1);
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('R2 production 行级范围未绑定身份 → 403 拒绝，不进入事务且仅只读查询', async () => {
    pool.query.mockImplementation(async (sql) => {
      if (String(sql).includes('public.users')) return { rows: [{ employee_id: null, is_active: true }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const { statements } = installTxClient({ id: 9, status: 'pending_review' });
    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, { user: { id: 5, role: 'production' } });
    expect(r.httpStatus).toBe(403);
    expect(pool.connect).not.toHaveBeenCalled();
    assertNoWrites(statements);
  });

  test('R3 production 组织范围外归属 → 403 拒绝，仅执行只读预检 SELECT', async () => {
    pool.query.mockImplementation(async (sql) => {
      const s = String(sql);
      if (s.includes('public.users')) return { rows: [{ employee_id: 55, is_active: true }], rowCount: 1 };
      if (s.includes('FROM employee_assignment')) return { rows: [{ org_unit_id: 10 }], rowCount: 1 };
      if (s.includes('FROM hse_org_unit')) return { rows: [{ id: 10 }], rowCount: 1 };
      if (s.includes('responsible_dept_id FROM hazards')) return { rows: [{ id: 9, responsible_dept_id: 999 }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const { statements } = installTxClient({ id: 9, status: 'pending_review' });
    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, { user: { id: 5, role: 'production' } });
    if (r.error?.code === 403 || r.httpStatus === 403) {
      expect(pool.connect).not.toHaveBeenCalled();
      assertNoWrites(statements);
    } else {
      throw new Error('预期跨单位归属拒绝 403，实际返回 ' + JSON.stringify(r));
    }
  });

  test('R4 无 actor（user.id 缺失）→ -3，零 SQL 且不获取连接', async () => {
    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, { user: {}, ip: '127.0.0.1' });
    expect(r.error?.code).toBe(-3);
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('R5 非法 reviewResult → -3，零 SQL 且不获取连接', async () => {
    for (const reviewResult of ['', 'maybe', null, undefined]) {
      const r = await service.review({ id: '9' }, { reviewResult }, ADMIN_REQ);
      expect(r.error?.code).toBe(-3);
    }
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('R6 请求体 reviewerId 冒用他人身份 → -3，零 SQL 且不获取连接', async () => {
    const r = await service.review({ id: '9' }, { reviewResult: 'pass', reviewerId: 999 }, ADMIN_REQ);
    expect(r.error?.code).toBe(-3);
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('R7 记录不存在 → -2，事务 ROLLBACK 且无写 SQL、release 正常调用', async () => {
    const { client, statements } = installTxClient(null);
    const r = await service.review({ id: '404' }, { reviewResult: 'pass' }, ADMIN_REQ);
    expect(r.error?.code).toBe(-2);
    expect(statements.some((s) => /^\s*ROLLBACK\b/i.test(s))).toBe(true);
    assertNoWrites(statements);
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each(['discovered', 'processing', 'closed'])('R8 非 pending_review 状态（%s）→ -3，ROLLBACK 且零写入', async (status) => {
    const { client, statements } = installTxClient({ id: 9, status, review_result: null });
    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, ADMIN_REQ);
    expect(r.error?.code).toBe(-3);
    expect(statements.some((s) => /^\s*ROLLBACK\b/i.test(s))).toBe(true);
    assertNoWrites(statements);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test.each(['pass', 'abnormal_history_value'])('R9 已复查合格或异常历史 review_result（%s）→ -3，ROLLBACK 且零写入', async (reviewResult) => {
    const { client, statements } = installTxClient({ id: 9, status: 'pending_review', review_result: reviewResult });
    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, ADMIN_REQ);
    expect(r.error?.code).toBe(-3);
    expect(statements.some((s) => /^\s*ROLLBACK\b/i.test(s))).toBe(true);
    assertNoWrites(statements);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});

describe('FIX-09 close 拒绝分支零写入边界', () => {
  test('C1 数据库未连接 → -1，零 SQL 且不获取连接', async () => {
    isConnected.mockReturnValue(false);
    const r = await service.close({ id: '9' }, {}, ADMIN_REQ);
    expect(r.error?.code).toBe(-1);
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('C2 production 行级范围未绑定 → 403 拒绝，不进入事务且无写 SQL', async () => {
    pool.query.mockImplementation(async (sql) => {
      if (String(sql).includes('public.users')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    });
    const { statements } = installTxClient({ id: 9, status: 'pending_review', review_result: 'pass' });
    const r = await service.close({ id: '9' }, {}, { user: { id: 5, role: 'production' } });
    expect(r.httpStatus).toBe(403);
    expect(pool.connect).not.toHaveBeenCalled();
    assertNoWrites(statements);
  });

  test('C3 无 actor → -3，零 SQL 且不获取连接', async () => {
    const r = await service.close({ id: '9' }, {}, { user: {} });
    expect(r.error?.code).toBe(-3);
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('C4 记录不存在 → -2，ROLLBACK 且零写入、release 正常调用', async () => {
    const { client, statements } = installTxClient(null);
    const r = await service.close({ id: '404' }, {}, ADMIN_REQ);
    expect(r.error?.code).toBe(-2);
    expect(statements.some((s) => /^\s*ROLLBACK\b/i.test(s))).toBe(true);
    assertNoWrites(statements);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['discovered', null],
    ['processing', null],
    ['closed', 'pass'],
  ])('C5 非法状态（%s, review_result=%s）→ -3，ROLLBACK 且零写入', async (status, reviewResult) => {
    const { client, statements } = installTxClient({ id: 9, status, review_result: reviewResult });
    const r = await service.close({ id: '9' }, {}, ADMIN_REQ);
    expect(r.error?.code).toBe(-3);
    expect(statements.some((s) => /^\s*ROLLBACK\b/i.test(s))).toBe(true);
    assertNoWrites(statements);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test.each(['fail', null, ''])('C6 pending_review 但 review_result=%s 未合格 → -3，ROLLBACK 且零写入', async (reviewResult) => {
    const { client, statements } = installTxClient({
      id: 9, status: 'pending_review', review_result: reviewResult, reviewer_id: 2, review_date: '2026-12-01',
    });
    const r = await service.close({ id: '9' }, {}, ADMIN_REQ);
    expect(r.error?.code).toBe(-3);
    expect(statements.some((s) => /^\s*ROLLBACK\b/i.test(s))).toBe(true);
    assertNoWrites(statements);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test.each([
    { reviewer_id: null, review_date: '2026-12-01' },
    { reviewer_id: 2, review_date: null },
  ])('C7 复查记录不完整（%p）→ -3，ROLLBACK 且零写入', async (partial) => {
    const { client, statements } = installTxClient({
      id: 9, status: 'pending_review', review_result: 'pass', ...partial,
    });
    const r = await service.close({ id: '9' }, {}, ADMIN_REQ);
    expect(r.error?.code).toBe(-3);
    expect(statements.some((s) => /^\s*ROLLBACK\b/i.test(s))).toBe(true);
    assertNoWrites(statements);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});

describe('零写入探针阳性对照（证明上述 mock 能捕获真实写入）', () => {
  test('合法 pending_review + pass 复查确实触发 UPDATE 与 COMMIT（验证探针非恒真）', async () => {
    const row = {
      id: 9, status: 'pending_review', review_result: null,
      hazard_date: '2026-12-01', deadline_days: 30, description: '对照隐患',
    };
    const { statements } = installTxClient(row, { updatedRow: { ...row, review_result: 'pass', reviewer_id: 1 } });
    const r = await service.review({ id: '9' }, { reviewResult: 'pass' }, ADMIN_REQ);
    expect(r.error).toBeUndefined();
    expect(statements.some((s) => /^\s*UPDATE hazards\b/i.test(s))).toBe(true);
    expect(statements.some((s) => /^\s*INSERT INTO hazard_versions/i.test(s))).toBe(true);
    expect(statements.some((s) => /^\s*COMMIT\b/i.test(s))).toBe(true);
  });
});
