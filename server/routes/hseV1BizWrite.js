/**
 * HSE-R05 WP-B：PC 管理端业务写闭环与只读路由（挂载于 /api/hse/v1）。
 *
 * 外层契约：全局 authMiddleware + requireRole('admin','hse_manager')；本 router 内部再挂一层 requireRole 双保险。
 * 成功响应统一 `{ ok: true, code: 0, success: true, data }`（满足 Vben defaultResponseInterceptor codeField='code'、successCode=0、dataField='data'）。
 * 错误响应统一 `{ ok: false, code: <httpStatus>, success: false, message, errorCode }`。
 * 数据与移动端复用同一 bizWriteService、同一 PG 表与同一审核历史表（零业务逻辑重复）。
 *
 * 导出 createHseV1BizWriteRouter({ dbPool, storage }) 工厂与默认实例（默认实例支持挂载使用）。
 */
'use strict';

const express = require('express');
const multer = require('multer');
const { requireRole } = require('../middleware/auth');
const { PC_BIZ_WRITE_ROUTES, getContractEntry, createBizWriteGuard } = require('../middleware/bizWriteRouteContract');
const bizWriteService = require('../services/bizWriteService');
const { ATTACHMENT_MAX_BYTES, ERRORS } = require('../constants/r03Contracts');
const { createStorageFromEnv } = require('../services/attachmentStorage');
const { shouldMaskRepoMessage, safeMessageFor } = require('../r04-modules/repository/repoErrorHttpResponse');

let cachedAttachmentStorage;
function getDefaultAttachmentStorage() {
  if (!cachedAttachmentStorage) cachedAttachmentStorage = createStorageFromEnv();
  return cachedAttachmentStorage;
}

function handleHazardUpload(req, res, next) {
  const uploadSingle = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1 },
  }).single('file');
  uploadSingle(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          ok: false, success: false, code: 413,
          errorCode: ERRORS.ATTACHMENT_TOO_LARGE,
          message: `图片大小不能超过 ${Math.round(ATTACHMENT_MAX_BYTES / 1024 / 1024)}MB`,
        });
      }
      return res.status(400).json({
        ok: false, success: false, code: 400,
        errorCode: ERRORS.ATTACHMENT_INVALID_TYPE,
        message: '文件上传失败，请检查表单字段与文件数量',
      });
    }
    return next();
  });
}

const BIZ_WRITE_PC_ROUTES = Object.freeze([
  ...PC_BIZ_WRITE_ROUTES.map((e) => ({ method: e.method, path: e.path, routeKey: e.routeKey, featureFlag: e.featureFlag })),
  { method: 'GET', path: '/stats/overview', routeKey: 'stats/overview', featureFlag: null },
  { method: 'GET', path: '/patrol/records/:id', routeKey: 'patrol/records/:id', featureFlag: null },
]);

function sendBizError(res, err) {
  const e = bizWriteService.normalizeError(err);
  const status = e.httpStatus || 500;
  const message = shouldMaskRepoMessage(e)
    ? (status >= 500 ? '服务器内部错误' : safeMessageFor(e))
    : (e.message || '请求失败');
  return res.status(status).json({
    ok: false,
    success: false,
    code: status,
    message,
    errorCode: e.errorCode || 'INTERNAL_ERROR',
  });
}

function wrap(handlerFn) {
  return async function pcBizHandler(req, res) {
    try {
      const data = await handlerFn(req);
      return res.status(200).json({ ok: true, code: 0, success: true, data });
    } catch (e) {
      return sendBizError(res, e);
    }
  };
}

