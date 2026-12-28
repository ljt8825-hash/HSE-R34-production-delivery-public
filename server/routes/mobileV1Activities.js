/**
 * POST /api/mobile/v1/activities —— 活动批次提交（正式 PG 数据 + 附件绑定 + Outbox 同一事务）。
 * 已在外层 mobileV1.js 经过全局 authMiddleware 与 mobileAuthGuard。
 */
'use strict';

const express = require('express');
const { pool } = require('../config/db');
const { success, error } = require('../middleware/response');
const { getPermissionsForRole } = require('../middleware/auth');
const { hasAnyPermission } = require('../constants/r03Contracts');
const { createActivityWithOutbox } = require('../services/activityService');

function createMobileV1ActivitiesRouter({ dbPool = pool } = {}) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    try {
      if (!req.user || !req.actor) {
        return res.status(401).json(error(401, '未登录或缺少已认证的员工身份'));
      }
      const permissions = getPermissionsForRole(req.user.role);
      if (!hasAnyPermission(permissions, ['hse:mobile:activity:submit-monthly', 'hse:mobile:activity:submit-town'])) {
        return res.status(403).json({
          ...error(403, '无权提交活动批次'),
          errorCode: 'FORBIDDEN',
        });
      }
      const result = await createActivityWithOutbox({
        dbPool,
        actor: { ...req.actor, role: req.user.role, permissions },
        input: req.body || {},
      });
      return res.status(201).json(success(result, '提交成功'));
    } catch (err) {
      const status =
        Number.isInteger(err && err.httpStatus) && err.httpStatus >= 400 && err.httpStatus <= 599
          ? err.httpStatus
          : 500;
      return res.status(status).json({
        ...error(status, status === 500 ? '服务器内部错误' : err.message),
        errorCode: (err && err.errorCode) || 'ACTIVITY_SUBMIT_FAILED',
      });
    }
  });

  return router;
}

module.exports = createMobileV1ActivitiesRouter();
module.exports.createMobileV1ActivitiesRouter = createMobileV1ActivitiesRouter;
