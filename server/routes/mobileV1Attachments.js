/**
 * /api/mobile/v1/attachments —— R03 私有附件上传与授权下载路由
 * 外层 mobileV1.js 已执行全局 authMiddleware + mobileAuthGuard。
 * 默认 storage 惰性创建单例，避免模块加载时因缺 COS 环境变量导致 app 启动崩溃。
 */
'use strict';

const express = require('express');
const multer = require('multer');
const { pool } = require('../config/db');
const { success, error } = require('../middleware/response');
const { ATTACHMENT_MAX_BYTES, ERRORS, ContractError } = require('../constants/r03Contracts');
const { uploadAttachment, getAttachmentDownloadUrl } = require('../services/attachmentService');
const { createStorageFromEnv } = require('../services/attachmentStorage');

let cachedStorage;
function getDefaultStorage() {
  if (!cachedStorage) cachedStorage = createStorageFromEnv();
  return cachedStorage;
}

function sendRouteError(res, err) {
  if (err instanceof ContractError || (err && err.name === 'ContractError' && err.httpStatus)) {
    const status = err.httpStatus || 400;
    return res.status(status).json({
      ...error(status, err.message),
      errorCode: err.errorCode,
    });
  }
  return res.status(500).json({
    ...error(500, '服务器内部错误'),
    errorCode: 'INTERNAL_SERVER_ERROR',
  });
}

function createMobileAttachmentsRouter({ db = pool, storage, env } = {}) {
  const router = express.Router();
  const getStorage = () => (storage || getDefaultStorage());

  const uploadSingle = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1 },
  }).single('file');

  router.post('/', (req, res, next) => {
    uploadSingle(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            ...error(413, '图片大小不能超过 5MB'),
            errorCode: ERRORS.ATTACHMENT_TOO_LARGE,
          });
        }
        return res.status(400).json({
          ...error(400, '文件上传失败，请检查表单字段与文件数量'),
          errorCode: ERRORS.ATTACHMENT_INVALID_TYPE,
        });
      }
      return next();
    });
  }, async (req, res) => {
    try {
      if (!req.file) {
        throw new ContractError(400, ERRORS.ATTACHMENT_INVALID_TYPE, '请上传图片文件');
      }
      const actor = req.actor || { userId: req.user && req.user.id, employeeId: null };
      const result = await uploadAttachment({
        db,
        storage: getStorage(),
        actor,
        file: req.file,
        slot: req.body && req.body.slot,
        env,
      });
      return res.status(201).json(success(result, '上传成功'));
    } catch (err) {
      return sendRouteError(res, err);
    }
  });

  router.get('/:id/url', async (req, res) => {
    try {
      const result = await getAttachmentDownloadUrl({
        db,
        storage: getStorage(),
        user: req.user,
        employeeId: req.actor && req.actor.employeeId,
        attachmentId: req.params.id,
      });
      return res.status(200).json(success(result, '获取成功'));
    } catch (err) {
      return sendRouteError(res, err);
    }
  });

  return router;
}

module.exports = createMobileAttachmentsRouter();
module.exports.createMobileAttachmentsRouter = createMobileAttachmentsRouter;
