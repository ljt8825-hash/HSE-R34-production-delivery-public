/**
 * HSE-R30 WP-A：public.hazards 唯一正式隐患业务主表单元回归。
 * 不连接数据库；真实 PG 写/读/附件/提醒/故障 fail-closed 由 scripts/r30/e2e-r30-master-table.cjs 验证。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ff = require('../services/bizWrite/featureFlags');
const bizWriteService = require('../services/bizWriteService');

const SERVER_ROOT = path.join(__dirname, '..');

function expectBizError(promise, httpStatus, errorCode) {
  let caught = null;
  return promise.catch((e) => {
    caught = e;
  }).then(() => {
    expect(caught).toBeTruthy();
    expect(caught.httpStatus).toBe(httpStatus);
    expect(caught.errorCode).toBe(errorCode);
    return caught;
  });
}

describe('R30 WP-A featureFlags：唯一主表白名单只允许 hazards', () => {
  test('APPROVED_HAZARD_MASTER_TABLES 仅含 hazards', () => {
    expect(ff.APPROVED_HAZARD_MASTER_TABLES).toEqual(['hazards']);
  });

  test('HAZARD_MASTER_TABLE=hazards 且写开关严格 true 时才开启', () => {
    expect(ff.getApprovedHazardMasterTable({ HAZARD_MASTER_TABLE: 'hazards' })).toBe('hazards');
    expect(ff.isHazardWriteEnabled({ HSE_HAZARD_WRITE_ENABLED: 'true', HAZARD_MASTER_TABLE: 'hazards' })).toBe(true);
    expect(ff.isHazardWriteEnabled({ HSE_HAZARD_WRITE_ENABLED: 'false', HAZARD_MASTER_TABLE: 'hazards' })).toBe(false);
  });

  test('hazard_record、空值、大小写/空白/其他表名均 fail-closed', () => {
    for (const bad of ['hazard_record', '', ' hazards ', 'HAZARDS', 'hazards; DROP TABLE users--', 'users', undefined, null]) {
      const env = bad === undefined ? {} : { HAZARD_MASTER_TABLE: bad };
      expect(ff.getApprovedHazardMasterTable(env)).toBeNull();
      expect(ff.isHazardWriteEnabled({ ...env, HSE_HAZARD_WRITE_ENABLED: 'true' })).toBe(false);
    }
  });
});

describe('R30 WP-A getApprovedHazardTable：唯一主表 + fail-closed', () => {
  test('HAZARD_MASTER_TABLE=hazards 且 public.hazards 存在 → 返回 hazards', async () => {
    const calls = [];
    const db = {
      query: async (sql, params) => {
        calls.push({ sql, params });
        return { rows: [{ table_name: 'hazards' }] };
      },
    };
    await expect(bizWriteService.getApprovedHazardTable(db, { HAZARD_MASTER_TABLE: 'hazards' })).resolves.toBe('hazards');
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toContain("table_schema = 'public'");
    expect(calls[0].params).toEqual(['hazards']);
  });

  test('HAZARD_MASTER_TABLE=hazard_record → 403 HAZARD_MASTER_NOT_APPROVED，且不发起任何 SQL', async () => {
    const db = { query: jest.fn() };
    await expectBizError(
      bizWriteService.getApprovedHazardTable(db, { HAZARD_MASTER_TABLE: 'hazard_record' }),
      403,
      'HAZARD_MASTER_NOT_APPROVED'
    );
    expect(db.query).not.toHaveBeenCalled();
  });

  test('HAZARD_MASTER_TABLE 为空/未设置/非法 → 403 HAZARD_MASTER_NOT_APPROVED，且不发起任何 SQL', async () => {
    for (const env of [{}, { HAZARD_MASTER_TABLE: '' }, { HAZARD_MASTER_TABLE: ' hazards ' }, { HAZARD_MASTER_TABLE: 'users' }]) {
      const db = { query: jest.fn() };
      await expectBizError(bizWriteService.getApprovedHazardTable(db, env), 403, 'HAZARD_MASTER_NOT_APPROVED');
      expect(db.query).not.toHaveBeenCalled();
    }
  });

  test('hazards 配置合法但数据库缺表 → 503 HAZARD_MASTER_NOT_APPROVED（不静默换表）', async () => {
    const db = { query: async () => ({ rows: [] }) };
    await expectBizError(
      bizWriteService.getApprovedHazardTable(db, { HAZARD_MASTER_TABLE: 'hazards' }),
      503,
      'HAZARD_MASTER_NOT_APPROVED'
    );
  });

  test('PG 查询失败 → 异常直出 fail-closed，不回退其他数据源/内存/飞书', async () => {
    const pgError = new Error('connection terminated unexpectedly');
    pgError.code = '57P01';
    const db = { query: jest.fn().mockRejectedValue(pgError) };
    await expect(
      bizWriteService.getApprovedHazardTable(db, { HAZARD_MASTER_TABLE: 'hazards' })
    ).rejects.toMatchObject({ code: '57P01' });
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  test('导出白名单只含 hazards', () => {
    expect(bizWriteService.HAZARD_ALLOWED_MASTER_TABLES).toEqual(['hazards']);
  });
});

describe('R30 WP-A 统一读写模块不跨表访问 hazard_record', () => {
  const unifiedFiles = [
    'services/bizWriteService.js',
    'services/bizWrite/featureFlags.js',
    'routes/hseV1AdminRead.js',
    'routes/mobileV1R04Read.js',
    'routes/hseV1BizWrite.js',
    'r04-modules/t2-hazard/pgHazardRead.js',
  ];

  test.each(unifiedFiles)('%s 不存在对 hazard_record 的读写 SQL', (rel) => {
    const src = fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');
    expect(src).not.toMatch(/\b(FROM|JOIN|INTO|UPDATE|DELETE\s+FROM|TABLE)\s+(public\.)?hazard_record\b/i);
  });

  test('bizWriteService 写链统一经 getApprovedHazardTable，无第二张主表分支', () => {
    const src = fs.readFileSync(path.join(SERVER_ROOT, 'services/bizWriteService.js'), 'utf8');
    expect(src).toContain("HAZARD_ALLOWED_MASTER_TABLES = Object.freeze(['hazards'])");
    expect(src).not.toContain("'hazards', 'hazard_record'");
    for (const fn of ['reportHazard', 'assignHazard', 'rectifyHazard', 'reviewHazard', 'updateHazard', 'softDeleteHazard']) {
      expect(src).toMatch(new RegExp(`async function ${fn}\\b`));
    }
    const gateCalls = src.match(/await getApprovedHazardTable\(/g) || [];
    expect(gateCalls.length).toBeGreaterThanOrEqual(6);
  });
});