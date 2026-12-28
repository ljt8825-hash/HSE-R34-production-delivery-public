'use strict';

const express = require('express');
const { pool } = require('../config/db');
const { success, error } = require('../middleware/response');
const { requireRole } = require('../middleware/auth');
const { ContractError, OUTBOX_STATUS } = require('../constants/r03Contracts');
const { getOutboxStats, replayOutbox } = require('../services/syncOutboxService');

function createOutboxAdminRouter({ dbPool = pool } = {}) {
  const router = express.Router();

  // 全局 /api 已挂 authMiddleware，本路由再强制管理员角色（router.use 挂载路径与参数写法兼容两种）
  router.use(requireRole('admin', 'system_admin'));

  router.get('/stats', async (req, res) => {
    try {
      const stats = await getOutboxStats({ dbPool });
      return res.json(success(stats));
    } catch (err) {
      const status = err.httpStatus || 500;
      return res.status(status).json({
        ...error(status, status === 500 ? '服务器内部错误' : err.message),
        errorCode: err.errorCode || 'OUTBOX_STATS_FAILED',
      });
    }
  });

  router.get('/dead', async (req, res) => {
    try {
      const result = await dbPool.query(
        `SELECT id, aggregate_type, aggregate_id, sync_revision, event_type, status,
                attempts, reclaim_count, next_retry_at, last_error, payload, created_at, processed_at
           FROM public.pg_sync_outbox
          WHERE status = $1
          ORDER BY processed_at DESC NULLS LAST, id DESC
          LIMIT 100`,
        [OUTBOX_STATUS.DEAD]
      );
      const rows = (result.rows || []).map((r) => ({
        ...r,
        id: r.id != null ? String(r.id) : r.id,
        aggregate_id: r.aggregate_id != null ? String(r.aggregate_id) : r.aggregate_id,
        sync_revision: r.sync_revision != null ? Number(r.sync_revision) : r.sync_revision,
      }));
      return res.json(success(rows));
    } catch (err) {
      return res.status(500).json(error(500, '服务器内部错误'));
    }
  });

  router.post('/replay', async (req, res) => {
    try {
      const ids = req.body && req.body.ids;
      const result = await replayOutbox({
        dbPool,
        ids,
        actorUserId: req.user && req.user.id,
      });
      return res.json(success(result, '重放成功'));
    } catch (err) {
      const isContract = err instanceof ContractError;
      const status = isContract ? err.httpStatus : err.httpStatus || 500;
      const message = status === 500 ? '服务器内部错误' : err.message;
      return res.status(status).json({
        ...error(status, message),
        errorCode: err.errorCode || 'OUTBOX_REPLAY_FAILED',
      });
    }
  });

  return router;
}

const defaultRouter = createOutboxAdminRouter({ dbPool: pool });
module.exports = defaultRouter;
module.exports.createOutboxAdminRouter = createOutboxAdminRouter;
