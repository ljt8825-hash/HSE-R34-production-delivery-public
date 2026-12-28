/**
 * HSE-R04-P06 WP-A：显式配置员工→乡镇映射来源的只读解析器（fail-closed）
 *
 * 背景与红线：
 * - 本仓库与隔离库中【不存在】经业务批准、编码域一致的 employee→township_code 权威映射表
 *   （详见 docs/r04-p06/wpa/组织映射数据模板与WPA盘点报告.md）。
 * - 本模块绝不默认使用 employee_assignment / hse_org_unit / department / 姓名 / 手机号推断乡镇，
 *   也不创建任何生产迁移或写库（本模块只有 SELECT）。
 * - 仅当调用方显式传入 tableName（或显式设置环境变量 R04_ORG_MAPPING_TABLE，仅限显式参数未传时）
 *   且表名通过严格标识符白名单校验时才发起只读查询；未配置 / 非法表名 / 任何查询异常一律返回 null。
 *
 * 候选映射表约定契约（详见盘点报告「候选映射表未来建表契约」）：
 *   employee_id BIGINT, township_code VARCHAR(64), project_code, grid_code, org_unit_id,
 *   valid_from DATE NOT NULL, valid_to DATE NULL（半开区间上界，排他，即 [valid_from, valid_to)），
 *   employment_status VARCHAR（仅 'active' 有效）,
 *   review_status VARCHAR（仅 'approved' 有效）,
 *   record_status VARCHAR（仅 'active' 有效，撤销为 'revoked'）
 * 并强制 JOIN public.employee（is_deleted = false，员工未软删）。
 *
 * 日期口径：asOfDate 优先取 opts.asOfDate（严格 YYYY-MM-DD 且为真实日历日，非法直接返回 null，不回退当天）；
 * 未传 asOfDate 时取 now（Date 或返回 Date 的函数，默认 () => new Date()）按服务器本地年月日格式化。
 */
'use strict';

const TABLE_NAME_RE = /^(?:[A-Za-z_][A-Za-z0-9_]*\.)?[A-Za-z_][A-Za-z0-9_]*$/;
const ISO_DATE_RE = /^\d{4}-(\d{2})-(\d{2})$/;
const MAX_TOWNSHIP_CODE_LEN = 64;

function isValidIdentifierTableName(tableName) {
  return typeof tableName === 'string' && TABLE_NAME_RE.test(tableName);
}

function quoteTableName(tableName) {
  return tableName.split('.').map((part) => '"' + part + '"').join('.');
}

