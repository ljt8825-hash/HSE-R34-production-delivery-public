'use strict';

const {
  AGGREGATE_TYPES,
  OUTBOX_STATUS,
  OUTBOX_EVENT_TYPE,
  SYNC_STATUS,
  ContractError,
} = require('../constants/r03Contracts');

const VALID_AGGREGATE_TYPES = new Set(Object.values(AGGREGATE_TYPES));
const ACTIVE_OUTBOX_STATUSES = [
  OUTBOX_STATUS.PENDING,
  OUTBOX_STATUS.PROCESSING,
  OUTBOX_STATUS.RETRY_WAIT,
];

function toPositiveInteger(value) {
  if (typeof value === 'bigint') {
    return value > 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
  }
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/**
 * 在当前业务事务 client 内写入 Outbox（严禁使用 pool.query，保证业务与事件同生共死）。
 */
async function enqueueOutbox(
  client,
  { aggregateType, aggregateId, syncRevision, eventType = OUTBOX_EVENT_TYPE.UPSERT, payload = {} } = {}
) {
  const aggId = toPositiveInteger(aggregateId);
  const rev = toPositiveInteger(syncRevision);
  if (
    !client ||
    typeof client.query !== 'function' ||
    !VALID_AGGREGATE_TYPES.has(aggregateType) ||
    aggId === null ||
    rev === null ||
    (eventType !== OUTBOX_EVENT_TYPE.UPSERT && eventType !== OUTBOX_EVENT_TYPE.VOID)
  ) {
    throw new ContractError(400, 'INVALID_OUTBOX_EVENT', '非法的 Outbox 事件参数或缺少事务 client');
  }

  const payloadValue = payload && typeof payload === 'object' ? payload : {};
  const inserted = await client.query(
    `INSERT INTO public.pg_sync_outbox
       (aggregate_type, aggregate_id, sync_revision, event_type, payload)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT DO NOTHING
     RETURNING id, sync_revision`,
    [aggregateType, aggId, rev, eventType, JSON.stringify(payloadValue)]
  );

  if (inserted.rows && inserted.rows.length > 0) {
    const row = inserted.rows[0];
    return { enqueued: true, id: row.id, deduplicated: false };
  }

  const existing = await client.query(
    `SELECT id
       FROM public.pg_sync_outbox
      WHERE aggregate_type = $1
        AND aggregate_id = $2
        AND sync_revision = $3
        AND event_type = $4
        AND status IN ('pending', 'processing', 'retry_wait')
      ORDER BY id ASC
      LIMIT 1`,
    [aggregateType, aggId, rev, eventType]
  );
  const existingId = existing.rows && existing.rows[0] ? existing.rows[0].id : null;
  return { enqueued: false, id: existingId, deduplicated: true };
}

/**
 * 管理员重放死信：仅允许全部指定的 id 均处于 dead，任一不满足则整事务回滚。
 */
async function replayOutbox({ dbPool, ids, actorUserId }) {
  if (
    !dbPool ||
    typeof dbPool.connect !== 'function' ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > 100 ||
    ids.some((v) => toPositiveInteger(v) === null)
  ) {
    throw new ContractError(
      400,
      'OUTBOX_REPLAY_INVALID_STATE',
      '重放 ids 必须是长度 1~100 的正整数数组'
    );
  }

  const uniqueIds = [...new Set(ids.map((v) => String(toPositiveInteger(v))))];
  const auditUserId = toPositiveInteger(actorUserId) || 0;
  const client = await dbPool.connect();
  let actorUsername = 'admin';
  try {
    if (auditUserId > 0) {
      const userRes = await client.query('SELECT username FROM public.users WHERE id = $1', [auditUserId]);
      const uname = userRes && userRes.rows && userRes.rows[0] && userRes.rows[0].username;
      if (uname != null && String(uname).trim() !== '') {
        actorUsername = String(uname).trim();
      }
    }
  } catch (_) {
    // 查询用户名失败（含 mock 未实现该 SQL）不阻断重放，回退 'admin'
    actorUsername = 'admin';
  }

  try {
    await client.query('BEGIN');

    const found = await client.query(
      `SELECT id, status
         FROM public.pg_sync_outbox
        WHERE id = ANY($1::bigint[])
        FOR UPDATE`,
      [uniqueIds]
    );
    const rows = found.rows || [];
    const foundIds = new Set(rows.map((r) => String(r.id)));
    const allExistAndDead =
      rows.length === uniqueIds.length &&
      uniqueIds.every((id) => foundIds.has(String(id))) &&
      rows.every((r) => r.status === OUTBOX_STATUS.DEAD);

    if (!allExistAndDead) {
      throw new ContractError(
        400,
        'OUTBOX_REPLAY_INVALID_STATE',
        '仅允许重放全部存在且当前处于 dead 状态的 Outbox 事件'
      );
    }

    const updated = await client.query(
      `UPDATE public.pg_sync_outbox
          SET status = 'pending',
              attempts = 0,
              next_retry_at = now(),
              last_error = NULL,
              processed_at = NULL,
              locked_at = NULL,
              locked_by = NULL
        WHERE id = ANY($1::bigint[]) AND status = 'dead'`,
      [uniqueIds]
    );

    if (Number(updated.rowCount || 0) !== uniqueIds.length) {
      throw new ContractError(
        400,
        'OUTBOX_REPLAY_INVALID_STATE',
        '重放期间 Outbox 状态发生变化，已整体回滚'
      );
    }

    await client.query(
      `INSERT INTO public.sys_operation_log
         (user_id, username, action, module, description, detail)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        auditUserId,
        actorUsername,
        'outbox_replay',
        'outbox',
        `管理员重放 ${uniqueIds.length} 条死信 Outbox 事件`,
        JSON.stringify({ ids: uniqueIds.map(String), replayedCount: uniqueIds.length }),
      ]
    );

    await client.query('COMMIT');
    return { replayed: updated.rowCount };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // 忽略回滚异常，保留原始业务错误
    }
    throw err;
  } finally {
    client.release();
  }
}

async function getOutboxStats({ dbPool }) {
  const outboxByStatus = {
    [OUTBOX_STATUS.PENDING]: 0,
    [OUTBOX_STATUS.PROCESSING]: 0,
    [OUTBOX_STATUS.RETRY_WAIT]: 0,
    [OUTBOX_STATUS.DONE]: 0,
    [OUTBOX_STATUS.DEAD]: 0,
  };
  const mapByStatus = {
    [SYNC_STATUS.PENDING]: 0,
    [SYNC_STATUS.SYNCED]: 0,
    [SYNC_STATUS.ERROR]: 0,
    [SYNC_STATUS.MANUAL_REVIEW]: 0,
  };

  const outboxCounts = await dbPool.query(
    `SELECT status, COUNT(*)::int AS count
       FROM public.pg_sync_outbox
      GROUP BY status`
  );
  for (const row of outboxCounts.rows || []) {
    outboxByStatus[row.status] = Number(row.count) || 0;
  }

  const mapCounts = await dbPool.query(
    `SELECT sync_status, COUNT(*)::int AS count
       FROM public.external_record_map
      GROUP BY sync_status`
  );
  for (const row of mapCounts.rows || []) {
    mapByStatus[row.sync_status] = Number(row.count) || 0;
  }

  const oldest = await dbPool.query(
    `SELECT COALESCE(EXTRACT(EPOCH FROM (now() - MIN(created_at))), 0)::float8 AS oldest_pending_age_seconds
       FROM public.pg_sync_outbox
      WHERE status IN ('pending', 'retry_wait')`
  );
  const rawAge = Number(oldest.rows && oldest.rows[0] ? oldest.rows[0].oldest_pending_age_seconds : 0);
  const oldestPendingAgeSeconds = Number.isFinite(rawAge) ? Math.max(0, Math.floor(rawAge)) : 0;

  return { outboxByStatus, mapByStatus, oldestPendingAgeSeconds };
}

module.exports = {
  enqueueOutbox,
  replayOutbox,
  getOutboxStats,
  ACTIVE_OUTBOX_STATUSES,
};
