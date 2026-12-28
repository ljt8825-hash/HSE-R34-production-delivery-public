/**
 * HSE-R04-P05 WP-E / P06 WP-C：PC 管理后台统一底座只读接口（管理端 v1）
 *
 * 背景：/api/mobile/v1 全部经 mobileAuthGuard（微信绑定闭环），PC 后台用户（无微信绑定）不可达。
 * 本路由为 PC 提供同一 Repository 层的【管理端只读】视图：
 *   - 认证：全局 /api authMiddleware（JWT 验签/黑名单/is_active）+ requireRole('admin','hse_manager')
 *     （app.js 挂载层与 router.use 内层双保险；仅 admin/hse_manager，绝不使用 safety_manager）。
 *   - 数据：复用 R04 Repository（t3 培训 / t1 巡查与三违 / t2h 隐患），与移动端 v1 同源 SQL——不另建第二套存储。
 *   - 权限与数据范围：管理端全量只读视图（仅 admin / hse_manager 可达）。townshipCode 仅作为查询过滤条件传入，
 *     不作授权依据；绝不向非特权 SELF 过滤混用（这里本就只有特权管理角色）。
 *   - 只读：仅注册 GET，无任何 POST/PUT/DELETE/PATCH 写端点；HSE-R30 WP-A 已锁定 public.hazards 为唯一正式隐患业务主表
 *     （source 标注 hazards_unified_master）。
 *   - 响应契约：成功统一 `{ ok: true, code: 0, data: ... }`——必须带 `code: 0` 以通过前端 Vben
 *     `defaultResponseInterceptor({ codeField: 'code', successCode: 0, dataField: 'data' })` 解包为 data；
 *     （P05 原 `{ ok: true, data }` 缺 code:0 会被前端拦截器误判业务失败抛错，P06 一并修复，P05 面板同步受益）。
 *   - 错误统一：400 参数错（INVALID_QUERY / INVALID_ID）/ 404 不存在 / 42P01 缺表 503 STORAGE_NOT_PROVISIONED
 *     fail-closed（绝不返回伪造空列表）/ 其余 500 INTERNAL（不泄漏 SQL 与 stack）。
 *
 * 入职与三级教育未接入说明（P06 WP-C 核查结论，不强行拼 SQL、不虚构）：
 *   - `t4repo.listInductions(pool, opts)`（server/r04-modules/t4-induction/repository.js）SQL 硬编码
 *     `WHERE employee_id = $1` 且参数 `[employeeId, limit, offset]`：employeeId 省略/undefined 时 node-pg 将 $1 绑为 NULL，
 *     `employee_id = NULL` 恒不成立 → 恒返回 []（误限定 null 导致空数据），且无 total、无其他筛选，属单人查询仓储，
 *     不能安全支撑管理端全量 `/inductions`，故不挂载。
 *   - `t5m.getMyEducationStatus(pool, { employeeId })`（server/r04-modules/t5-home/pgMetrics.js）在 employeeId 缺失时
 *     直接抛 ACTOR_REQUIRED，且仅 `WHERE employee_id = $1` 查单人快照；pgMetrics 无管理端聚合查询仓储。
 *     按任务要求不强行在路由内拼 SQL、不虚构接口，如实登记未接入。
 *
 * 巡查详情未挂载说明：`t1-patrol/pgRepository.js` 仅有 `listInspections` 与 `createInspectionInTx`，无详情读取方法；
 *   按任务要求（“详情若 Repository 有详情方法”）不虚构 `/patrol/records/:id`，前端展示列表真实返回的全部字段。
 * 巡查关键字/状态筛选说明：`t1api.buildInspectionListQuery` 仅支持 page/pageSize/from/to/townshipCode/selfEmployeeId；
 *   `r04_grid_inspection_records` 表无 status 列。故服务端开放 page/pageSize/from/to/townshipCode；关键字筛选由前端在当前页结果上做并如实标注。
 *
 * 挂载：app.js `app.use('/api/hse/v1', authMiddleware, requireRole('admin','hse_manager'), require('./routes/hseV1AdminRead'))`。
 */
'use strict';

const express = require('express');
const { pool } = require('../config/db');
const t1pg = require('../r04-modules/t1-patrol/pgRepository');
const t1tv = require('../r04-modules/t1-patrol/pgThreeViolations');
const t1api = require('../r04-modules/t1-patrol/api');
const t3pg = require('../r04-modules/t3-training/pgRepository');
const t3api = require('../r04-modules/t3-training/api');
const t2h = require('../r04-modules/t2-hazard/pgHazardRead');
const bizWriteService = require('../services/bizWriteService');
const { createStorageFromEnv } = require('../services/attachmentStorage');
const { requireRole } = require('../middleware/auth');
const { requirePcRouteAccess } = require('../middleware/routeRbac');

