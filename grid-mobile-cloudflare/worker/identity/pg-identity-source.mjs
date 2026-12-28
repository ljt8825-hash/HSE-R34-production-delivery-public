/**
 * HSE-R23 WP-B：PG 正式身份源适配器边界（只做代码准备，不在本批次启用切换）。
 *
 * 约束（与 R21/R22 结论一致）：
 *   1. 当前线上 Worker 写操作仍使用 R21 实时身份守卫（loadRosterRawFresh → 每次写前校验）；
 *      本模块不被 worker/index.js 引用，只有经 DBA 权威 DDL + 隔离环境验证 + 负责人审批后，
 *      才允许在后续批次把守卫的数据读取实现替换为 PG 适配器。
 *   2. PG 读取任何失败（连接/超时/SQL 错误/结果异常）一律抛 PG_IDENTITY_UNAVAILABLE（fail-closed），
 *      绝不自动回退飞书，也不得把飞书实时读取标称为 PG 身份校验。
 *   3. 启用条件缺一时 resolveIdentityMode 返回 feishu 模式；调用 PG 适配器直接抛 PG_IDENTITY_NOT_ENABLED。
 *   4. 权威 DDL 未交付前不得声明 PG 身份源已就绪。
 */
export const IDENTITY_MODES = Object.freeze({
  FEISHU_LIVE_COMPAT: 'feishu_live_compat',
  PG_PRIMARY: 'pg_primary',
});

export const PG_IDENTITY_ERRORS = Object.freeze({
  NOT_ENABLED: 'PG_IDENTITY_NOT_ENABLED',
  UNAVAILABLE: 'PG_IDENTITY_UNAVAILABLE',
  INVALID_INPUT: 'PG_IDENTITY_INVALID_INPUT',
});

/** 读取模式：默认飞书兼容；只有显式审批开关 + DSN 同时存在才允许声明 pg_primary 候选。 */
export function resolveIdentityMode(env = {}) {
  const requested = String(env.HSE_IDENTITY_SOURCE || IDENTITY_MODES.FEISHU_LIVE_COMPAT).toLowerCase();
  if (requested !== IDENTITY_MODES.PG_PRIMARY) {
    return { mode: IDENTITY_MODES.FEISHU_LIVE_COMPAT, pgSwitchEnabled: false, reason: 'DEFAULT_FEISHU_LIVE_COMPAT' };
  }
  if (String(env.HSE_PG_IDENTITY_APPROVED || '') !== '1') {
    return { mode: IDENTITY_MODES.FEISHU_LIVE_COMPAT, pgSwitchEnabled: false, reason: 'PG_SWITCH_NOT_APPROVED' };
  }
  if (!String(env.HSE_PG_IDENTITY_DSN || '').trim()) {
    return { mode: IDENTITY_MODES.FEISHU_LIVE_COMPAT, pgSwitchEnabled: false, reason: 'PG_DSN_MISSING' };
  }
  return { mode: IDENTITY_MODES.PG_PRIMARY, pgSwitchEnabled: true, reason: 'APPROVED_AND_CONFIGURED' };
}

function identityError(code, message, cause) {
  const e = new Error(message);
  e.code = code;
  if (cause) e.cause = cause;
  return e;
}

/**
 * 规范化 PG 行。期望 SQL 输出列：employee_id, name, phone, department, position, is_active, is_deleted, user_id。
 * 同一手机号返回 >1 行视为重复身份，fail-closed（AMBIGUOUS_IDENTITY），不得任取第一行。
 */
export function evaluatePgIdentityRows(rows, { phone, employeeId } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return { ok: false, code: 'IDENTITY_NOT_FOUND' };
  if (list.length > 1) return { ok: false, code: 'AMBIGUOUS_IDENTITY' };
  const r = list[0];
  if (employeeId && String(r.employee_id) !== String(employeeId)) return { ok: false, code: 'IDENTITY_EMPLOYEE_MISMATCH' };
  if (phone && String(r.phone || '').trim() !== String(phone).trim()) return { ok: false, code: 'IDENTITY_PHONE_MISMATCH' };
  if (r.is_deleted === true || r.is_active === false) return { ok: false, code: 'IDENTITY_INACTIVE' };
  return {
    ok: true,
    actor: {
      employeeId: r.employee_id == null ? null : String(r.employee_id),
      userId: r.user_id == null ? null : String(r.user_id),
      name: String(r.name || ''),
      phone: String(r.phone || ''),
      department: String(r.department || ''),
      position: String(r.position || ''),
      identitySource: IDENTITY_MODES.PG_PRIMARY,
    },
  };
}

/**
 * 创建 PG 身份读取适配器。query 注入以便隔离测试；生产实现由后续批次注入 pg 连接池。
 * 任何 query 抛错/超时/返回非数组都转成 PG_IDENTITY_UNAVAILABLE 并向上抛，不返回成功、不回退飞书。
 */
export function createPgIdentitySource({ env = {}, query, timeoutMs = 1500 } = {}) {
  const mode = resolveIdentityMode(env);
  if (!mode.pgSwitchEnabled) {
    return {
      mode: mode.mode,
      async resolveActor() {
        throw identityError(PG_IDENTITY_ERRORS.NOT_ENABLED, `PG 身份源未启用（${mode.reason}），拒绝读取；请继续使用 R21 实时守卫`);
      },
    };
  }
  if (typeof query !== 'function') {
    return {
      mode: mode.mode,
      async resolveActor() {
        throw identityError(PG_IDENTITY_ERRORS.UNAVAILABLE, 'PG 身份源缺少 query 实现（fail-closed）');
      },
    };
  }
  return {
    mode: mode.mode,
    async resolveActor({ phone, employeeId } = {}) {
      const p = String(phone || '').trim();
      if (!p) throw identityError(PG_IDENTITY_ERRORS.INVALID_INPUT, '缺少手机号，拒绝查询 PG 身份');
      // 参数化查询；不拼接字符串。调用方必须使用已审批的只读账号。
      const sql = 'SELECT employee_id, user_id, name, phone, department, position, is_active, is_deleted FROM public.employee WHERE phone = $1 AND ($2::text IS NULL OR employee_id::text = $2::text)';
      let timer;
      try {
        const rows = await Promise.race([
          query(sql, [p, employeeId ? String(employeeId) : null]),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('PG_IDENTITY_TIMEOUT')), timeoutMs); }),
        ]);
        if (!Array.isArray(rows)) throw new Error('PG_IDENTITY_NON_ARRAY_RESULT');
        return evaluatePgIdentityRows(rows, { phone: p, employeeId });
      } catch (e) {
        if (e && e.code === PG_IDENTITY_ERRORS.UNAVAILABLE) throw e;
        throw identityError(PG_IDENTITY_ERRORS.UNAVAILABLE, `PG 身份源不可用（fail-closed，不回退飞书）: ${e && e.message ? e.message : e}`, e);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}