/**
 * HSE-R04-P03 WP-C：T2 隐患 PostgreSQL Repository（真实 SQL，fail-closed）
 * 表：r04_hazard_transition_audit（037 草案，已在本轮隔离测试库真实建表）
 * 边界：
 * - 隐患主记录表在 C-03 批准前 NOT FREEZED——本 repository 仅承担"状态留痕审计"（037 已批准草案范围）。
 * - 审计 append-only：只 INSERT，无 UPDATE/DELETE；UNIQUE(hazard_id, seq) 由 DB 并发保护。
 * - AI 建议表结构未定稿（NOT FREEZED）——confirmAiSuggestion 逻辑隔离由注入式验证，不进本文件。
 */
'use strict'
const { withTx, queryOne, RepositoryError } = require('../repository/pgRepositoryBase')

class T2RepoError extends RepositoryError {}

/** 状态历史（真实查询）：按 hazard_id 全量留痕，seq 升序 */
async function listTransitionHistory(pool, hazardId, { limit = 100 } = {}) {
  const rows = await queryOne(pool,
    `SELECT id, hazard_id, seq, from_status, to_status, actor_employee_id, comment, source, at
     FROM public.r04_hazard_transition_audit WHERE hazard_id=$1 ORDER BY seq ASC LIMIT ${Math.min(500, Math.max(1, Number(limit) || 100))}`,
    [hazardId])
  return { rows }
}

/** 流转留痕（写）：seq 由 DB 侧 max+1 在同事务内计算（并发安全：UNIQUE 兜底）；append-only */
async function writeTransitionAuditInTx(pool, { hazardId, fromStatus, toStatus, actorEmployeeId, comment = null, source = 'manual' }) {
  return withTx(pool, async (client) => {
    const cur = await client.query('SELECT COALESCE(MAX(seq),0) AS max_seq FROM public.r04_hazard_transition_audit WHERE hazard_id=$1', [hazardId])
    const seq = cur.rows[0].max_seq + 1
    const ins = await client.query(
      `INSERT INTO public.r04_hazard_transition_audit (hazard_id, seq, from_status, to_status, actor_employee_id, comment, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, seq, at`,
      [hazardId, seq, fromStatus, toStatus, actorEmployeeId, comment, source])
    return { ok: true, id: ins.rows[0].id, seq: ins.rows[0].seq, at: ins.rows[0].at }
  }) // 23505（并发 seq 冲突）→409 / 23503→409 / 42P01→503 统一受控
}

module.exports = { T2RepoError, listTransitionHistory, writeTransitionAuditInTx }
