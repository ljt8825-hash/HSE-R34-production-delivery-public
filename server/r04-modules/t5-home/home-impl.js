/**
 * HSE-R04 T5 — buildHomeAggregate 实现（依据 home-dto.ts 契约；JS 便于无构建运行）
 */
const SOURCE = 'live'

async function buildHomeAggregate(adapter, userBrief, pendingTodos, now) {
  if (!adapter || typeof adapter.getPatrolCounts !== 'function'
      || typeof adapter.getHazardCounts !== 'function'
      || typeof adapter.getTrainingCounts !== 'function') {
    throw new Error('INVALID_ADAPTER')
  }
  const patrol = await adapter.getPatrolCounts({})
  const hazard = await adapter.getHazardCounts({})
  const training = await adapter.getTrainingCounts({})
  if (!patrol || !hazard || !training) throw new Error('ADAPTER_RETURNED_NULL')
  return {
    userBrief: { userId: userBrief.userId, displayName: userBrief.displayName, townshipName: userBrief.townshipName },
    todayStats: {
      patrolCount: patrol.total,
      hazardOpen: hazard.open,
      trainingCompleted: training.completed,
    },
    pendingTodos: {
      hazardRectifyDue: pendingTodos.hazardRectifyDue,
      trainingDue: pendingTodos.trainingDue,
    },
    fetchedAt: now,
    source: SOURCE,
  }
}

module.exports = { buildHomeAggregate }
