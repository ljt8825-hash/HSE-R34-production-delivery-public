/**
 * HSE-R04-P05 WP-C：隐患只读查询 Repository（真实 SQL，fail-closed）
 *
 * HSE-R30 WP-A 主表结论（已锁定，不再是待决策事项）：
 *   1) `public.hazards` 是唯一正式隐患业务主表：统一上报/指派/整改/复核/关闭/编辑/软删除、
 *      详情、列表、统计、版本、附件、提醒全部以 public.hazards 为业务行来源。
 *   2) `hazard_record` 保留为 HSE 检查管理中心子系统（hse-inspection-center）的独立业务资产，
 *      不属于统一隐患写链；禁止统一隐患写服务向 hazard_record 写入业务记录。
 * - 列清单来自真实 SQL 证据：id, description, hazard_date, hazard_type, location, risk_level,
 *   responsible_id, checker_id, fixer_id, deadline_days, related_risk_id, is_deleted, status, created_at。
 * - 测试库（R04 隔离库谱系）无 hazards 表 → 路由层 42P01 fail-closed 503 STORAGE_NOT_PROVISIONED；
 *   测试以 test-only fixture 建表验证真实 SQL（fixture 由测试脚本自建自删，非正式迁移）。
 * - 只读：列表/详情，无任何写入；hazards 无 township 列 → 路由矩阵 PRIVILEGED_ONLY
 *   （乡镇限定无从谈起，如实登记，不虚构过滤）。
 */
'use strict'
const { queryOne, RepositoryError } = require('../repository/pgRepositoryBase')

class T2HazardReadError extends RepositoryError {}

const STATUS_RE = /^(discovered|processing|pending_review|closed)$/ // R04 四态状态机，与 hazardService.HAZARD_STATUS 一致
const SELECT_COLS = `id, description, hazard_date, hazard_type, location, risk_level,
                     responsible_id, checker_id, fixer_id, deadline_days, related_risk_id,
                     is_deleted, status, created_at, measure, rectification, rectify_date,
                     review_date, review_result, remark, updated_at`

/** 查询构建：状态枚举白名单、日期范围、分页归一（INVALID_QUERY 400） */
function buildHazardListQuery(query = {}) {
  const errors = []
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20))
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/
  if (query.status !== undefined && !STATUS_RE.test(String(query.status))) errors.push('BAD_STATUS')
  if (query.from !== undefined && !ISO_DATE_RE.test(String(query.from))) errors.push('BAD_FROM')
  if (query.to !== undefined && !ISO_DATE_RE.test(String(query.to))) errors.push('BAD_TO')
  if (errors.length) throw new T2HazardReadError('INVALID_QUERY', errors.join(';'), 400) // 基座签名 (code, message, httpStatus)
  const where = ['is_deleted = false'] // 软删过滤恒在（legacy 语义）
  const params = []
  if (query.status) { where.push('status = $' + (params.length + 1)); params.push(query.status) }
  if (query.from) { where.push('hazard_date >= $' + (params.length + 1)); params.push(query.from) }
  if (query.to) { where.push('hazard_date <= $' + (params.length + 1)); params.push(query.to) }
  return { whereSql: 'WHERE ' + where.join(' AND '), params, limit: pageSize, offset: (page - 1) * pageSize, page, pageSize }
}

/** 分页列表（fail-closed 42P01→503，不返回伪造空列表） */
async function listHazards(pool, q) {
  const rows = await queryOne(pool,
    `SELECT ${SELECT_COLS} FROM public.hazards ${q.whereSql} ORDER BY hazard_date DESC, id DESC LIMIT ${q.limit} OFFSET ${q.offset}`,
    q.params)
  const totalRows = await queryOne(pool, `SELECT count(*)::int AS total FROM public.hazards ${q.whereSql}`, q.params)
  return { rows, total: totalRows[0].total, page: q.page, pageSize: q.pageSize }
}

/** 详情（不存在 404 受控） */
async function getHazardById(pool, id) {
  if (!Number.isInteger(Number(id)) || Number(id) <= 0) throw new T2HazardReadError('INVALID_ID', '非法隐患ID', 400)
  const rows = await queryOne(pool, `SELECT ${SELECT_COLS} FROM public.hazards WHERE id = $1 AND is_deleted = false`, [Number(id)])
  if (!rows[0]) throw new T2HazardReadError('HAZARD_NOT_FOUND', '隐患不存在或已删除', 404)
  return rows[0]
}

module.exports = { T2HazardReadError, buildHazardListQuery, listHazards, getHazardById, STATUS_RE }
