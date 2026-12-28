/**
 * R03 小程序统一移动端聚合路由（挂载于 /api/mobile/v1，全局已先经过 /api authMiddleware）。
 * 所有端点均经过 mobileAuthGuard（实时 users.is_active + employee 未软删 + 绑定 active 一致性）。
 */
'use strict';

const express = require('express');
const { mobileAuthGuard } = require('../middleware/mobileAuth');
const { apiPermissionGuard } = require('../middleware/routeRbac');

const router = express.Router();

router.use(mobileAuthGuard);
// P06 集成区接线：mobileAuthGuard 之后统一权限码覆盖（含 R03 profile/attachments/activities 与 R04 只读；写门禁 fail-closed 403）
router.use(apiPermissionGuard);
router.use('/', require('./mobileV1Profile'));
router.use('/attachments', require('./mobileV1Attachments'));
router.use('/activities', require('./mobileV1Activities'));
// R05 WP-B 集成接线：业务写闭环与详情/附件内容路由（内置 createBizWriteGuard 功能开关+角色+权限码+主表门禁，默认 OFF 403）
router.use('/', require('./mobileV1BizWrite'));
// HSE-R04-P03 WP-H：R04 只读路由（Repository 已真实库验证；写接口一律未挂，C-03~C-07 BLOCKED）
router.use('/', require('./mobileV1R04Read'));

module.exports = router;