function createHseV1BizWriteRouter({ dbPool, storage } = {}) { // eslint-disable-line no-unused-vars
  const router = express.Router();
  const getPool = () => dbPool || require('../config/db').pool;

  // 内层角色闸双保险（不采信任何 safety_manager 角色）
  router.use(requireRole('admin', 'hse_manager'));

  const guard = (method, path) => {
    const entryObj = getContractEntry('hse', method, path);
    return createBizWriteGuard(entryObj, { getDbPool: getPool });
  };

  // 培训复核（同一 trainingReview/reviewTraining 服务）
  router.post('/training/activities/:id/review', guard('POST', '/training/activities/:id/review'), wrap((req) =>
    bizWriteService.reviewTraining({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body })
  ));

  // 巡查复核
  router.post('/patrol/records/:id/review', guard('POST', '/patrol/records/:id/review'), wrap((req) =>
    bizWriteService.reviewPatrol({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body })
  ));

  // 隐患闭环动作（共享 hazardClosure 服务与主表双闸门；PC 支持受审计的管理代整改）
  router.post('/hazard/report', guard('POST', '/hazard/report'), wrap((req) =>
    bizWriteService.reportHazard({ dbPool: getPool(), user: req.user, actor: null, body: req.body, headers: req.headers })
  ));
  router.post('/hazard/:id/assign', guard('POST', '/hazard/:id/assign'), wrap((req) =>
    bizWriteService.assignHazard({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body })
  ));
  router.post('/hazard/:id/rectify', guard('POST', '/hazard/:id/rectify'), wrap((req) =>
    bizWriteService.rectifyHazard({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body })
  ));
  router.post('/hazard/:id/review', guard('POST', '/hazard/:id/review'), wrap((req) =>
    bizWriteService.reviewHazard({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body })
  ));

  // R29：PC 剩余隐患操作统一接入（同事务/审计/属地/权限，PG fail-closed，无飞书/内存回退）
  router.put('/hazard/:id', guard('PUT', '/hazard/:id'), wrap((req) =>
    bizWriteService.updateHazard({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body })
  ));
  router.post('/hazard/:id/delete', guard('POST', '/hazard/:id/delete'), wrap((req) =>
    bizWriteService.softDeleteHazard({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body })
  ));
  router.post('/hazard/:id/attachments', guard('POST', '/hazard/:id/attachments'), handleHazardUpload, wrap((req) =>
    bizWriteService.uploadHazardAttachment({
      dbPool: getPool(), storage: getDefaultAttachmentStorage(), user: req.user, actor: null,
      id: req.params.id, file: req.file, body: req.body || {},
    })
  ));
  router.post('/hazard/:id/attachments/:aid/delete', guard('POST', '/hazard/:id/attachments/:aid/delete'), wrap((req) =>
    bizWriteService.deleteHazardAttachment({
      dbPool: getPool(), user: req.user, actor: null, id: req.params.id, attachmentId: req.params.aid, body: req.body,
    })
  ));

  // 三违创建与复核（同一三违服务；area='hse' 走 PC 权限码 hse:site:update，不扣分、不写 Outbox）
  router.post('/three-violations', guard('POST', '/three-violations'), wrap((req) =>
    bizWriteService.createThreeViolation({ dbPool: getPool(), user: req.user, actor: null, body: req.body, headers: req.headers, area: 'hse' })
  ));
  router.post('/three-violations/:id/review', guard('POST', '/three-violations/:id/review'), wrap((req) =>
    bizWriteService.reviewThreeViolation({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id, body: req.body, area: 'hse' })
  ));

  // 只读端点（不受写功能开关限制）
  router.get('/stats/overview', guard('GET', '/stats/overview'), wrap((req) =>
    bizWriteService.getStatsOverview({ dbPool: getPool(), env: process.env })
  ));
  router.get('/patrol/records/:id', guard('GET', '/patrol/records/:id'), wrap((req) =>
    bizWriteService.getPatrolDetail({ dbPool: getPool(), user: req.user, actor: null, id: req.params.id })
  ));

  return router;
}

const defaultRouter = createHseV1BizWriteRouter();
module.exports = defaultRouter;
module.exports.createHseV1BizWriteRouter = createHseV1BizWriteRouter;
module.exports.BIZ_WRITE_PC_ROUTES = BIZ_WRITE_PC_ROUTES;