let cachedAttachmentStorage;
function getDefaultAttachmentStorage() {
  if (!cachedAttachmentStorage) cachedAttachmentStorage = createStorageFromEnv();
  return cachedAttachmentStorage;
}

const router = express.Router();

// 双层角色闸（与 app.js 挂载层一致；即使后续被改挂载到仅 authMiddleware 下也不会越权）
router.use(requireRole('admin', 'hse_manager'));

/** 受控业务错误（4xx/5xx 显式 httpStatus） */
function httpError(code, message, httpStatus) {
  const e = new Error(message || code);
  e.code = code;
  e.httpStatus = httpStatus;
  return e;
}

/** 校验正整数 ID（避免 NaN 传进 PG bigint 触发 22P02 变 500） */
function parsePositiveInt(value, fieldName) {
  const s = String(value ?? '').trim();
  if (!/^\d+$/.test(s) || Number(s) <= 0 || !Number.isSafeInteger(Number(s))) {
    throw httpError('INVALID_ID', `${fieldName} 必须为正整数`, 400);
  }
  return Number(s);
}

/** 可选正整数筛选参数校验（空字符串视为未提供） */
function optionalPositiveInt(value, fieldName) {
  if (value === undefined || value === null || value === '') return undefined;
  const s = String(value).trim();
  if (!/^\d+$/.test(s) || Number(s) <= 0 || !Number.isSafeInteger(Number(s))) {
    throw httpError('INVALID_QUERY', `${fieldName} 必须为正整数`, 400);
  }
  return Number(s);
}

/** 可选字符串参数校验（限制长度，防滥用；空字符串归一为 undefined） */
function optionalString(value, fieldName, maxLen = 64) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > maxLen) {
    throw httpError('INVALID_QUERY', `${fieldName} 参数非法`, 400);
  }
  return value;
}

const { shouldMaskRepoMessage, safeMessageFor, logInternalRepoError } = require('../r04-modules/repository/repoErrorHttpResponse');

function sendRepoError(res, e) {
  // pgRepositoryBase.toRepositoryError / RepositoryError / T1ApiError / T3ApiError 均带 httpStatus
  if (e && typeof e.httpStatus === 'number' && e.httpStatus >= 400 && e.httpStatus < 600) {
    const mask = shouldMaskRepoMessage(e);
    const msg = mask ? safeMessageFor(e) : (typeof e.message === 'string' && e.message ? e.message : String(e.code || '请求失败'));
    if (mask) logInternalRepoError(e, { source: 'http:hse_v1_admin_read', operation: 'send_repo_error' });
    return res.status(e.httpStatus).json({ ok: false, errorCode: e.code || 'REQUEST_ERROR', message: msg });
  }
  // 防御：未经 queryOne 包装的原始 42P01 也 fail-closed 为 503，绝不泄漏 PG 原文/SQL
  if (e && (e.code === '42P01' || /relation .* does not exist/i.test(String(e.message || '')))) {
    logInternalRepoError(e, { source: 'http:hse_v1_admin_read', operation: 'send_repo_error_storage_not_ready', errorCode: 'REPOSITORY_STORAGE_NOT_READY' });
    return res.status(503).json({ ok: false, errorCode: 'STORAGE_NOT_PROVISIONED', message: '数据表未就绪（STORAGE_NOT_PROVISIONED）' });
  }
  logInternalRepoError(e, { source: 'http:hse_v1_admin_read', operation: 'send_repo_error_unexpected', errorCode: 'REPOSITORY_UNEXPECTED_ERROR' });
  return res.status(500).json({ ok: false, errorCode: 'INTERNAL', message: '内部错误' });
}

/** 成功响应统一带 code:0（兼容 Vben defaultResponseInterceptor） */
function sendOk(res, data) {
  return res.json({ ok: true, code: 0, data });
}

