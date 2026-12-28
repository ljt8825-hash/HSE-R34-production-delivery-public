/**
 * HSE-R04 工作线 G：真实适配器接口 + unavailable 降级（新增，不改既有 home-impl.js）
 * 契约：adapter 方法返回 { available, data } 联合；不可用绝不伪造数字。
 */
'use strict'

/** 服务探针集合：每个探针返回 { available:boolean, data?:any }，或抛错视为不可用 */
function makeLiveAdapter(probes) {
  return {
    async getPatrolCounts(range) { return probe(probes.patrol, range) },
    async getHazardCounts(range) { return probe(probes.hazard, range) },
    async getTrainingCounts(range) { return probe(probes.training, range) },
  }
}

async function probe(p, range) {
  if (!p) return { available: false, reason: 'SERVICE_NOT_REGISTERED' }
  try {
    const r = await p(range)
    if (r && typeof r === 'object' && typeof r.available === 'boolean') return r
    // 探针直接返回数据的兼容形态：视为可用
    return { available: true, data: r }
  } catch (e) {
    return { available: false, reason: String((e && e.message) || e) }
  }
}

/**
 * 聚合 v2：per-module try/catch，单模块不可用 → 对应字段 null + moduleStatus 标记，
 * 其余模块真实数据照常返回（部分降级）；userBrief 逐请求隔离，无跨用户缓存。
 */
async function buildHomeAggregateV2(adapter, userBrief, pendingTodos, now) {
  if (!adapter || typeof adapter.getPatrolCounts !== 'function') throw new Error('INVALID_ADAPTER')
  const [patrol, hazard, training] = await Promise.all([
    adapter.getPatrolCounts({ user: userBrief.userId }),
    adapter.getHazardCounts({ user: userBrief.userId }),
    adapter.getTrainingCounts({ user: userBrief.userId }),
  ])
  return {
    userBrief: { userId: userBrief.userId, displayName: userBrief.displayName, townshipName: userBrief.townshipName },
    todayStats: {
      patrolCount: patrol.available ? Number(patrol.data && patrol.data.total) : null,
      hazardOpen: hazard.available ? Number(hazard.data && hazard.data.open) : null,
      trainingCompleted: training.available ? Number(training.data && training.data.completed) : null,
    },
    moduleStatus: {
      patrol: patrol.available ? 'ok' : 'unavailable',
      hazard: hazard.available ? 'ok' : 'unavailable',
      training: training.available ? 'ok' : 'unavailable',
    },
    unavailableReasons: [patrol, hazard, training]
      .map((r) => (r.available ? null : r.reason))
      .filter((v) => v !== null),
    pendingTodos: { hazardRectifyDue: pendingTodos.hazardRectifyDue, trainingDue: pendingTodos.trainingDue },
    fetchedAt: now,
    source: 'adapter',
  }
}

module.exports = { makeLiveAdapter, buildHomeAggregateV2, probe }
