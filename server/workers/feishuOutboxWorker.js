'use strict';

/**
 * 飞书 Outbox 同步 Worker（PG → 飞书只读副本，单向同步，绝不删除飞书记录）。
 *
 * 目标路由安全契约：
 * - 飞书目标表只能来自服务端受控配置：Worker 选项 `targetMap`、环境变量
 *   `FEISHU_OUTBOX_TARGET_MAP`（JSON 对象），或运维显式配置的 `FEISHU_TARGET_RESOLVER_MODULE` /
 *   代码注入的自定义 `targetResolver`。
 * - 默认受控解析器 `defaultTargetResolver` 绝不读取 event.payload.target / feishuTableId /
 *   searchValue / fields 作为目标表或幂等键来源；payload 仅作追踪快照参考。
 * - 所有目标 (appToken, tableId) 均强制经过 assertFeishuTargetAllowed（生产表黑名单 +
 *   test/prod 环境互斥 + allowedTargets 显式白名单）。
 */

const crypto = require('crypto');
const {
  AGGREGATE_TABLE_MAP,
  OUTBOX_STATUS,
  OUTBOX_EVENT_TYPE,
  SYNC_STATUS,
  ContractError,
} = require('../constants/r03Contracts');
const {
  FeishuSyncError,
  sanitizeErrorMessage,
  assertFeishuTargetAllowed,
} = require('../services/feishuSyncClient');

const OUTBOX_DONE_SQL = `UPDATE public.pg_sync_outbox
   SET status = 'done',
       processed_at = now(),
       last_error = NULL,
       locked_at = NULL,
       locked_by = NULL
 WHERE id = $1 AND status = 'processing' AND locked_by = $2`;

const OUTBOX_DEAD_SQL = `UPDATE public.pg_sync_outbox
   SET status = 'dead',
       last_error = $2,
       processed_at = now(),
       locked_at = NULL,
       locked_by = NULL
 WHERE id = $1 AND status = 'processing' AND locked_by = $3`;

const OUTBOX_RETRY_SQL = `UPDATE public.pg_sync_outbox
   SET status = 'retry_wait',
       next_retry_at = now() + ($2::bigint * interval '1 millisecond'),
       last_error = $3,
       locked_at = NULL,
       locked_by = NULL
 WHERE id = $1 AND status = 'processing' AND locked_by = $4`;

const MAP_UPSERT_SQL = `INSERT INTO public.external_record_map
   (biz_type, pg_table, pg_id, feishu_app_token, feishu_table_id,
    feishu_record_id, last_synced_sync_revision, sync_hash, sync_status, last_error, updated_at)
 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
 ON CONFLICT (biz_type, pg_table, pg_id, feishu_app_token, feishu_table_id)
 DO UPDATE SET
   feishu_record_id = EXCLUDED.feishu_record_id,
   last_synced_sync_revision = EXCLUDED.last_synced_sync_revision,
   sync_hash = EXCLUDED.sync_hash,
   sync_status = EXCLUDED.sync_status,
   last_error = EXCLUDED.last_error,
   updated_at = now()`;

const OUTBOX_CONFIG_RETRY_SQL = `UPDATE public.pg_sync_outbox
   SET status = 'retry_wait',
       next_retry_at = now() + ($2::bigint * interval '1 millisecond'),
       last_error = $3,
       attempts = GREATEST(attempts - 1, 0),
       locked_at = NULL,
       locked_by = NULL
 WHERE id = $1 AND status = 'processing' AND locked_by = $4`;

const NON_RETRYABLE_CODES = new Set([
  'PROD_TARGET_FORBIDDEN',
  'TEST_TARGET_FORBIDDEN',
  'TARGET_NOT_ALLOWED',
  'INVALID_FEISHU_TARGET',
  'INVALID_SYNC_ENV',
  'MISSING_SEARCH_VALUE',
]);

const MISSING_TARGET_CODES = new Set(['FEISHU_TARGET_NOT_CONFIGURED', 'MISSING_FEISHU_TARGET']);
const DEFAULT_CONFIG_RETRY_DELAY_MS = 30000;