// GET /api/hse/v1/training/activities —— 培训/周例会/三检活动（真实 training_activity_records，P05 已有）
router.get('/training/activities', requirePcRouteAccess('training/activities'), async (req, res) => {
  try {
    const rows = await t3pg.listActivities(pool, t3api.buildActivityListQuery(req.query));
    res.json({ ok: true, code: 0, data: { rows } });
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/list —— 隐患台账只读（HSE-R30 WP-A：唯一正式主表 public.hazards）
router.get('/hazard/list', requirePcRouteAccess('hazard/list'), async (req, res) => {
  try {
    const out = await t2h.listHazards(pool, t2h.buildHazardListQuery(req.query));
    sendOk(res, { ...out, masterTable: 'hazards', source: 'hazards_unified_master' });
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/stats —— PC 隐患统计（真实 hazards 聚合，fail-closed；必须注册在 /:id 之前）
router.get('/hazard/stats', requirePcRouteAccess('hazard/stats'), async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE status = 'discovered')::int AS discovered,
        count(*) FILTER (WHERE status = 'processing')::int AS processing,
        count(*) FILTER (WHERE status = 'pending_review')::int AS pending_review,
        count(*) FILTER (WHERE status = 'closed')::int AS closed,
        count(*) FILTER (WHERE COALESCE(risk_level, level) IN ('重大', '一级', 'high', 'critical'))::int AS high_risk_count,
        count(*) FILTER (WHERE status <> 'closed' AND deadline_date IS NOT NULL AND deadline_date < CURRENT_DATE)::int AS overdue_count
      FROM public.hazards WHERE is_deleted = false`);
    const c = r.rows[0] || {};
    sendOk(res, {
      total: c.total || 0,
      discovered: c.discovered || 0,
      processing: c.processing || 0,
      pendingReview: c.pending_review || 0,
      closed: c.closed || 0,
      highRiskCount: c.high_risk_count || 0,
      overdueCount: c.overdue_count || 0,
      resolved: c.closed || 0,
      unresolved: (c.total || 0) - (c.closed || 0),
      byDepartment: [], byPosition: [], byRegion: [], repeatedHazards: [],
      source: 'legacy_hazards_pg_aggregate',
    });
  } catch (e) { sendRepoError(res, e); }
});

// ── R29：PC 隐患提醒 / 附件 / 版本统一 PG 只读（仅 admin/hse_manager，fail-closed，无内存/飞书回退） ──

// GET /api/hse/v1/hazard/reminders/high-risk —— 重大隐患提醒（真实 hazards + v_employee_current）
router.get('/hazard/reminders/high-risk', requirePcRouteAccess('hazard/reminders/high-risk'), async (req, res) => {
  try {
    sendOk(res, await bizWriteService.listHighRiskHazards({ dbPool: pool }));
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/reminders/overdue —— 超期隐患提醒（deadline_date 优先，兼容 hazard_date + deadline_days）
router.get('/hazard/reminders/overdue', requirePcRouteAccess('hazard/reminders/overdue'), async (req, res) => {
  try {
    sendOk(res, await bizWriteService.listOverdueHazards({ dbPool: pool }));
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/analysis/responsible-overdue —— 责任人超期统计
router.get('/hazard/analysis/responsible-overdue', requirePcRouteAccess('hazard/analysis/responsible-overdue'), async (req, res) => {
  try {
    sendOk(res, await bizWriteService.getResponsibleOverdueAnalysis({ dbPool: pool }));
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/:id/attachments —— 统一 biz_attachments + 旧 hazard_attachments 只读兼容
router.get('/hazard/:id/attachments', requirePcRouteAccess('hazard/:id/attachments'), async (req, res) => {
  try {
    const out = await bizWriteService.listHazardAttachments({
      dbPool: pool, user: req.user, actor: null, id: req.params.id,
    });
    sendOk(res, out);
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/:id/attachments/:aid/content —— 受权读取附件字节（正数=biz_attachments；负数=旧附件只读兼容）
router.get('/hazard/:id/attachments/:aid/content', requirePcRouteAccess('hazard/:id/attachments/:aid/content'), async (req, res) => {
  try {
    const content = await bizWriteService.getHazardAttachmentContent({
      dbPool: pool, storage: getDefaultAttachmentStorage(), user: req.user, actor: null,
      id: req.params.id, attachmentId: req.params.aid,
    });
    res.setHeader('Content-Type', content.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(content.buffer.length));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(content.originalName || `attachment-${content.attachmentId}`)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(content.buffer);
  } catch (e) { return sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/:id/versions —— 版本/审计履历（状态迁移 audit + 统一操作 hazard_versions + 历史 legacy 只读）
router.get('/hazard/:id/versions', requirePcRouteAccess('hazard/:id/versions'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, '隐患ID');
    const h = await pool.query('SELECT id, updated_at FROM public.hazards WHERE id = $1', [id]);
    if (!h.rows || h.rows.length === 0) throw httpError('HAZARD_NOT_FOUND', '隐患记录不存在', 404);
    const wfRes = await pool.query(
      'SELECT version, sm_status, updated_at FROM public.r04_biz_hazard_workflow WHERE master_table = $1 AND hazard_id = $2',
      ['hazards', id]
    );
    const wf = (wfRes.rows && wfRes.rows[0]) || null;
    const auditRes = await pool.query(`
      SELECT a.id, a.seq, a.from_status, a.to_status, a.comment, a.source, a.at,
             COALESCE(e.name, a.actor_employee_id::text) AS changed_by
        FROM public.r04_hazard_transition_audit a
        LEFT JOIN public.v_employee_current e ON e.employee_id = a.actor_employee_id
       WHERE a.hazard_id = $1
       ORDER BY a.seq DESC, a.id DESC`, [id]);
    const uniformAudit = (auditRes.rows || []).map((a) => ({
      id: -Number(a.id),
      hazardId: id,
      version: `v${a.seq}`,
      changeType: 'update',
      changeSummary: `状态迁移 ${a.from_status} → ${a.to_status}${a.comment ? `：${a.comment}` : ''}`,
      changedBy: a.changed_by || String(a.from_status || ''),
      createdAt: a.at,
      source: 'r04_hazard_transition_audit',
    }));
    let legacy = [];
    try {
      const legacyRes = await pool.query(
        'SELECT id, version, change_type, change_summary, changed_by, created_at FROM public.hazard_versions WHERE hazard_id = $1 ORDER BY created_at DESC, id DESC',
        [id]
      );
      legacy = (legacyRes.rows || []).map((v) => ({
        id: Number(v.id),
        hazardId: id,
        version: v.version,
        changeType: v.change_type || 'update',
        changeSummary: v.change_summary || null,
        changedBy: v.changed_by || null,
        createdAt: v.created_at,
        source: 'hazard_versions',
      }));
    } catch (e) {
      if (!e || e.code !== '42P01') throw e;
    }
    const items = [...uniformAudit, ...legacy].sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return (tb - ta) || (Math.abs(Number(b.id)) - Math.abs(Number(a.id)));
    });
    sendOk(res, {
      items,
      hazardId: id,
      workflowVersion: wf ? Number(wf.version) : null,
      workflowStatus: wf ? wf.sm_status : null,
      sources: ['r04_hazard_transition_audit', 'hazard_versions(legacy_readonly)'],
    });
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/hazard/:id —— 隐患详情（注意注册在 /hazard/list 之后）
router.get('/hazard/:id', requirePcRouteAccess('hazard/:id'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, '隐患ID');
    const out = await t2h.getHazardById(pool, id);
    sendOk(res, { ...out, masterTable: 'hazards', source: 'hazards_unified_master' });
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/patrol/records —— 巡查记录只读列表（真实 r04_grid_inspection_records）
// 参数白名单：page/pageSize/from/to/townshipCode（townshipCode 仅作过滤不作授权；不传 selfEmployeeId，管理端看全量/按条件筛选）
// 返回：仓储不提供 total → total 如实为 null，附真实 hasMore（rows.length === pageSize），前端页码翻页不伪造 total。
router.get('/patrol/records', requirePcRouteAccess('patrol/records'), async (req, res) => {
  try {
    const townshipCode = optionalString(req.query.townshipCode, 'townshipCode');
    const q = t1api.buildInspectionListQuery({
      page: req.query.page,
      pageSize: req.query.pageSize,
      from: req.query.from,
      to: req.query.to,
      townshipCode,
    });
    const out = await t1pg.listInspections(pool, q);
    const page = out.page || q.page;
    const pageSize = out.pageSize || q.pageSize;
    sendOk(res, {
      rows: out.rows,
      total: null, // 仓储未提供 count 查询，明确为 null，绝不伪造 total
      hasMore: out.rows.length >= pageSize,
      page,
      pageSize,
      source: 'r04_grid_inspection_records',
    });
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/three-violations —— 三违台账只读列表（真实 r04_three_violation_records + employee 姓名关联）
router.get('/three-violations', requirePcRouteAccess('three-violations'), async (req, res) => {
  try {
    const driverId = optionalPositiveInt(req.query.driverId, 'driverId');
    const violatorEmployeeId = optionalPositiveInt(req.query.violatorEmployeeId, 'violatorEmployeeId');
    const townshipCode = optionalString(req.query.townshipCode, 'townshipCode');
    const q = t1api.buildThreeViolationListQuery({
      page: req.query.page,
      pageSize: req.query.pageSize,
      reviewStatus: req.query.reviewStatus,
      from: req.query.from,
      to: req.query.to,
      townshipCode,
      driverId,
      violatorEmployeeId,
    });
    const out = await t1tv.listThreeViolations(pool, q);
    sendOk(res, {
      rows: out.rows,
      total: out.total,
      page: out.page,
      pageSize: out.pageSize,
      source: 'r04_three_violation_records',
    });
  } catch (e) { sendRepoError(res, e); }
});

// GET /api/hse/v1/three-violations/:id —— 三违单条详情（不存在 404 NOT_FOUND 受控）
router.get('/three-violations/:id', requirePcRouteAccess('three-violations/:id'), async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id, '三违ID');
    const out = await t1tv.getThreeViolationById(pool, id);
    sendOk(res, { ...out, source: 'r04_three_violation_records' });
  } catch (e) { sendRepoError(res, e); }
});

module.exports = router;
