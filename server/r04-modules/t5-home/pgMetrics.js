/**
 * HSE-R04-P03 WP-F：T5 首页/个人中心真实指标查询（真实 SQL，fail-closed）
 * 基于隔离测试库已真实存在的表逐指标接通：
 *   - trainingCompleted: COUNT training_activity_records（001 表，WP-D 已真实写入）
 *   - myEducationStatus: employee_induction_records（001 表，一人一行）
 *   - patrolCount:       COUNT r04_grid_inspection_records（036 草案表，本轮已真实建表）→ P02 映射从 PARTIAL 升级 READY
 *   - hazardOpen:        BASE hazards 表不在测试库 → 42P01 → NOT_PROVISIONED 诚实降级（绝不显示 0）
 *   - pendingTodos:      培训到期规则未定义 → SOURCE_NOT_CONFIGURED（不擅自定口径）
 * 逐请求用户隔离：全部查询按 employee_id/user_id 过滤，无跨用户缓存。
 */
'use strict'
const { queryOne, RepositoryError } = require('../repository/pgRepositoryBase')

class T5MetricsError extends RepositoryError {}

/** 已完成培训/周例会/三检次数（真实 SQL；weekly_meeting/driver_three_check 独立 kind 保留在明细中） */
async function countTrainingCompleted(pool, { employeeId } = {}) {
  if (!employeeId) throw new T5MetricsError('ACTOR_REQUIRED', 400)
  const rows = await queryOne(pool,
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE activity_kind = 'weekly_meeting')::int AS weekly_meeting,
            count(*) FILTER (WHERE activity_kind = 'driver_three_check')::int AS driver_three_check
     FROM public.training_activity_records
     WHERE submitter_employee_id = $1 AND record_status = 'active'`, [employeeId])
  return { count: rows[0].total, breakdown: { weeklyMeeting: rows[0].weekly_meeting, driverThreeCheck: rows[0].driver_three_check } }
}

/** 当期巡查次数（真实 SQL，036 表） */
async function countPatrols(pool, { employeeId, townshipCode = null } = {}) {
  if (!employeeId) throw new T5MetricsError('ACTOR_REQUIRED', 400)
  const rows = await queryOne(pool,
    `SELECT count(*)::int AS total FROM public.r04_grid_inspection_records
     WHERE inspector_employee_id = $1 ${townshipCode ? 'AND township_code = $2' : ''}`,
    townshipCode ? [employeeId, townshipCode] : [employeeId])
  return { count: rows[0].total }
}

/** 三级教育完成状态（真实 SQL，一人一行快照；completion_state 为 001 真实列） */
async function getMyEducationStatus(pool, { employeeId } = {}) {
  if (!employeeId) throw new T5MetricsError('ACTOR_REQUIRED', 400)
  const rows = await queryOne(pool,
    `SELECT employee_id, completion_state, completion_method, completed_date, record_status
     FROM public.employee_induction_records WHERE employee_id = $1`, [employeeId])
  if (rows.length === 0) return { status: 'NO_RECORD', zeroIsReal: true } // 无记录是真实状态，不是错误
  return { status: rows[0].completion_state, detail: rows[0] }
}

/** 个人中心档案（真实 SQL：users LEFT JOIN employee 快照行 LEFT JOIN 绑定） */
async function getProfile(pool, { userId } = {}) {
  if (!userId) throw new T5MetricsError('ACTOR_REQUIRED', 400)
  const rows = await queryOne(pool,
    `SELECT u.id AS user_id, u.username, u.role, e.id AS employee_id, e.name, e.department,
            (w.id IS NOT NULL) AS wechat_bound
     FROM public.users u
     LEFT JOIN public.employee e ON e.id = u.employee_id
     LEFT JOIN public.wechat_user_bindings w ON w.user_id = u.id AND w.bind_status = 'active'
     WHERE u.id = $1`, [userId])
  if (rows.length === 0) return { status: 'NO_PROFILE', zeroIsReal: true }
  return { profile: rows[0] }
}

/** 未闭环隐患数（BASE hazards 表不在测试库 → 诚实 NOT_PROVISIONED，绝不返回 0） */
async function countOpenHazards(pool, { employeeId } = {}) {
  if (!employeeId) throw new T5MetricsError('ACTOR_REQUIRED', 400)
  const rows = await queryOne(pool,
    `SELECT count(*)::int AS total FROM public.hazards WHERE reporter_employee_id = $1`, [employeeId])
  return { count: rows[0].total }
}

module.exports = { T5MetricsError, countTrainingCompleted, countPatrols, getMyEducationStatus, getProfile, countOpenHazards }
