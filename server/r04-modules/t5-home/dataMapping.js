/**
 * HSE-R04-P02 WP-F：T5 首页/个人中心真实数据源映射与可替换适配器
 *
 * 边界：
 * - 只登记映射与适配，不改统计口径；mock 永不接入生产（home-impl.js 保持原样）。
 * - 每指标区分 REAL_ZERO（真实 0）/ UNAVAILABLE（服务故障）/ FORBIDDEN（权限不足）/ NOT_CONFIGURED（数据源未配置）。
 * - 探针契约与 T5 liveAdapter 一致：{available, data} 联合 + reason。
 */
'use strict'

/**
 * 首页/个人中心指标 → 真实数据源映射表（实测 001 迁移与既有 service，逐项标注缺口）
 * status: READY（可接）/ PARTIAL（口径需确认）/ NOT_CONFIGURED（无真实来源）
 */
const HOME_METRICS_MAPPING = {
  patrolCount: {
    meaning: '当日/当期巡查次数',
    candidates: [
      { source: 'inspection_plan + BASE 巡查记录表', service: 'inspectionCenterService.getInspectionPlanStats（计划统计，非巡查次数）', note: '口径不符：现有服务统计的是计划总数，不是实际巡查完成数' },
      { source: 'r04_grid_inspection_records（036 草案表，未建）', service: '无', note: '表未建（C-07）→ 真实巡查计数来源缺失' },
    ],
    status: 'PARTIAL',
    blocker: 'C-07 主表未建 + 现有统计口径为计划而非巡查完成数，需业务确认口径',
  },
  hazardOpen: {
    meaning: '本人/本乡未闭环隐患数',
    candidates: [
      { source: 'BASE 隐患主表（hazardService 1833 行既有实现）', service: 'hazardService（按 isResolved/status 过滤）', note: '状态口径 statusToIsResolved 已存在' },
    ],
    status: 'READY',
    blocker: null,
  },
  trainingCompleted: {
    meaning: '本人已完成培训/周例会/三检次数',
    candidates: [
      { source: 'training_activity_records（001 已建，含 weekly_meeting/driver_three_check）', service: 'activityService（仅 create 导出；查询需新增 COUNT 按 submitter_employee_id）', note: '表在，查询函数缺' },
    ],
    status: 'READY',
    blocker: '需补 COUNT 查询（WP-D api.js 已具备 kind 映射），不涉及业务规则裁决',
  },
  pendingTodos: {
    meaning: '隐患整改到期 + 培训到期待办',
    candidates: [
      { source: '隐患整改到期：BASE 隐患表 calcExpiryStatus 已有', note: '口径可复用' },
      { source: '培训到期：无现成来源', note: '需业务定义"到期"规则' },
    ],
    status: 'PARTIAL',
    blocker: '培训到期规则未定义（不擅自定口径）',
  },
  profile: {
    meaning: '个人中心：人员/组织/角色/绑定',
    candidates: [
      { source: 'users + employee + wechat_user_bindings（001 已建）', service: 'authenticatedEmployeeResolver / currentEmployeeContext', note: '来源齐备' },
    ],
    status: 'READY',
    blocker: null,
  },
  myEducationStatus: {
    meaning: '三级教育完成状态',
    candidates: [
      { source: 'employee_induction_records（001 已建，一人一行 completed 快照）', service: '无专门查询导出，需新增 SELECT', note: '表在' },
    ],
    status: 'READY',
    blocker: '需补查询函数；注意与 r04_induction_records（035 草案审批流）职责区分',
  },
}

/** 降级分类常量（与 liveAdapter {available,data} 契约组合使用） */
const DEGRADE_REASONS = {
  REAL_ZERO: { available: true, zeroIsReal: true },
  UNAVAILABLE: { available: false, reason: 'SERVICE_UNAVAILABLE' },
  FORBIDDEN: { available: false, reason: 'PERMISSION_DENIED' },
  NOT_CONFIGURED: { available: false, reason: 'SOURCE_NOT_CONFIGURED' },
}

/**
 * 可替换数据源适配器：把"真实业务查询函数"包装成 T5 liveAdapter 探针契约。
 * 每个探针 provider 返回 { ok, count?, forbidden?, notConfigured? } 之一；包装器负责诚实降级。
 * 数据 shape 按 liveAdapter 聚合口径逐类对齐：patrol→data.total、hazard→data.open、training→data.completed。
 * 逐请求调用（无跨用户缓存）；count===0 保留为真实 0（REAL_ZERO），绝不转成 unavailable。
 */
function makeHomeServiceAdapter({ patrolProvider, hazardProvider, trainingProvider, profileProvider } = {}) {
  async function wrap(p, shapeKey) {
    if (typeof p !== 'function') return { available: false, reason: DEGRADE_REASONS.NOT_CONFIGURED.reason }
    try {
      const r = await p()
      if (r && r.notConfigured) return { available: false, reason: DEGRADE_REASONS.NOT_CONFIGURED.reason }
      if (r && r.forbidden) return { available: false, reason: DEGRADE_REASONS.FORBIDDEN.reason }
      if (r && typeof r.count === 'number') {
        const data = { total: r.count }
        if (shapeKey) data[shapeKey] = r.count // 对齐 liveAdapter 聚合字段口径
        return { available: true, data, zeroIsReal: r.count === 0 }
      }
      return { available: false, reason: DEGRADE_REASONS.UNAVAILABLE.reason }
    } catch (e) {
      return { available: false, reason: DEGRADE_REASONS.UNAVAILABLE.reason }
    }
  }
  return {
    async getPatrolCounts(range) { return wrap(patrolProvider, 'total') },
    async getHazardCounts(range) { return wrap(hazardProvider, 'open') },
    async getTrainingCounts(range) { return wrap(trainingProvider, 'completed') },
    async getProfile(range) { return wrap(profileProvider) },
  }
}

module.exports = { HOME_METRICS_MAPPING, DEGRADE_REASONS, makeHomeServiceAdapter }
