/**
 * HSE-R04-P03 WP-H：R04 只读路由挂载（挂载于 /api/mobile/v1 下，经 mobileV1 聚合层）
 *
 * 挂载原则（与 WP-G REPOSITORY_READY 状态一一对应）：
 * - 只挂本轮已实现真实 Repository 且经隔离测试库验证的【只读查询】接口。
 * - 全部写接口（巡查提交/隐患流转/审核/批量/三违）一律不挂——C-03~C-07 未批准，前端收到 404/401 而非伪造成功。
 * - 认证：经 mobileV1 聚合层统一 mobileAuthGuard（users.is_active + employee 未软删 + 绑定 active），不另造机制。
 * - 数据库：经 server/config/db.js 统一 pg Pool（调用方注入）；缺表/连接失败 fail-closed 503。
 */
'use strict';

const express = require('express');
const { pool } = require('../config/db');
const t1pg = require('../r04-modules/t1-patrol/pgRepository');
const t1tv = require('../r04-modules/t1-patrol/pgThreeViolations'); // P04 WP-B: 三违查询 Repository
const t1api = require('../r04-modules/t1-patrol/api');
const t2pg = require('../r04-modules/t2-hazard/pgRepository');
const t2h = require('../r04-modules/t2-hazard/pgHazardRead'); // P05 WP-C：隐患只读查询（legacy hazards，主表待决策）
const t3pg = require('../r04-modules/t3-training/pgRepository');
const t3api = require('../r04-modules/t3-training/api');
const t4repo = require('../r04-modules/t4-induction/repository');
const t5m = require('../r04-modules/t5-home/pgMetrics');
const t5dm = require('../r04-modules/t5-home/dataMapping');
const t5live = require('../r04-modules/t5-home/liveAdapter');
// P05 WP-A/WP-B：W-12 乡镇数据范围服务端裁决 + W-21 接口级 RBAC（fail-closed）
const townshipScope = require('../services/townshipScope');
const orgMapping = require('../services/orgMapping');
const { requireRouteAccess } = require('../middleware/routeRbac');
const logger = require('../utils/logger');
const failClosedObs = require('../services/failClosedObservability');

const router = express.Router();

// P06 WP-A 集成接线：仅服务端环境变量 R04_ORG_MAPPING_TABLE 指向经业务批准且已建表的权威映射表时才读取；
// 默认 null（不发 SQL、恒无映射）→ 非特权用户保持 SELF fail-closed，绝不自动默认既有非权威表。
const orgMappingResolver = orgMapping.createOrgMappingResolver({
  db: pool,
  tableName: process.env.R04_ORG_MAPPING_TABLE || null,
  logger,
});
const MAPPABLE_ROLES = ['township_manager'];

async function resolveAuthorizedScope(actor, queryTownshipCode, source) {
  const scope = await townshipScope.resolveTownQueryScopeWithMapping(
    actor, queryTownshipCode, orgMappingResolver, { mappableRoles: MAPPABLE_ROLES, source, logger }
  );
  return townshipScope.assertTownQueryScopeAllowed(scope);
}

/** 统一错误响应：RepositoryError 受控映射，未知错误 fail-closed 500 */
const { shouldMaskRepoMessage, safeMessageFor, logInternalRepoError } = require('../r04-modules/repository/repoErrorHttpResponse');

function sendRepoError(res, e, opts) {
  const o = opts || {};
  if (e && e.httpStatus) {
    const mask = shouldMaskRepoMessage(e);
    if (mask && !o.alreadyLogged) logInternalRepoError(e, { source: 'http:mobile_v1_r04_read', operation: 'send_repo_error' });
    return res.status(e.httpStatus).json({ ok: false, errorCode: e.code, message: mask ? safeMessageFor(e) : e.message });
  }
  if (!o.alreadyLogged) logInternalRepoError(e, { source: 'http:mobile_v1_r04_read', operation: 'send_repo_error_unexpected' });
  return res.status(500).json({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });
}

// GET /api/mobile/v1/patrol/records —— 巡查列表（真实 r04_grid_inspection_records，按人/乡过滤+分页）
// 客户端 townshipCode 仅特权角色可作过滤；非特权无批准映射强制 SELF，有批准映射且角色允许时 MAPPED（township_manager 首期候选）
router.get('/patrol/records', requireRouteAccess('patrol/records'), async (req, res) => {
  try {
    const scope = await resolveAuthorizedScope(req.actor, req.query.townshipCode, 'http:mobile_v1_patrol_list')
    const q = t1api.buildInspectionListQuery({ ...req.query, townshipCode: scope.townshipCode, selfEmployeeId: scope.selfEmployeeId })
    const out = await t1pg.listInspections(pool, q)
    res.json({ ok: true, data: { rows: out.rows, page: out.page, pageSize: out.pageSize } })
  } catch (e) {
    const category = failClosedObs.classifyFailureCategory(e);
    failClosedObs.emitFailClosedLog({
      level: 'error',
      component: 'township_scope',
      operation: 'township_manager_list_query',
      errorCode: 'TOWNSHIP_MANAGER_LIST_QUERY_FAILED',
      outcome: 'query_failed',
      failureCategory: category === 'unknown' ? 'infrastructure' : category,
      sqlState: failClosedObs.extractSqlState(e),
      source: 'http:mobile_v1_patrol_list',
      requestId: req && req.requestId,
    });
    sendRepoError(res, e, { alreadyLogged: true })
  }
});