function parsePayload(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function computeSyncHash(fields) {
  return crypto.createHash('sha256').update(JSON.stringify(fields || {})).digest('hex');
}

function isRecordNotFoundError(err) {
  if (!err) return false;
  const status = Number(err.httpStatus || err.status || 0);
  return status === 404 || Number(err.code) === 1254043;
}

function isRetryableError(err) {
  if (err instanceof ContractError) return false;
  if (err && NON_RETRYABLE_CODES.has(err.code)) return false;
  if (err instanceof FeishuSyncError) return err.retryable !== false;
  const status = Number(err && (err.httpStatus || err.status));
  if (Number.isFinite(status) && status > 0) {
    return !(status >= 400 && status < 500 && status !== 429);
  }
  // 未知网络错误 / ETIMEDOUT / ECONNRESET 默认可重试
  return true;
}

function extractRecordId(item) {
  if (!item || typeof item !== 'object') return null;
  const id = item.record_id || item.recordId;
  return id != null && String(id).trim() ? String(id) : null;
}

function reviewStatusLabel(value) {
  return { pending: '待审核', approved: '已通过', rejected: '未通过' }[value] || value || undefined;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parseTargetMapEnv(raw) {
  if (raw == null || String(raw).trim() === '') {
    return { targetMap: null, error: null };
  }
  try {
    const parsed = JSON.parse(String(raw));
    if (!isPlainObject(parsed)) {
      return { targetMap: null, error: 'FEISHU_OUTBOX_TARGET_MAP 必须是 JSON 对象' };
    }
    return { targetMap: parsed, error: null };
  } catch (err) {
    return { targetMap: null, error: `FEISHU_OUTBOX_TARGET_MAP JSON 解析失败: ${err.name || 'SyntaxError'}` };
  }
}

function isMissingTargetConfigError(err) {
  return Boolean(err && MISSING_TARGET_CODES.has(err.code));
}

function lastErrorIndicatesMissingTarget(row) {
  const lastErr = String((row && row.last_error) || '');
  return lastErr.includes('FEISHU_TARGET_NOT_CONFIGURED') || lastErr.includes('MISSING_FEISHU_TARGET');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateField(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const m = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  return value;
}

function mapEntryCandidates(event, aggregateRow) {
  const aggType = String((event && event.aggregate_type) || '');
  if (aggType === 'activity') {
    const pgKind =
      aggregateRow && aggregateRow.activity_kind != null
        ? String(aggregateRow.activity_kind).trim()
        : '';
    const fallbackKind = pgKind || (aggregateRow ? '' : String(parsePayload(event && event.payload).activityKind || '').trim());
    const keys = [];
    if (fallbackKind) keys.push(`activity:${fallbackKind}`);
    keys.push('activity');
    return keys;
  }
  if (aggType === 'induction_ledger') {
    return ['induction_ledger', 'induction'];
  }
  return aggType ? [aggType] : [];
}

function resolveSearchValueFromRow(aggregateRow, event, searchField, fieldMapping) {
  const mappedPgCol =
    fieldMapping && typeof fieldMapping[searchField] === 'string' ? fieldMapping[searchField] : null;
  if (mappedPgCol && aggregateRow[mappedPgCol] !== undefined && aggregateRow[mappedPgCol] !== null && String(aggregateRow[mappedPgCol]) !== '') {
    return String(aggregateRow[mappedPgCol]);
  }

  const defaultKey = `PG:${aggregateRow.biz_uuid || `${event.aggregate_type}:${event.aggregate_id}`}`;
  if (searchField === '员工工号') {
    if (aggregateRow.employee_code_snapshot != null && String(aggregateRow.employee_code_snapshot) !== '') {
      return String(aggregateRow.employee_code_snapshot);
    }
    return defaultKey;
  }
  if (searchField === '幂等键') {
    return defaultKey;
  }

  const aliasColumns = {
    记录编号: 'record_no',
    批次号: 'batch_no',
  };
  const pgCol = aliasColumns[searchField] || searchField;
  if (aggregateRow[pgCol] !== undefined && aggregateRow[pgCol] !== null && String(aggregateRow[pgCol]) !== '') {
    return String(aggregateRow[pgCol]);
  }
  return defaultKey;
}

function buildDefaultFieldsFromRow(aggregateRow, event, searchField, fieldMapping, searchValue) {
  const fields = {};
  if (isPlainObject(fieldMapping) && Object.keys(fieldMapping).length > 0) {
    for (const [feishuField, pgCol] of Object.entries(fieldMapping)) {
      if (typeof pgCol !== 'string' || !pgCol) continue;
      const rawVal = aggregateRow[pgCol];
      if (rawVal === undefined || rawVal === null) continue;
      fields[feishuField] =
        rawVal instanceof Date || (pgCol.endsWith('_date') || pgCol.endsWith('_at'))
          ? formatDateField(rawVal)
          : rawVal;
    }
  } else {
    if (aggregateRow.record_no != null) fields.记录编号 = aggregateRow.record_no;
    if (aggregateRow.batch_no != null) fields.批次号 = aggregateRow.batch_no;
    if (aggregateRow.town != null) fields.所属乡镇 = aggregateRow.town;
    if (aggregateRow.month != null) fields.所属月份 = String(aggregateRow.month).trim();
    if (aggregateRow.submitter_name != null) fields.提交人姓名 = aggregateRow.submitter_name;
    if (aggregateRow.submitter_dept != null) fields.提交部门 = aggregateRow.submitter_dept;
    if (aggregateRow.review_status != null) fields.审核状态 = reviewStatusLabel(aggregateRow.review_status);
    const isVoided =
      aggregateRow.record_status === 'voided' || event.event_type === OUTBOX_EVENT_TYPE.VOID;
    fields.记录状态 = isVoided ? '已作废' : '有效';

    if (aggregateRow.activity_kind != null) {
      fields.活动类别 = aggregateRow.activity_kind;
      fields.activity_kind = aggregateRow.activity_kind;
    }
    if (aggregateRow.train_date != null) {
      fields.培训日期 = formatDateField(aggregateRow.train_date);
      fields.train_date = formatDateField(aggregateRow.train_date);
    }
    if (aggregateRow.week_start != null) fields.周开始日期 = formatDateField(aggregateRow.week_start);
    if (aggregateRow.week_end != null) fields.周结束日期 = formatDateField(aggregateRow.week_end);
    if (aggregateRow.training_category != null) fields.培训类别 = aggregateRow.training_category;
    if (aggregateRow.subject_code_snapshot != null) fields.受训人工号 = aggregateRow.subject_code_snapshot;
    if (aggregateRow.subject_name_snapshot != null) fields.受训人姓名 = aggregateRow.subject_name_snapshot;
    if (aggregateRow.employee_code_snapshot != null) fields.员工工号 = String(aggregateRow.employee_code_snapshot);
    if (aggregateRow.employee_name_snapshot != null) fields.员工姓名 = aggregateRow.employee_name_snapshot;
    if (aggregateRow.completion_method_label != null) fields.完成方式 = aggregateRow.completion_method_label;
    if (aggregateRow.completed_date != null) fields.完成日期 = formatDateField(aggregateRow.completed_date);
  }

  fields[searchField] = searchValue;
  return fields;
}

/**
 * 默认受控目标解析器：只从服务端受控 targetMap（或环境变量 FEISHU_OUTBOX_TARGET_MAP）查找目标表。
 * - activity 优先按 PG aggregateRow.activity_kind 查 'activity:<kind>'，再回退 'activity'；
 * - patrol / hazard 查同名 key；induction_ledger 查 'induction_ledger' 或别名 'induction'；
 * - 未命中抛 FEISHU_TARGET_NOT_CONFIGURED（Worker 单独走 retry_wait 非死信退避）；
 * - 绝不信任 event.payload.target / feishuTableId / searchValue / fields。
 */
async function defaultTargetResolver({ event, aggregateRow, targetMap }) {
  if (!aggregateRow || typeof aggregateRow !== 'object') {
    throw new FeishuSyncError(
      `AGGREGATE_ROW_NOT_FOUND: PG 业务记录不存在 (aggregateType=${event && event.aggregate_type}, aggregateId=${event && event.aggregate_id})`,
      { retryable: true, code: 'AGGREGATE_ROW_NOT_FOUND' }
    );
  }

  let map = targetMap;
  if (!isPlainObject(map)) {
    const parsed = parseTargetMapEnv(process.env.FEISHU_OUTBOX_TARGET_MAP);
    map = parsed.targetMap || {};
  }

  const candidates = mapEntryCandidates(event, aggregateRow);
  const hitKey = candidates.find((key) => isPlainObject(map[key]));
  if (!hitKey) {
    throw new FeishuSyncError(
      `缺少受控飞书目标表映射（查找键: ${candidates.join(', ') || event.aggregate_type}）`,
      { retryable: false, code: 'FEISHU_TARGET_NOT_CONFIGURED' }
    );
  }

  const entry = map[hitKey];
  const appToken = typeof entry.appToken === 'string' ? entry.appToken.trim() : '';
  const tableId = typeof entry.tableId === 'string' ? entry.tableId.trim() : '';
  if (!appToken || !tableId) {
    throw new FeishuSyncError(`受控目标映射项 ${hitKey} 缺少有效 appToken/tableId`, {
      retryable: false,
      code: 'INVALID_FEISHU_TARGET',
    });
  }

  const searchField =
    typeof entry.searchField === 'string' && entry.searchField.trim()
      ? entry.searchField.trim()
      : event.aggregate_type === 'induction_ledger'
        ? '员工工号'
        : '幂等键';
  const searchValue = resolveSearchValueFromRow(aggregateRow, event, searchField, entry.fieldMapping);
  if (!searchValue) {
    throw new FeishuSyncError('无法从 PG 业务行生成飞书幂等键 searchValue', {
      retryable: false,
      code: 'MISSING_SEARCH_VALUE',
    });
  }

  const fields = buildDefaultFieldsFromRow(
    aggregateRow,
    event,
    searchField,
    entry.fieldMapping,
    searchValue
  );
  const voidRecord = event.event_type === OUTBOX_EVENT_TYPE.VOID;

  return {
    appToken,
    tableId,
    searchField,
    searchValue: String(searchValue),
    fields,
    voidRecord,
    voidFields: { 记录状态: '已作废' },
  };
}

/**
 * 创建飞书 Outbox Worker 实例。纯工厂：不启动定时器、不连库、不发请求。
 */
function createFeishuOutboxWorker(options = {}) {
  const {
    dbPool,
    feishuClient,
    workerId = `worker-${process.pid}-${crypto.randomUUID().slice(0, 8)}`,
    leaseMs = 5 * 60 * 1000,
    batchSize = 20,
    maxAttempts = 20,
    baseBackoffMs = 5000,
    maxBackoffMs = 30 * 60 * 1000,
    jitterMs = 5000,
    random = Math.random,
    envMode = 'test',
    allowedTargets = [],
    targetMap: targetMapOption,
    targetResolver: targetResolverOption,
    requireAggregateRow: requireAggregateRowOption,
    aggregateLoader,
    configRetryDelayMs: configRetryDelayMsOption,
    hooks = {},
  } = options;

  const hasCustomTargetResolver = typeof targetResolverOption === 'function';
  const targetResolver = hasCustomTargetResolver ? targetResolverOption : defaultTargetResolver;
  const requireAggregateRow =
    requireAggregateRowOption !== undefined
      ? Boolean(requireAggregateRowOption)
      : !hasCustomTargetResolver;
  const configRetryDelayMs =
    Number.isFinite(Number(configRetryDelayMsOption)) && Number(configRetryDelayMsOption) > 0
      ? Math.round(Number(configRetryDelayMsOption))
      : DEFAULT_CONFIG_RETRY_DELAY_MS;

  let resolvedTargetMap = {};
  if (targetMapOption !== undefined && targetMapOption !== null) {
    if (!isPlainObject(targetMapOption)) {
      throw new TypeError('createFeishuOutboxWorker: targetMap 必须是普通对象');
    }
    resolvedTargetMap = targetMapOption;
  } else {
    const envMap = parseTargetMapEnv(process.env.FEISHU_OUTBOX_TARGET_MAP);
    resolvedTargetMap = envMap.targetMap || {};
  }

  if (!dbPool || typeof dbPool.connect !== 'function' || typeof dbPool.query !== 'function') {
    throw new TypeError('createFeishuOutboxWorker: dbPool 必须提供 connect() 与 query()');
  }
  if (
    !feishuClient ||
    typeof feishuClient.searchRecords !== 'function' ||
    typeof feishuClient.createRecord !== 'function' ||
    typeof feishuClient.updateRecord !== 'function'
  ) {
    throw new TypeError('createFeishuOutboxWorker: feishuClient 必须提供 searchRecords/createRecord/updateRecord');
  }

  async function loadAggregateRow(row, db) {
    const tableName = AGGREGATE_TABLE_MAP[row.aggregate_type];
    if (!tableName) return null;
    // induction_ledger 主键为 employee_id，其余三张业务表主键为 id
    const pkColumn = row.aggregate_type === 'induction_ledger' ? 'employee_id' : 'id';
    if (typeof aggregateLoader === 'function') {
      const loaded = await aggregateLoader({
        event: row,
        aggregateType: row.aggregate_type,
        aggregateId: row.aggregate_id,
        tableName,
        pkColumn,
        db,
      });
      return loaded || null;
    }
    try {
      const res = await db.query(`SELECT * FROM public.${tableName} WHERE ${pkColumn} = $1`, [
        row.aggregate_id,
      ]);
      return (res.rows && res.rows[0]) || null;
    } catch (err) {
      // DB 异常绝不吞掉返回 null（防止拿空字段覆盖远端）；
      // 仅在显式自定义 targetResolver 且不要求业务行的兼容模式下，目标业务表本身不存在(42P01)/主键列缺失(42703)
      // 才返回 null 交由自定义 resolver 自行处理；连接/超时/权限等任何运行时 DB 异常一律抛出重试。
      if (!requireAggregateRow && err && (err.code === '42P01' || err.code === '42703')) {
        return null;
      }
      throw err;
    }
  }

  async function claimBatch() {
    const client = await dbPool.connect();
    let inTx = false;
    try {
      await client.query('BEGIN');
      inTx = true;

      const selected = await client.query(
        `SELECT id, status AS prev_status
           FROM public.pg_sync_outbox
          WHERE (status IN ('pending', 'retry_wait') AND next_retry_at <= now())
             OR (status = 'processing' AND (locked_at IS NULL OR locked_at < now() - ($1::bigint * interval '1 millisecond')))
          ORDER BY next_retry_at ASC, id ASC
          LIMIT $2
          FOR UPDATE SKIP LOCKED`,
        [leaseMs, batchSize]
      );

      const candidates = selected.rows || [];
      if (candidates.length === 0) {
        await client.query('COMMIT');
        inTx = false;
        return [];
      }

      const ids = candidates.map((r) => String(r.id));
      const prevStatuses = candidates.map((r) => String(r.prev_status));

      await client.query(
        `UPDATE public.pg_sync_outbox AS o
            SET status = 'processing',
                locked_at = now(),
                locked_by = $1,
                attempts = o.attempts + 1,
                reclaim_count = o.reclaim_count
                  + CASE WHEN v.prev_status = 'processing' THEN 1 ELSE 0 END
           FROM unnest($2::bigint[], $3::text[]) AS v(id, prev_status)
          WHERE o.id = v.id`,
        [workerId, ids, prevStatuses]
      );

      const full = await client.query(
        `SELECT * FROM public.pg_sync_outbox
          WHERE id = ANY($1::bigint[])
          ORDER BY id ASC`,
        [ids]
      );

      await client.query('COMMIT');
      inTx = false;
      return full.rows || [];
    } catch (err) {
      if (inTx) {
        try {
          await client.query('ROLLBACK');
        } catch (_) {
          // 保留原始错误
        }
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function writeOutboxDeadAudit(db, row, safeReason, action = 'outbox_dead') {
    await db.query(
      `INSERT INTO public.sys_operation_log
         (user_id, username, action, module, description, detail)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        0,
        'system-worker',
        action,
        'outbox',
        `Outbox 事件 #${row.id} 进入死信：${safeReason.slice(0, 300)}`,
        JSON.stringify({
          outboxId: String(row.id),
          aggregateType: row.aggregate_type,
          aggregateId: String(row.aggregate_id),
          syncRevision: Number(row.sync_revision),
          attempts: Number(row.attempts || 0),
          error: safeReason,
        }),
      ]
    );
  }

  /**
   * 将当前 worker 持有的 processing 事件标为 dead（带 locked_by 租约守卫）。
   * 返回 true 表示成功落 dead，false 表示租约已丢失。
   */
  async function markDead(row, reason, { client = null, context = {} } = {}) {
    const db = client || dbPool;
    const safeReason = sanitizeErrorMessage(reason || '未知错误') || '未知错误';
    const updated = await db.query(OUTBOX_DEAD_SQL, [row.id, safeReason, workerId]);
    if (Number(updated.rowCount || 0) === 0) return false;

    // 映射行状态更新与审计尽力写入，不反向推翻已成功落库的 outbox dead 状态
    try {
      if (context.mapRow && context.mapRow.id != null) {
        await db.query(
          `UPDATE public.external_record_map
              SET sync_status = $2, last_error = $3, updated_at = now()
            WHERE id = $1`,
          [context.mapRow.id, SYNC_STATUS.ERROR, safeReason]
        );
      } else if (context.appToken && context.tableId) {
        await db.query(
          `UPDATE public.external_record_map
              SET sync_status = $6, last_error = $7, updated_at = now()
            WHERE biz_type = $1 AND pg_table = $2 AND pg_id = $3
              AND feishu_app_token = $4 AND feishu_table_id = $5`,
          [
            row.aggregate_type,
            AGGREGATE_TABLE_MAP[row.aggregate_type],
            row.aggregate_id,
            context.appToken,
            context.tableId,
            SYNC_STATUS.ERROR,
            safeReason,
          ]
        );
      }
    } catch (_) {
      // outbox 已落 dead，map 状态可后续对账补齐
    }

    try {
      await writeOutboxDeadAudit(db, row, safeReason);
    } catch (_) {
      // 审计写入失败不影响 outbox dead 终态
    }

    return true;
  }

  async function upsertMapDone(client, values) {
    await client.query(MAP_UPSERT_SQL, values);
  }

  async function persistSuccessTransaction(client, mapValues, row) {
    await client.query('BEGIN');
    try {
      await upsertMapDone(client, mapValues);
      const doneRes = await client.query(OUTBOX_DONE_SQL, [row.id, workerId]);
      if (Number(doneRes.rowCount || 0) === 0) {
        // 租约已被其他 worker 回收：回滚 map 更新，防止双写状态不一致
        await client.query('ROLLBACK');
        return false;
      }
      await client.query('COMMIT');
      return true;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {
        // 忽略二次异常
      }
      throw err;
    }
  }

  async function handleRemoteRecordMissing(client, row, mapRow, err) {
    const safeReason = sanitizeErrorMessage(
      (err && (err.safeMessage || err.message)) || '飞书记录已被删除(404)'
    );
    await client.query('BEGIN');
    try {
      await client.query(
        `UPDATE public.external_record_map
            SET sync_status = $2, last_error = $3, updated_at = now()
          WHERE id = $1`,
        [mapRow.id, SYNC_STATUS.MANUAL_REVIEW, safeReason]
      );
      const deadRes = await client.query(OUTBOX_DEAD_SQL, [row.id, safeReason, workerId]);
      if (Number(deadRes.rowCount || 0) === 0) {
        await client.query('ROLLBACK');
        return 'lease_lost';
      }
      await client.query('COMMIT');
    } catch (txErr) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {
        // 忽略
      }
      throw txErr;
    }

    try {
      await writeOutboxDeadAudit(client, row, `远端飞书记录不存在(404)，需人工核查，禁止自动重建：${safeReason}`);
    } catch (_) {
      // 审计失败不改变已提交状态
    }
    return 'dead';
  }

  async function handleFailure(row, err, context) {
    const rawMsg =
      sanitizeErrorMessage((err && (err.safeMessage || err.message)) || String(err)) || '未知同步错误';
    const safeMsg =
      err && err.code === 'FEISHU_TARGET_NOT_CONFIGURED' && !rawMsg.includes('FEISHU_TARGET_NOT_CONFIGURED')
        ? `[FEISHU_TARGET_NOT_CONFIGURED] aggregateType=${row.aggregate_type}: ${rawMsg}`
        : rawMsg;

    // 缺受控目标映射：配置问题绝不进 dead，也不受 maxAttempts 限制；
    // 按 configRetryDelayMs 退避 retry_wait 并把 attempts 回退 1（不累积），首次进入写一次审计与明确告警。
    if (isMissingTargetConfigError(err)) {
      const wasMissingBefore = lastErrorIndicatesMissingTarget(row);
      const reason = safeMsg.includes('FEISHU_TARGET_NOT_CONFIGURED')
        ? safeMsg
        : `[FEISHU_TARGET_NOT_CONFIGURED] ${safeMsg}`;
      const updated = await context.db.query(OUTBOX_CONFIG_RETRY_SQL, [
        row.id,
        configRetryDelayMs,
        reason,
        workerId,
      ]);
      if (Number(updated.rowCount || 0) === 0) return 'lease_lost';

      console.error('[FeishuOutboxWorker] 告警：Outbox 缺少飞书目标映射（已进入待配置重试而非死信）', {
        outboxId: String(row.id),
        aggregateType: row.aggregate_type,
        aggregateId: String(row.aggregate_id),
        retryAfterMs: configRetryDelayMs,
        error: reason,
      });

      if (!wasMissingBefore) {
        try {
          await context.db.query(
            `INSERT INTO public.sys_operation_log
               (user_id, username, action, module, description, detail)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
            [
              0,
              'system-worker',
              'outbox_target_missing',
              'outbox',
              `Outbox 事件 #${row.id} 缺少受控飞书目标表映射，进入待配置退避重试（非死信）：${reason.slice(0, 200)}`,
              JSON.stringify({
                outboxId: String(row.id),
                aggregateType: row.aggregate_type,
                aggregateId: String(row.aggregate_id),
                syncRevision: Number(row.sync_revision),
                attempts: Number(row.attempts || 0),
                configRetryDelayMs,
                error: reason,
              }),
            ]
          );
        } catch (auditErr) {
          console.error(
            `[FeishuOutboxWorker] outbox_target_missing 审计写入失败（不影响 retry_wait 状态）: ${sanitizeErrorMessage(auditErr && auditErr.message)}`
          );
        }
      }
      return 'retry_wait';
    }

    const retryable = isRetryableError(err);

    // 死信规则：
    // 1) 不可重试错误（4xx 非 429 / 配置与白名单拒绝 / ContractError）首次即 dead；
    // 2) 可重试错误达到 maxAttempts 后 dead；若反复崩溃回收导致领取时 attempts > maxAttempts 也会 dead，
    //    保证任何路径都不会无限重试或无限回收循环。
    if (!retryable || Number(row.attempts || 0) >= maxAttempts) {
      const reason =
        retryable && Number(row.attempts || 0) >= maxAttempts
          ? `超过最大自动尝试次数(${maxAttempts})：${safeMsg}`
          : safeMsg;
      const ok = await markDead(row, reason, { client: context.db, context });
      return ok ? 'dead' : 'lease_lost';
    }

    const attempt = Number(row.attempts || 1);
    const delayMs =
      Math.min(baseBackoffMs * Math.pow(2, Math.max(0, attempt - 1)), maxBackoffMs) +
      Math.floor(random() * (jitterMs || 0));

    const updated = await context.db.query(OUTBOX_RETRY_SQL, [
      row.id,
      Math.round(delayMs),
      safeMsg,
      workerId,
    ]);
    if (Number(updated.rowCount || 0) === 0) return 'lease_lost';
    return 'retry_wait';
  }

  async function processEvent(row) {
    // 纯缺目标映射退避中的事件永不因 attempts 超限预检进入 dead
    if (Number(row.attempts || 0) > maxAttempts && !lastErrorIndicatesMissingTarget(row)) {
      try {
        const ok = await markDead(row, `超过最大自动尝试次数(${maxAttempts})`);
        return ok ? 'dead' : 'lease_lost';
      } catch (_) {
        return 'lease_lost';
      }
    }

    const lockClient = await dbPool.connect();
    const lockKey = `sync:${row.aggregate_type}:${row.aggregate_id}`;
    let lockAcquired = false;
    const failureContext = { db: lockClient, mapRow: null, appToken: null, tableId: null };

    try {
      await lockClient.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [lockKey]);
      lockAcquired = true;

      const aggregateRow = await loadAggregateRow(row, lockClient);
      if (!aggregateRow && requireAggregateRow) {
        throw new FeishuSyncError(
          `AGGREGATE_ROW_NOT_FOUND: PG 业务记录不存在，拒绝拿空行同步飞书 (aggregateType=${row.aggregate_type}, aggregateId=${row.aggregate_id})`,
          { retryable: true, code: 'AGGREGATE_ROW_NOT_FOUND' }
        );
      }
      const target = await targetResolver({
        event: row,
        aggregateRow,
        targetMap: resolvedTargetMap,
        db: lockClient,
      });
      if (!target || typeof target !== 'object') {
        throw new FeishuSyncError('targetResolver 未返回有效目标配置', {
          retryable: false,
          code: 'INVALID_FEISHU_TARGET',
        });
      }

      const appToken = target.appToken;
      const tableId = target.tableId;
      assertFeishuTargetAllowed({ appToken, tableId, envMode, allowedTargets });
      failureContext.appToken = appToken;
      failureContext.tableId = tableId;

      const searchField = target.searchField || '幂等键';
      const baseFields =
        target.fields && typeof target.fields === 'object' && !Array.isArray(target.fields)
          ? target.fields
          : {};
      const fields = { ...baseFields };
      const voidRecord = Boolean(
        target.voidRecord || row.event_type === OUTBOX_EVENT_TYPE.VOID
      );
      if (voidRecord) {
        if (target.voidFields && typeof target.voidFields === 'object') {
          Object.assign(fields, target.voidFields);
        } else if (fields['记录状态'] === undefined) {
          fields['记录状态'] = '已作废';
        }
      }

      const syncHash =
        target.syncHash != null && String(target.syncHash) !== ''
          ? String(target.syncHash)
          : computeSyncHash(fields);
      const pgTable = AGGREGATE_TABLE_MAP[row.aggregate_type];
      const eventRevision = Number(row.sync_revision) || 1;
      const pgRev =
        aggregateRow && aggregateRow.sync_revision !== undefined && aggregateRow.sync_revision !== null
          ? Number(aggregateRow.sync_revision)
          : null;
      // 版本防倒退：PG 当前行 sync_revision 优先于滞后事件 revision，落库与比对均以 PG 最新版本为准
      const syncRevision =
        pgRev !== null && Number.isFinite(pgRev) && pgRev > 0 ? pgRev : eventRevision;

      const mapRes = await lockClient.query(
        `SELECT * FROM public.external_record_map
          WHERE biz_type = $1 AND pg_table = $2 AND pg_id = $3
            AND feishu_app_token = $4 AND feishu_table_id = $5`,
        [row.aggregate_type, pgTable, row.aggregate_id, appToken, tableId]
      );
      const mapRow = (mapRes.rows && mapRes.rows[0]) || null;
      failureContext.mapRow = mapRow;

      // forceSync 只接受服务端 targetResolver 显式返回值，忽略 event.payload.forceSync
      const forceSync = Boolean(target.forceSync);

      // 幂等短路：同版本已同步且内容哈希未变 -> 只把当前事件标 done
      if (
        !forceSync &&
        mapRow &&
        mapRow.feishu_record_id &&
        Number(mapRow.last_synced_sync_revision) >= syncRevision &&
        mapRow.sync_hash === syncHash &&
        mapRow.sync_status === SYNC_STATUS.SYNCED
      ) {
        const doneRes = await lockClient.query(OUTBOX_DONE_SQL, [row.id, workerId]);
        return Number(doneRes.rowCount || 0) > 0 ? 'skipped_duplicate' : 'lease_lost';
      }

      // 已有远端 record_id：直接 update，不盲目 create
      if (mapRow && mapRow.feishu_record_id) {
        try {
          await feishuClient.updateRecord({
            appToken,
            tableId,
            recordId: mapRow.feishu_record_id,
            fields,
          });
        } catch (err) {
          if (isRecordNotFoundError(err)) {
            // 飞书行被人工删除：map 标 manual_review + outbox dead，绝不自动重建
            return await handleRemoteRecordMissing(lockClient, row, mapRow, err);
          }
          throw err;
        }

        const committed = await persistSuccessTransaction(
          lockClient,
          [
            row.aggregate_type,
            pgTable,
            row.aggregate_id,
            appToken,
            tableId,
            mapRow.feishu_record_id,
            Math.max(syncRevision, Number(mapRow.last_synced_sync_revision) || 0),
            syncHash,
            SYNC_STATUS.SYNCED,
            null,
          ],
          row
        );
        return committed ? 'done' : 'lease_lost';
      }

      // 无 feishu_record_id：Search-Before-Create（fail-closed）
      const searchValue =
        target.searchValue !== undefined && target.searchValue !== null
          ? target.searchValue
          : fields[searchField];
      if (!searchField || searchValue === undefined || searchValue === null || String(searchValue) === '') {
        throw new FeishuSyncError('缺少飞书搜索幂等键 searchField/searchValue', {
          retryable: false,
          code: 'MISSING_SEARCH_VALUE',
        });
      }

      const searchRes = await feishuClient.searchRecords({
        appToken,
        tableId,
        fieldName: searchField,
        value: searchValue,
      });

      // fail-closed：search 抛错或返回结构不含合法 items 数组时绝不进入 create
      let items = null;
      if (searchRes && typeof searchRes === 'object') {
        if (Array.isArray(searchRes.items)) items = searchRes.items;
        else if (searchRes.data && Array.isArray(searchRes.data.items)) items = searchRes.data.items;
      }
      if (!items) {
        throw new FeishuSyncError('飞书 search 返回结构异常（缺少 items 数组），拒绝盲目 create', {
          retryable: true,
          code: 'INVALID_SEARCH_RESPONSE',
        });
      }

      if (items.length > 1) {
        const recordId = extractRecordId(items[0]);
        if (!recordId) {
          throw new FeishuSyncError('飞书 search 返回记录缺少 record_id', {
            retryable: true,
            code: 'INVALID_SEARCH_RESPONSE',
          });
        }
        await feishuClient.updateRecord({ appToken, tableId, recordId, fields });
        const recordIdsText = items
          .slice(0, 20)
          .map((it) => extractRecordId(it) || '?')
          .join(', ');
        const dupMsg = sanitizeErrorMessage(
          `发现 ${items.length} 条重复记录: ${recordIdsText}`.slice(0, 1000)
        );
        const committed = await persistSuccessTransaction(
          lockClient,
          [
            row.aggregate_type,
            pgTable,
            row.aggregate_id,
            appToken,
            tableId,
            recordId,
            syncRevision,
            syncHash,
            SYNC_STATUS.MANUAL_REVIEW,
            dupMsg,
          ],
          row
        );
        return committed ? 'manual_review' : 'lease_lost';
      }

      if (items.length === 1) {
        const recordId = extractRecordId(items[0]);
        if (!recordId) {
          throw new FeishuSyncError('飞书 search 返回记录缺少 record_id', {
            retryable: true,
            code: 'INVALID_SEARCH_RESPONSE',
          });
        }
        await feishuClient.updateRecord({ appToken, tableId, recordId, fields });
        const committed = await persistSuccessTransaction(
          lockClient,
          [
            row.aggregate_type,
            pgTable,
            row.aggregate_id,
            appToken,
            tableId,
            recordId,
            syncRevision,
            syncHash,
            SYNC_STATUS.SYNCED,
            null,
          ],
          row
        );
        return committed ? 'done_after_search' : 'lease_lost';
      }

      // 确认 0 命中才允许 create，并把幂等键字段显式写入
      const created = await feishuClient.createRecord({
        appToken,
        tableId,
        fields: { ...fields, [searchField]: searchValue },
      });
      const newRecordId = created && (created.recordId || created.record_id);
      if (!newRecordId || !String(newRecordId).trim()) {
        throw new FeishuSyncError('飞书 createRecord 返回缺少 recordId', {
          retryable: true,
          code: 'INVALID_CREATE_RESPONSE',
        });
      }

      // 测试缝：模拟“远端 create 已建好，但本地 map/outbox 事务提交前进程崩溃”
      if (typeof hooks.afterRemoteCreateBeforeCommit === 'function') {
        await hooks.afterRemoteCreateBeforeCommit({ event: row, recordId: String(newRecordId) });
      }

      const committed = await persistSuccessTransaction(
        lockClient,
        [
          row.aggregate_type,
          pgTable,
          row.aggregate_id,
          appToken,
          tableId,
          String(newRecordId),
          syncRevision,
          syncHash,
          SYNC_STATUS.SYNCED,
          null,
        ],
        row
      );
      return committed ? 'done' : 'lease_lost';
    } catch (err) {
      // 清理可能处于中止状态的事务，确保后续重试/死信语句可在干净会话执行
      try {
        await lockClient.query('ROLLBACK');
      } catch (_) {
        // 连接异常时回滚可能失败，忽略
      }
      try {
        return await handleFailure(row, err, failureContext);
      } catch (_) {
        // 持久化失败处理本身失败（如 DB 瞬断）：保留原租约等过期回收，不污染整批
        return 'lease_lost';
      }
    } finally {
      if (lockAcquired) {
        try {
          await lockClient.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [lockKey]);
        } catch (_) {
          // release 回池时若会话断开 PG 会自动释放会话锁
        }
      }
      try {
        lockClient.release();
      } catch (_) {
        // 忽略释放异常
      }
    }
  }

  async function runOnce() {
    const rows = await claimBatch();
    const summary = {
      claimed: rows.length,
      done: 0,
      retry_wait: 0,
      dead: 0,
      skipped_duplicate: 0,
      lease_lost: 0,
      manual_review: 0,
      results: [],
    };

    for (const row of rows) {
      let result;
      try {
        result = await processEvent(row);
      } catch (_) {
        result = 'lease_lost';
      }
      summary.results.push({ id: row.id, result, status: result });
      if (result === 'done' || result === 'done_after_search') {
        summary.done += 1;
      } else if (
        result === OUTBOX_STATUS.RETRY_WAIT ||
        result === OUTBOX_STATUS.DEAD ||
        result === 'skipped_duplicate' ||
        result === 'lease_lost' ||
        result === 'manual_review'
      ) {
        summary[result] += 1;
      }
    }

    return summary;
  }

  return {
    workerId,
    leaseMs,
    batchSize,
    maxAttempts,
    targetMap: resolvedTargetMap,
    requireAggregateRow,
    claimBatch,
    processEvent,
    runOnce,
    markDead,
    loadAggregateRow,
  };
}

async function runCli() {
  if (process.env.FEISHU_SYNC_ENABLED !== 'true') {
    console.error('[feishuOutboxWorker] 拒绝启动：必须显式设置 FEISHU_SYNC_ENABLED=true');
    process.exit(1);
  }

  const envMode = process.env.FEISHU_SYNC_ENV || 'test';
  const rawTargets = process.env.FEISHU_SYNC_ALLOWED_TARGETS || '';
  let allowedTargets = [];
  try {
    const trimmed = rawTargets.trim();
    if (trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed);
      allowedTargets = Array.isArray(parsed) ? parsed.map((v) => String(v).trim()) : [];
    } else {
      allowedTargets = trimmed.split(',').map((v) => v.trim()).filter(Boolean);
    }
  } catch (err) {
    console.error(`[feishuOutboxWorker] FEISHU_SYNC_ALLOWED_TARGETS 解析失败: ${sanitizeErrorMessage(err.message)}`);
    process.exit(1);
  }

  if (allowedTargets.length === 0) {
    console.error('[feishuOutboxWorker] 拒绝启动：FEISHU_SYNC_ALLOWED_TARGETS 白名单为空（fail-closed）');
    process.exit(1);
  }

  try {
    for (const key of allowedTargets) {
      const sep = key.indexOf(':');
      const appToken = sep > 0 ? key.slice(0, sep) : '';
      const tableId = sep > 0 ? key.slice(sep + 1) : '';
      assertFeishuTargetAllowed({ appToken, tableId, envMode, allowedTargets });
    }
  } catch (err) {
    console.error(`[feishuOutboxWorker] 目标白名单与环境互斥校验失败: ${sanitizeErrorMessage(err.message)}`);
    process.exit(1);
  }

  // 受控目标映射只能来自服务端环境变量（绝不来自 HTTP 请求体或事件 payload）
  const parsedTargetMap = parseTargetMapEnv(process.env.FEISHU_OUTBOX_TARGET_MAP);
  if (parsedTargetMap.error) {
    console.error(`[feishuOutboxWorker] ${sanitizeErrorMessage(parsedTargetMap.error)}（要求 JSON 对象格式）`);
    process.exit(1);
  }
  const targetMap = parsedTargetMap.targetMap || {};
  const hasCustomResolverModule = Boolean(process.env.FEISHU_TARGET_RESOLVER_MODULE);
  if (!hasCustomResolverModule && Object.keys(targetMap).length === 0) {
    console.error('[feishuOutboxWorker] 拒绝启动：未配置 FEISHU_OUTBOX_TARGET_MAP 受控目标映射（fail-closed）');
    process.exit(1);
  }
  try {
    for (const [mapKey, entry] of Object.entries(targetMap)) {
      if (!isPlainObject(entry) || !entry.appToken || !entry.tableId) {
        throw new Error(`映射键 ${mapKey} 缺少 appToken/tableId`);
      }
      assertFeishuTargetAllowed({
        appToken: String(entry.appToken).trim(),
        tableId: String(entry.tableId).trim(),
        envMode,
        allowedTargets,
      });
    }
  } catch (err) {
    console.error(`[feishuOutboxWorker] FEISHU_OUTBOX_TARGET_MAP 目标校验失败: ${sanitizeErrorMessage(err.message)}`);
    process.exit(1);
  }

  if (!process.env.DB_NAME) {
    console.error('[feishuOutboxWorker] 拒绝启动：必须显式配置 DB_NAME');
    process.exit(1);
  }

  // 正式运行必须显式配置真实飞书客户端模块（导出 feishuClient 实例或返回实例的 createFeishuClient()），
  // 本 WP 不提供内置真实凭证客户端；未配置时明确报错退出，绝不连接未知目标。
  if (!process.env.FEISHU_CLIENT_MODULE) {
    console.error(
      '[feishuOutboxWorker] 未配置真实 feishuClient（FEISHU_CLIENT_MODULE），拒绝启动；正式运行须配置真实 client 与 FEISHU_SYNC_ENABLED=true'
    );
    process.exit(1);
  }

  const { Pool } = require('pg');
  const dbPool = new Pool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    max: 5,
  });

  const clientModule = require(process.env.FEISHU_CLIENT_MODULE);
  const feishuClient =
    typeof clientModule.createFeishuClient === 'function'
      ? await clientModule.createFeishuClient()
      : clientModule.feishuClient || clientModule.default || clientModule;

  const worker = createFeishuOutboxWorker({
    dbPool,
    feishuClient,
    envMode,
    allowedTargets,
    targetMap,
    targetResolver: process.env.FEISHU_TARGET_RESOLVER_MODULE
      ? require(process.env.FEISHU_TARGET_RESOLVER_MODULE).targetResolver
      : undefined,
  });

  const pollMs = Number(process.env.FEISHU_SYNC_POLL_MS || 3000);
  let stopping = false;
  const stop = async () => {
    stopping = true;
    await dbPool.end();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  while (!stopping) {
    try {
      await worker.runOnce();
    } catch (err) {
      console.error(`[feishuOutboxWorker] 轮询异常: ${sanitizeErrorMessage(err.message)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error(`[feishuOutboxWorker] 启动失败: ${sanitizeErrorMessage(err && err.message)}`);
    process.exit(1);
  });
}

module.exports = {
  createFeishuOutboxWorker,
  defaultTargetResolver,
};
