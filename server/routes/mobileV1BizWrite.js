/**
 * HSE-R05 WP-B：移动端业务写与详情/附件内容路由（挂载于 /api/mobile/v1）
 *
 * 外层契约（与 mobileV1.js 一致）：全局 authMiddleware + mobileAuthGuard。
 * 本 router 内部自带：
 * - createBizWriteGuard（featureFlag fail-closed 403 WRITE_ENDPOINT_BLOCKED + roles 白名单 + UNIFIED_PERMISSION_MAP 权限码 + 隐患主表门禁）；
 * - bizWriteService 服务端身份与 scope 裁决（绝不采信客户端 employeeId/townshipCode）。
 * 挂载方式：由集成负责人在 mobileV1.js 中 `router.use('/', createMobileV1BizWriteRouter({ dbPool, storage }))`。
 */
'use strict';

const express = require('express');
const { getContractEntry, createBizWriteGuard } = require('../middleware/bizWriteRouteContract');
const bizWriteService = require('../services/bizWriteService');
const { shouldMaskRepoMessage, safeMessageFor } = require('../r04-modules/repository/repoErrorHttpResponse');

const BIZ_WRITE_MOBILE_ROUTES = Object.freeze([
  { method: 'POST', path: '/patrol/records', routeKey: 'POST /patrol/records', featureFlag: 'HSE_WRITE_PATROL_ENABLED' },
  { method: 'PUT', path: '/patrol/records/:id', routeKey: 'PUT /patrol/records/:id', featureFlag: 'HSE_WRITE_PATROL_ENABLED' },
  { method: 'GET', path: '/patrol/records/:id', routeKey: 'patrol/records/:id', featureFlag: null },
  { method: 'POST', path: '/patrol/records/:id/review', routeKey: 'POST /patrol/records/:id/review', featureFlag: 'HSE_WRITE_PATROL_ENABLED' },
  { method: 'POST', path: '/hazard/report', routeKey: 'POST /hazard/report', featureFlag: 'HSE_HAZARD_WRITE_ENABLED' },
  { method: 'POST', path: '/hazard/:id/assign', routeKey: 'POST /hazard/:id/assign', featureFlag: 'HSE_HAZARD_WRITE_ENABLED' },
  { method: 'POST', path: '/hazard/:id/rectify', routeKey: 'POST /hazard/:id/rectify', featureFlag: 'HSE_HAZARD_WRITE_ENABLED' },
  { method: 'POST', path: '/hazard/:id/review', routeKey: 'POST /hazard/:id/review', featureFlag: 'HSE_HAZARD_WRITE_ENABLED' },
  { method: 'POST', path: '/training/activities/:id/review', routeKey: 'POST /training/activities/:id/review', featureFlag: 'HSE_WRITE_TRAINING_REVIEW_ENABLED' },
  { method: 'POST', path: '/three-violations', routeKey: 'POST /three-violations', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED' },
  { method: 'PUT', path: '/three-violations/:id', routeKey: 'PUT /three-violations/:id', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED' },
  { method: 'POST', path: '/three-violations/:id/review', routeKey: 'POST /three-violations/:id/review', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED' },
  { method: 'PUT', path: '/me/profile', routeKey: 'me/profile', featureFlag: null },
  { method: 'GET', path: '/attachments/:id/content', routeKey: 'attachments/:id/content', featureFlag: null },
]);

function sendBizError(res, err) {
  const e = bizWriteService.normalizeError(err);
  const status = e.httpStatus || 500;
  const masked = shouldMaskRepoMessage(e);
  const body = {
    ok: false,
    success: false,
    code: status,
    errorCode: e.errorCode || 'INTERNAL_ERROR',
    message: masked ? (status >= 500 ? '服务器内部错误' : safeMessageFor(e)) : (e.message || '请求失败'),
  };
  if (e.stateMachineCode) body.stateMachineCode = e.stateMachineCode;
  if (status >= 500) {
    if (e.errorCode !== 'STORAGE_NOT_PROVISIONED' && e.errorCode !== 'HAZARD_MASTER_NOT_APPROVED' && e.errorCode !== 'SCHEMA_COLUMN_MISSING') {
      body.errorCode = status === 503 ? e.errorCode : 'INTERNAL_ERROR';
    }
  }
  return res.status(status).json(body);
}

function wrap(handlerFn) {
  return async function bizHandler(req, res) {
    try {
      const data = await handlerFn(req);
      return res.status(200).json({ ok: true, code: 0, success: true, data });
    } catch (e) {
      return sendBizError(res, e);
    }
  };
}

function createMobileV1BizWriteRouter({ dbPool, storage } = {}) {
  const router = express.Router();
  const getPool = () => dbPool || require('../config/db').pool;
  let cachedStorage = null;
  const getStorage = () => {
    if (storage) return storage;
    if (!cachedStorage) cachedStorage = require('../services/attachmentStorage').createStorageFromEnv();
    return cachedStorage;
  };
  const guard = (method, path) => {
    const entry = getContractEntry('mobile', method, path);
    return createBizWriteGuard(entry, { getDbPool: getPool });
  };

  // 巡查
  router.post('/patrol/records', guard('POST', '/patrol/records'), wrap((req) =>
    bizWriteService.createPatrol({ dbPool: getPool(), user: req.user, actor: req.actor, body: req.body, headers: req.headers })
  ));
  router.put('/patrol/records/:id', guard('PUT', '/patrol/records/:id'), wrap((req) =>
    bizWriteService.updatePatrol({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));
  router.get('/patrol/records/:id', guard('GET', '/patrol/records/:id'), wrap((req) =>
    bizWriteService.getPatrolDetail({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id })
  ));
  router.post('/patrol/records/:id/review', guard('POST', '/patrol/records/:id/review'), wrap((req) =>
    bizWriteService.reviewPatrol({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));

  // 隐患（flag + HAZARD_MASTER_TABLE 双门禁，t2 状态机 + append-only 审计同事务）
  router.post('/hazard/report', guard('POST', '/hazard/report'), wrap((req) =>
    bizWriteService.reportHazard({ dbPool: getPool(), user: req.user, actor: req.actor, body: req.body, headers: req.headers })
  ));
  router.post('/hazard/:id/assign', guard('POST', '/hazard/:id/assign'), wrap((req) =>
    bizWriteService.assignHazard({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));
  router.post('/hazard/:id/rectify', guard('POST', '/hazard/:id/rectify'), wrap((req) =>
    bizWriteService.rectifyHazard({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));
  router.post('/hazard/:id/review', guard('POST', '/hazard/:id/review'), wrap((req) =>
    bizWriteService.reviewHazard({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));

  // 培训复核（PG training_activity_records，乐观锁 + 审计）
  router.post('/training/activities/:id/review', guard('POST', '/training/activities/:id/review'), wrap((req) =>
    bizWriteService.reviewTraining({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));

  // 三违（不扣分、不写 three_violation Outbox、vehicle_id 原值标注未验证）
  router.post('/three-violations', guard('POST', '/three-violations'), wrap((req) =>
    bizWriteService.createThreeViolation({ dbPool: getPool(), user: req.user, actor: req.actor, body: req.body, headers: req.headers })
  ));
  router.put('/three-violations/:id', guard('PUT', '/three-violations/:id'), wrap((req) =>
    bizWriteService.updateThreeViolation({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));
  router.post('/three-violations/:id/review', guard('POST', '/three-violations/:id/review'), wrap((req) =>
    bizWriteService.reviewThreeViolation({ dbPool: getPool(), user: req.user, actor: req.actor, id: req.params.id, body: req.body })
  ));

  // 个人资料（仅本人 phone/email/avatar，拒绝 role/employee_id/username 等身份字段）
  router.put('/me/profile', guard('PUT', '/me/profile'), wrap((req) =>
    bizWriteService.updateMyProfile({ dbPool: getPool(), user: req.user, actor: req.actor, body: req.body })
  ));

  // 附件受权内容字节流（与 getAttachmentDownloadUrl 完全同一 ACL；支持 local 与 mock driver）
  router.get('/attachments/:id/content', guard('GET', '/attachments/:id/content'), async (req, res) => {
    try {
      const out = await bizWriteService.getAttachmentContent({
        dbPool: getPool(),
        storage: getStorage(),
        user: req.user,
        actor: req.actor,
        id: req.params.id,
      });
      res.status(200);
      res.setHeader('Content-Type', out.mimeType || 'application/octet-stream');
      res.setHeader('Content-Length', String(out.buffer.length));
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const safeFileName = String(out.originalName || `attachment-${out.attachmentId}`).replace(/[\r\n"]/g, '').slice(0, 200) || 'attachment';
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(safeFileName)}`);
      if (out.sha256) res.setHeader('X-Content-SHA256', String(out.sha256));
      return res.end(out.buffer);
    } catch (e) {
      return sendBizError(res, e);
    }
  });

  return router;
}

const defaultRouter = createMobileV1BizWriteRouter();
module.exports = defaultRouter;
module.exports.createMobileV1BizWriteRouter = createMobileV1BizWriteRouter;
module.exports.BIZ_WRITE_MOBILE_ROUTES = BIZ_WRITE_MOBILE_ROUTES;