// GET /api/mobile/v1/three-violations —— P04 WP-B 三违台账只读列表（关联驾驶员/员工真实姓名；写路径 C-03/C-06/C-07 BLOCKED）
// 非特权无批准映射仅本人被记录的三违（violator_employee_id SELF）；MAPPED 仅按映射乡镇过滤，忽略客户端乡镇参数
router.get('/three-violations', requireRouteAccess('three-violations'), async (req, res) => {
  try {
    const scope = await resolveAuthorizedScope(req.actor, req.query.townshipCode, 'http:mobile_v1_tv_list')
    const q = t1api.buildThreeViolationListQuery({ ...req.query, townshipCode: scope.townshipCode, violatorEmployeeId: scope.identityState === 'MAPPED' ? null : (scope.selfEmployeeId || null) })
    const out = await t1tv.listThreeViolations(pool, q)
    res.json({ ok: true, data: { rows: out.rows, total: out.total, page: out.page, pageSize: out.pageSize } })
  } catch (e) {
    const category = failClosedObs.classifyFailureCategory(e);
    failClosedObs.emitFailClosedLog({
      level: 'error',
      component: 'township_scope',
      operation: 'township_manager_list_query',
      errorCode: 'TOWNSHIP_MANAGER_LIST_QUERY_FAILED',
      outcome: 'query_failed',
      failureCategory: category === 'unknown' ? 'infrastructure' : category,
      sqlState: failClosedObs.extractSqlState(e),
      source: 'http:mobile_v1_tv_list',
      requestId: req && req.requestId,
    });
    sendRepoError(res, e, { alreadyLogged: true })
  }
});

// GET /api/mobile/v1/three-violations/:id —— 三违单条详情（主体关联；不存在 404 受控）
// 详情按裁决 scope 校验（SELF 比对本人归属；MAPPED 严格比对记录 township_code；UNBOUND 403）
router.get('/three-violations/:id', requireRouteAccess('three-violations/:id'), async (req, res) => {
  try {
    const scope = await resolveAuthorizedScope(req.actor, undefined)
    const out = await t1tv.getThreeViolationById(pool, Number(req.params.id))
    if (out) townshipScope.assertRecordInScope(req.actor, out.record ? out.record : out, scope)
    res.json({ ok: true, data: out })
  } catch (e) { sendRepoError(res, e) }
});

// GET /api/mobile/v1/training/activities —— 培训/周例会/三检列表（真实 training_activity_records）
// P06 WP-B：按 hse:mobile:activity:view 权限码放行 7 角色（viewer 403）；裁剪 submitter_name/client_request_id/batch_no 个人及内部字段；
// town 列存在，但非特权跨乡镇行级过滤仍待组织乡镇映射裁决（见 RBAC 报告）。
router.get('/training/activities', requireRouteAccess('training/activities'), async (req, res) => {
  try {
    const rows = await t3pg.listActivities(pool, t3api.buildActivityListQuery(req.query))
    res.json({ ok: true, data: { rows } })
  } catch (e) { sendRepoError(res, e) }
});

// GET /api/mobile/v1/hazard/list —— P05 WP-C：隐患台账只读列表（HSE-R30 WP-A：唯一正式主表 public.hazards）
// 只读不开放写入；hazards 无 township 列 → 矩阵 PRIVILEGED_ONLY（乡镇限定如实缺位，不虚构过滤）
router.get('/hazard/list', requireRouteAccess('hazard/list'), async (req, res) => {
  try {
    const q = t2h.buildHazardListQuery(req.query)
    const out = await t2h.listHazards(pool, q)
    res.json({ ok: true, data: { rows: out.rows, total: out.total, page: out.page, pageSize: out.pageSize, masterTable: 'hazards', source: 'hazards_unified_master' } })
  } catch (e) { sendRepoError(res, e) }
});