function isValidIsoCalendarDate(value) {
  if (typeof value !== 'string') return false;
  const m = ISO_DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(value.slice(0, 4));
  const mo = Number(m[1]);
  const d = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function formatLocalIsoDate(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (!Number.isFinite(d.getTime())) return null;
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function normalizePositiveInt(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function cleanNullableText(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

const failClosedObs = require('./failClosedObservability');

/**
 * 构造只读映射解析器。
 * @param {object} params
 * @param {object} params.db pg Pool / Client（需具备 query 方法）
 * @param {string} [params.tableName] 显式候选表名（可为 schema.table）；显式传入（含非法值）时不回退环境变量
 * @param {Date|function} [params.now] 当前时间来源（Date 或函数），默认 () => new Date()
 * @param {object} [params.logger] 日志器（仅输出脱敏错误码）
 * @returns {(employeeId: number|string, opts?: {asOfDate?: string}) => Promise<object|null>}
 */
function createOrgMappingResolver({ db, tableName, now, logger } = {}) {
  const effectiveTableName = tableName !== undefined ? tableName : process.env.R04_ORG_MAPPING_TABLE;

  const resolveMapping = async function resolveMapping(employeeId, opts = {}) {
    const logCtx = {
      logger: (opts && opts.logger) || logger,
      source: (opts && opts.source) || 'service:orgMapping',
      requestId: opts && opts.requestId,
    };
    const logInvalidInput = () => failClosedObs.emitFailClosedLog({
      ...logCtx,
      component: 'org_mapping',
      operation: 'resolve_mapping',
      errorCode: 'ORG_MAP_INPUT_INVALID',
      outcome: 'input_invalid',
      failureCategory: 'data_mapping',
      level: 'warn',
      tableConfigured: isValidIdentifierTableName(effectiveTableName),
    });
    try {
      if (!db || typeof db.query !== 'function') return null;
      if (!isValidIdentifierTableName(effectiveTableName)) {
        failClosedObs.emitFailClosedLog({
          ...logCtx,
          component: 'org_mapping',
          operation: 'resolve_mapping',
          errorCode: 'ORG_MAP_NOT_CONFIGURED',
          outcome: 'not_configured',
          failureCategory: 'data_mapping',
          level: 'warn',
          tableConfigured: typeof effectiveTableName === 'string' && effectiveTableName.trim() !== '',
        });
        return null;
      }

      const empId = normalizePositiveInt(employeeId);
      if (empId == null) { logInvalidInput(); return null; }

      let asOfDate;
      if (opts && opts.asOfDate !== undefined && opts.asOfDate !== null) {
        if (!isValidIsoCalendarDate(opts.asOfDate)) { logInvalidInput(); return null; }
        asOfDate = opts.asOfDate;
      } else {
        const nowVal = typeof now === 'function' ? now() : (now !== undefined ? now : new Date());
        asOfDate = formatLocalIsoDate(nowVal);
        if (!asOfDate || !isValidIsoCalendarDate(asOfDate)) { logInvalidInput(); return null; }
      }

      const fromTable = quoteTableName(effectiveTableName);
      const sql =
        'SELECT m.employee_id, m.township_code, m.project_code, m.grid_code, m.org_unit_id, ' +
        'm.valid_from::text AS valid_from, m.valid_to::text AS valid_to ' +
        'FROM ' + fromTable + ' m ' +
        'JOIN public.employee e ON e.id = m.employee_id AND e.is_deleted = false ' +
        "WHERE m.employee_id = $1 AND m.employment_status = 'active' " +
        "AND m.review_status = 'approved' AND m.record_status = 'active' " +
        'AND m.valid_from IS NOT NULL AND m.valid_from <= $2::date ' +
        'AND (m.valid_to IS NULL OR m.valid_to > $2::date) ' +
        'LIMIT 2';

      const result = await db.query(sql, [empId, asOfDate]);
      const rows = result && Array.isArray(result.rows) ? result.rows : [];
      // 0 条（无映射）或 >=2 条（重叠/冲突，即便 township 相同也不猜）一律 fail-closed 返回 null
      if (rows.length === 0) {
        failClosedObs.emitFailClosedLog({
          ...logCtx,
          component: 'org_mapping',
          operation: 'resolve_mapping',
          errorCode: 'ORG_MAP_NO_APPROVED_ACTIVE_ROW',
          outcome: 'no_approved_active_row',
          failureCategory: 'data_mapping',
          level: 'warn',
          tableConfigured: true,
          rowCountObserved: 0,
        });
        return null;
      }
      if (rows.length >= 2) {
        failClosedObs.emitFailClosedLog({
          ...logCtx,
          component: 'org_mapping',
          operation: 'resolve_mapping',
          errorCode: 'ORG_MAP_MULTIPLE_ACTIVE_ROWS',
          outcome: 'multiple_active_rows_conflict',
          failureCategory: 'data_conflict',
          level: 'warn',
          tableConfigured: true,
          rowCountObserved: 2,
        });
        return null;
      }

      const row = rows[0];
      if (normalizePositiveInt(row.employee_id) !== empId || typeof row.township_code !== 'string') {
        failClosedObs.emitFailClosedLog({
          ...logCtx,
          component: 'org_mapping',
          operation: 'resolve_mapping',
          errorCode: 'ORG_MAP_INVALID_RESULT_ROW',
          outcome: 'invalid_result_row',
          failureCategory: 'data_mapping',
          level: 'warn',
          tableConfigured: true,
        });
        return null;
      }
      const townshipCode = row.township_code.trim();
      if (!townshipCode || townshipCode.length > MAX_TOWNSHIP_CODE_LEN) {
        failClosedObs.emitFailClosedLog({
          ...logCtx,
          component: 'org_mapping',
          operation: 'resolve_mapping',
          errorCode: 'ORG_MAP_INVALID_RESULT_ROW',
          outcome: 'invalid_result_row',
          failureCategory: 'data_mapping',
          level: 'warn',
          tableConfigured: true,
        });
        return null;
      }

      return {
        employeeId: empId,
        townshipCode,
        projectCode: cleanNullableText(row.project_code),
        gridCode: cleanNullableText(row.grid_code),
        orgUnitId: row.org_unit_id != null && Number.isFinite(Number(row.org_unit_id)) ? Number(row.org_unit_id) : null,
        validFrom: cleanNullableText(row.valid_from),
        validTo: cleanNullableText(row.valid_to),
      };
    } catch (err) {
      const category = failClosedObs.classifyFailureCategory(err);
      failClosedObs.emitFailClosedLog({
        ...logCtx,
        component: 'org_mapping',
        operation: 'resolve_mapping',
        errorCode: 'ORG_MAP_QUERY_FAILED',
        outcome: 'query_failed',
        failureCategory: category,
        sqlState: failClosedObs.extractSqlState(err),
        level: category === 'infrastructure' ? 'error' : 'warn',
        tableConfigured: true,
      });
      return null;
    }
  };

  resolveMapping.resolveMapping = resolveMapping;
  return resolveMapping;
}

/**
 * 便捷单次解析：db 默认惰性取 server/config/db.pool，tableName 取 options.tableName 或 R04_ORG_MAPPING_TABLE。
 */
async function resolveEmployeeTownship(employeeId, options = {}) {
  const opts = options || {};
  const db = opts.db || require('../config/db').pool;
  const resolver = createOrgMappingResolver({
    db,
    tableName: opts.tableName !== undefined ? opts.tableName : process.env.R04_ORG_MAPPING_TABLE,
    now: opts.now,
    logger: opts.logger,
  });
  return resolver(employeeId, {
    asOfDate: opts.asOfDate,
    logger: opts.logger,
    source: opts.source,
    requestId: opts.requestId,
  });
}

module.exports = {
  createOrgMappingResolver,
  resolveEmployeeTownship,
  isValidIdentifierTableName,
  isValidIsoCalendarDate,
};