// R27 WP-C：隐患本人相关只读（我上报 / 我负责整改 / 我经办）。仅返回与当前员工关联的行，
// 不暴露全量台账；全量特权读取仍由 hazard/list 与 hazard/:id 提供。
const HAZARD_SELF_ROLES = ['admin', 'hse_manager', 'township_manager', 'manager', 'production', 'grid_inspector', 'group_admin']
function actorEmployeeIdOf(req) {
  const raw = req.actor && req.actor.employeeId
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) {
    const e = new Error('当前账号未绑定有效的员工身份')
    e.code = 'EMPLOYEE_IDENTITY_MISSING'
    e.httpStatus = 403
    throw e
  }
  return n
}
async function loadBoundHazardAttachments(hazardId) {
  try {
    const r = await pool.query(
      "SELECT id, slot, original_name, mime_type, size_bytes, sha256 FROM public.biz_attachments WHERE biz_type = 'hazard' AND biz_id = $1 AND status = 'bound' ORDER BY id",
      [hazardId]
    )
    return { rows: r.rows, available: true }
  } catch (e) {
    if (e && e.code === '42P01') return { rows: [], available: false, errorCode: 'ATTACHMENTS_TABLE_MISSING' }
    throw e
  }
}
const HAZARD_SELF_SELECT = `h.id, h.description, h.hazard_date, h.hazard_type, h.location, h.risk_level,
  h.responsible_id, h.checker_id, h.fixer_id, h.deadline_days, h.related_risk_id, h.is_deleted, h.status, h.created_at,
  ur.real_name AS responsible_name, uc.real_name AS checker_name`
const HAZARD_SELF_FROM = `FROM public.hazards h
  LEFT JOIN public.users ur ON ur.employee_id = h.responsible_id
  LEFT JOIN public.users uc ON uc.employee_id = h.checker_id`

router.get('/hazard/assignable', requireRouteAccess('hazard/assignable'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim()
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50))
    const r = await pool.query(
      `SELECT u.real_name AS name, u.department AS dept, u.role AS position, u.employee_id AS code
       FROM public.users u
       WHERE u.is_active = true AND u.employee_id IS NOT NULL
         AND (u.department ILIKE '%安环%' OR u.role IN ('hse_manager','admin'))
         AND ($1 = '' OR u.real_name ILIKE '%' || $1 || '%' OR u.username ILIKE '%' || $1 || '%')
       ORDER BY u.real_name NULLS LAST, u.id
       LIMIT $2`, [q, limit]
    )
    res.json({ ok: true, data: { items: r.rows.map((x) => ({ name: x.name || x.code || '', dept: x.dept || '', position: x.position || '', code: String(x.code) })) } })
  } catch (e) { sendRepoError(res, e) }
})

router.get('/hazard/self-list', requireRouteAccess('hazard/self-list'), async (req, res) => {
  try {
    const employeeId = actorEmployeeIdOf(req)
    const page = Math.max(1, Number(req.query.page) || 1)
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 50))
    const baseParams = [employeeId]
    let where = 'WHERE h.is_deleted = false AND (h.checker_id = $1 OR h.responsible_id = $1 OR h.fixer_id = $1)'
    if (req.query.status !== undefined && String(req.query.status).trim() !== '') {
      if (!t2h.STATUS_RE.test(String(req.query.status))) {
        return res.status(400).json({ ok: false, errorCode: 'INVALID_QUERY', message: 'BAD_STATUS' })
      }
      baseParams.push(String(req.query.status))
      where += ' AND h.status = $' + baseParams.length
    }
    const rowsR = await pool.query(
      `SELECT ${HAZARD_SELF_SELECT} ${HAZARD_SELF_FROM} ${where} ORDER BY h.hazard_date DESC, h.id DESC LIMIT $${baseParams.length + 1} OFFSET $${baseParams.length + 2}`,
      [...baseParams, pageSize, (page - 1) * pageSize]
    )
    const totalR = await pool.query(`SELECT count(*)::int AS total ${HAZARD_SELF_FROM} ${where}`, baseParams)
    res.json({ ok: true, data: { rows: rowsR.rows, total: totalR.rows[0].total, page, pageSize, source: 'legacy_hazards_self' } })
  } catch (e) { sendRepoError(res, e) }
})

router.get('/hazard/self/:id', requireRouteAccess('hazard/self/:id'), async (req, res) => {
  try {
    const employeeId = actorEmployeeIdOf(req)
    const row = await t2h.getHazardById(pool, Number(req.params.id))
    const linked = [row.checker_id, row.responsible_id, row.fixer_id]
      .some((v) => v !== null && v !== undefined && Number(v) === employeeId)
    if (!linked) {
      return res.status(403).json({ ok: false, errorCode: 'HAZARD_FORBIDDEN', message: '无权查看该隐患（仅上报人、责任人、经办人可查看）' })
    }
    const nameR = await pool.query(
      `SELECT ur.real_name AS responsible_name, uc.real_name AS checker_name, uf.real_name AS fixer_name
       FROM public.hazards h
       LEFT JOIN public.users ur ON ur.employee_id = h.responsible_id
       LEFT JOIN public.users uc ON uc.employee_id = h.checker_id
       LEFT JOIN public.users uf ON uf.employee_id = h.fixer_id
       WHERE h.id = $1`, [row.id]
    )
    const att = await loadBoundHazardAttachments(row.id)
    res.json({ ok: true, data: Object.assign({}, row, nameR.rows[0] || {}, {
      attachments: att.rows, attachmentsAvailable: att.available, attachmentsErrorCode: att.errorCode || null,
    }) })
  } catch (e) { sendRepoError(res, e) }
})

// GET /api/mobile/v1/hazard/:id —— P05 WP-C：隐患详情（不存在 404 受控；状态机四态原样返回）
router.get('/hazard/:id', requireRouteAccess('hazard/:id'), async (req, res) => {
  try {
    const out = await t2h.getHazardById(pool, Number(req.params.id))
    const att = await loadBoundHazardAttachments(out.id)
    res.json({ ok: true, data: Object.assign({}, out, {
      attachments: att.rows, attachmentsAvailable: att.available, attachmentsErrorCode: att.errorCode || null,
    }) })
  } catch (e) { sendRepoError(res, e) }
});

// GET /api/mobile/v1/hazard/transition-audit/:hazardId —— 隐患状态留痕（只读历史，append-only）
// P05 W-21：特权角色限定（管理侧审计视图；普通员工 403——矩阵从严决策）
router.get('/hazard/transition-audit/:hazardId', requireRouteAccess('hazard/transition-audit/:hazardId'), async (req, res) => {
  try {
    const out = await t2pg.listTransitionHistory(pool, Number(req.params.hazardId), { limit: req.query.limit })
    res.json({ ok: true, data: out })
  } catch (e) { sendRepoError(res, e) }
});

// GET /api/mobile/v1/inductions —— 入职台账只读分页（真实 r04_induction_records，按 employee 隔离）
// P05 W-12 收紧：客户端 employeeId 参数一律忽略，employeeId 仅来自服务端身份解析
router.get('/inductions', requireRouteAccess('inductions'), async (req, res) => {
  try {
    const out = await t4repo.listInductions(pool, {
      employeeId: req.actor.employeeId,
      page: req.query.page, pageSize: req.query.pageSize,
    })
    res.json({ ok: true, data: { rows: Array.isArray(out) ? out : out.rows, page: Number(req.query.page) || 1 } })
  } catch (e) { sendRepoError(res, e) }
});

// GET /api/mobile/v1/me —— 个人中心档案（WP-F 真实 SQL）
// GET /api/mobile/v1/me —— 已由 R03 mobileV1Profile 真实提供（先注册生效），本文件不重复注册。

// GET /api/mobile/v1/edu/status —— 三级教育快照状态（只读，001 表）
router.get('/edu/status', requireRouteAccess('edu/status'), async (req, res) => {
  try {
    const out = await t5m.getMyEducationStatus(pool, { employeeId: req.actor.employeeId })
    res.json({ ok: true, data: out })
  } catch (e) { sendRepoError(res, e) }
});

// GET /api/mobile/v1/summary —— 首页聚合（WP-F 四态降级：真实数/真实0/NOT_PROVISIONED/NOT_CONFIGURED 逐项标注）
router.get('/summary', requireRouteAccess('summary'), async (req, res) => {
  try {
    const employeeId = req.actor.employeeId
    // 每指标独立探针：单指标失败不拖垮整体（部分降级）
    const adapter = t5dm.makeHomeServiceAdapter({
      patrolProvider: async () => { const r = await t5m.countPatrols(pool, { employeeId }); return { count: r.count } },
      hazardProvider: async () => { const r = await t5m.countOpenHazards(pool, { employeeId }); return { count: r.count } }, // 缺表→探针抛错→UNAVAILABLE（不得显示0）
      trainingProvider: async () => { const r = await t5m.countTrainingCompleted(pool, { employeeId }); return { count: r.count } },
      profileProvider: async () => { const r = await t5m.getProfile(pool, { userId: req.actor.userId }); return { count: r.profile ? 1 : 0 } },
    })
    const dto = await t5live.buildHomeAggregateV2(adapter,
      { userId: req.actor.userId, displayName: req.actor.employeeName || '', townshipName: '' },
      { hazardRectifyDue: null, trainingDue: null }, new Date().toISOString()) // pendingTodos 口径未定义→null（PARTIAL 如实）
    res.json({ ok: true, data: dto })
  } catch (e) { sendRepoError(res, e) }
});

module.exports = router;
