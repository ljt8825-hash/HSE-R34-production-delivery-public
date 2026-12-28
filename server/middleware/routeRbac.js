/**
 * HSE-R04 接口级 RBAC 与统一权限码守卫（P05 WP-B 建立，P06 WP-B 深化）。
 *
 * 深化要点（P06 WP-B）：
 *   1. 消除中文占位 permission：ROUTE_RBAC_MATRIX / PC_ROUTE_RBAC_MATRIX 每条 entry 均具非空正式权限码。
 *   2. 统一权限 map（UNIFIED_PERMISSION_MAP）：
 *      - 以 auth.js ROLE_PERMISSIONS_MAP 为基底（auth.js:520-525 已将 r03Contracts MOBILE_ROLE_DEFAULT_PERMISSIONS
 *        并入全部 8 个移动端角色；本模块加载时再做包含性自检，确保契约移动端权限零遗漏、不修改 auth.js）。
 *      - 对 r03Contracts 无对应码的 SELF/附件外层入口，集中定义少量语义精确的新权限码（MODULE_DEFINED_PERMISSIONS），
 *        只授予基线已具备同等访问资格的角色集合（零扩权）。
 *   3. requireRouteAccess(routeKey) 签名保持兼容：同时校验
 *      - 身份一致性（req.user 为 authMiddleware 每请求查库最新角色；req.actor 为 mobileAuthGuard 注入的库内最新角色；
 *        两者同时存在但不一致 → fail-closed 403；支持仅有 req.actor 或仅有 req.user 的子应用场景）；
 *      - entry.roles 角色白名单（支持显式 fail-closed 最小集合，避免权限码持有者范围大于既定角色范围时误放）；
 *      - entry.permission（或 anyOfPermissions 任一）权限码校验：复用 auth.js createPermissionMiddleware 执行判定。
 *      - 权限码缺失 / 未知角色 / 矩阵外角色 → 403 fail-closed。
 *   4. apiPermissionGuard：供集成区在 mobileV1 路由级（mobileAuthGuard 之后）或 /api/hse/v1 统一兜底挂载。
 *      - 按 req.method + 相对挂载根路径匹配已挂载覆盖表；已挂载路由进入与 requireRouteAccess 同一裁决引擎。
 *      - 涉 C-03~C-07 / 业务未批准写端点（BLOCKED_WRITE_MATRIX）一律 fail-closed 403（WRITE_ENDPOINT_BLOCKED）。
 *      - 已挂载只读路径上的非授权写方法 → fail-closed 403（WRITE_ENDPOINT_BLOCKED），不放大写入面。
 *      - 未登记路径 → fail-closed 403（ROUTE_NOT_IN_PERMISSION_MATRIX）。OPTIONS 预检直接放行。
 *      - 401 仅用于完全无认证身份的场景，避免移动端 T0A 客户端对 403 业务越权误触发 token 刷新/登出。
 */
'use strict';

const { MOBILE_ROLE_DEFAULT_PERMISSIONS } = require('../constants/r03Contracts');
const { ROLE_PERMISSIONS_MAP, createPermissionMiddleware } = require('./auth');

const PRIVILEGED_ROLES = Object.freeze(['admin', 'hse_manager']);
/** R27 WP-C：隐患本人相关只读（我上报 / 我负责整改）——与 hse:mobile:hazard:view 默认持有角色一致，不扩权 */
const HAZARD_SELF_VIEW_ROLES = Object.freeze([
  'admin', 'hse_manager', 'township_manager', 'manager', 'production', 'grid_inspector', 'group_admin',
]);

/** 本模块集中定义的补充权限码（仅用于 r03Contracts 无对应语义码的既有 SELF/附件入口，不扩权） */
const ALL_VALID_SELF_ROLES = ['system_admin', ...Object.keys(MOBILE_ROLE_DEFAULT_PERMISSIONS)];

const MODULE_DEFINED_PERMISSIONS = Object.freeze({
  'hse:mobile:profile:view': {
    roles: ALL_VALID_SELF_ROLES,
    reason: '本人资料(/me)与本人权限菜单(/menus)读取；基线 R03 对所有已绑定角色开放，权限集合本身按角色收敛',
  },
  'hse:mobile:induction:view': {
    roles: ALL_VALID_SELF_ROLES,
    reason: '本人入职台账(/inductions) SELF 读取；基线 P05 矩阵全部有效角色均可读本人记录',
  },
  'hse:mobile:edu:view': {
    roles: ALL_VALID_SELF_ROLES,
    reason: '本人三级教育状态(/edu/status) SELF 读取；基线 P05 矩阵全部有效角色均可读本人状态',
  },
  'hse:mobile:summary:view': {
    roles: ALL_VALID_SELF_ROLES,
    reason: '本人首页聚合(/summary) SELF 读取；基线 P05 矩阵全部有效角色均可读本人聚合',
  },
  'hse:mobile:attachment:upload': {
    roles: ALL_VALID_SELF_ROLES,
    reason: 'T0A staging 附件上传入口；仅产生归属本人 uploader 的 staging 行，业务绑定由 activityService/bindAttachments 二次授权',
  },
  'hse:mobile:attachment:view': {
    roles: ALL_VALID_SELF_ROLES,
    reason: '附件预签名 URL 外层入口；细粒度归属/乡镇/业务权限由 attachmentService.getAttachmentDownloadUrl/canViewBoundBusiness 裁决',
  },
});

let VALID_ROLES = Object.freeze(Object.keys(ROLE_PERMISSIONS_MAP));
const UNIFIED_PERMISSION_MAP = {};
let unifiedPermMw = null;
let unifiedInitialized = false;

function buildUnifiedPermissionMap() {
  const nextValidRoles = Object.freeze(Object.keys(ROLE_PERMISSIONS_MAP));
  const nextMap = {};
  for (const role of nextValidRoles) {
    nextMap[role] = Array.isArray(ROLE_PERMISSIONS_MAP[role])
      ? ROLE_PERMISSIONS_MAP[role].slice()
      : [];
  }
  // 契约移动端权限包含性自检与补齐（防御未来 auth.js 合并段被移除导致两套 map 漂移）
  for (const [role, mobilePerms] of Object.entries(MOBILE_ROLE_DEFAULT_PERMISSIONS)) {
    if (!nextValidRoles.includes(role)) {
      throw new Error('[routeRbac] 契约角色不在有效 ROLE_PERMISSIONS_MAP 角色集内: ' + role);
    }
    for (const code of mobilePerms) {
      if (!nextMap[role].includes(code)) nextMap[role].push(code);
    }
  }
  // 并入本模块定义的补充权限码（仅授予显式声明的基线角色集合）
  for (const [code, spec] of Object.entries(MODULE_DEFINED_PERMISSIONS)) {
    for (const role of spec.roles) {
      if (!nextMap[role]) throw new Error('[routeRbac] 非法授权角色: ' + role);
      if (!nextMap[role].includes(code)) nextMap[role].push(code);
    }
  }
  for (const key of Object.keys(UNIFIED_PERMISSION_MAP)) delete UNIFIED_PERMISSION_MAP[key];
  for (const role of Object.keys(nextMap)) {
    UNIFIED_PERMISSION_MAP[role] = Object.freeze(nextMap[role].slice());
  }
  VALID_ROLES = nextValidRoles;
  unifiedPermMw = createPermissionMiddleware(UNIFIED_PERMISSION_MAP);
}

/** 契约内按移动端权限码推导角色清单（保持 P05 导出与源码特征兼容） */
function rolesWith(permissionCode) {
  return Object.entries(MOBILE_ROLE_DEFAULT_PERMISSIONS)
    .filter(([, perms]) => perms.includes(permissionCode))
    .map(([role]) => role);
}

/** 按契约静态移动端权限码推导持有角色（不依赖可能被单测 mock 的 auth.js） */
function contractRolesWith(codes) {
  const list = Array.isArray(codes) ? codes : [codes];
  return Object.keys(MOBILE_ROLE_DEFAULT_PERMISSIONS)
    .filter((role) => list.some((c) => MOBILE_ROLE_DEFAULT_PERMISSIONS[role].includes(c)));
}

/** 在统一权限 map 中按权限码（任一）推导角色（含通配 '*' 角色） */
function unifiedRolesWith(codes) {
  ensureUnifiedInitialized();
  const list = Array.isArray(codes) ? codes : [codes];
  return VALID_ROLES.filter((role) => {
    const perms = UNIFIED_PERMISSION_MAP[role] || [];
    return perms.includes('*') || list.some((c) => perms.includes(c));
  });
}

function roleHasAnyCode(role, codes) {
  const perms = Object.prototype.hasOwnProperty.call(UNIFIED_PERMISSION_MAP, role)
    ? UNIFIED_PERMISSION_MAP[role]
    : [];
  if (!Array.isArray(perms)) return false;
  return perms.includes('*') || codes.some((c) => perms.includes(c));
}

const FORMAL_CODE_RE = /^[a-z][a-z0-9-]*(?::[a-z0-9-]+)+$/;

const PATROL_VIEW_ROLES = Object.freeze(rolesWith('hse:mobile:patrol:view'));
const ACTIVITY_VIEW_ROLES = Object.freeze(rolesWith('hse:mobile:activity:view'));
const SELF_SERVICE_ROLES = Object.freeze(ALL_VALID_SELF_ROLES.slice());

const ACTIVITY_SUBMIT_ANY = Object.freeze(['hse:mobile:activity:submit-monthly', 'hse:mobile:activity:submit-town']);
const ACTIVITY_SUBMIT_ROLES = Object.freeze(
  Array.from(new Set(['system_admin', ...contractRolesWith(ACTIVITY_SUBMIT_ANY)]))
);

/** 移动端 /api/mobile/v1 权限矩阵（键为 mobile 域内 routeKey，兼容 P05 requireRouteAccess('...') 调用） */
const ROUTE_RBAC_MATRIX = Object.freeze({
  'patrol/records': {
    area: 'mobile', method: 'GET', path: '/patrol/records', operation: 'read', mounted: true,
    permission: 'hse:mobile:patrol:view', roles: PATROL_VIEW_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ELSE_SELF',
    source: 'mobileV1R04Read.js:39',
  },
  'three-violations': {
    area: 'mobile', method: 'GET', path: '/three-violations', operation: 'read', mounted: true,
    permission: 'hse:mobile:patrol:view', roles: PATROL_VIEW_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ELSE_SELF',
    source: 'mobileV1R04Read.js:50',
  },
  'three-violations/:id': {
    area: 'mobile', method: 'GET', path: '/three-violations/:id', operation: 'read', mounted: true,
    permission: 'hse:mobile:patrol:view', roles: PATROL_VIEW_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ELSE_SELF',
    source: 'mobileV1R04Read.js:61',
  },
  'training/activities': {
    area: 'mobile', method: 'GET', path: '/training/activities', operation: 'read', mounted: true,
    permission: 'hse:mobile:activity:view', roles: ACTIVITY_VIEW_ROLES.slice(),
    scope: 'ALL_ROWS_PUBLIC_METADATA_WITH_PERMISSION',
    source: 'mobileV1R04Read.js:72',
  },
  'hazard/transition-audit/:hazardId': {
    area: 'mobile', method: 'GET', path: '/hazard/transition-audit/:hazardId', operation: 'read', mounted: true,
    permission: 'hse:mobile:hazard:review', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'mobileV1R04Read.js:99',
  },
  'hazard/list': {
    area: 'mobile', method: 'GET', path: '/hazard/list', operation: 'read', mounted: true,
    permission: 'hse:mobile:hazard:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'mobileV1R04Read.js:81',
  },
  'hazard/:id': {
    area: 'mobile', method: 'GET', path: '/hazard/:id', operation: 'read', mounted: true,
    permission: 'hse:mobile:hazard:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'mobileV1R04Read.js:90',
  },
  'hazard/assignable': {
    area: 'mobile', method: 'GET', path: '/hazard/assignable', operation: 'read', mounted: true,
    permission: 'hse:mobile:hazard:assign', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'mobileV1R04Read.js:r27_assignable',
  },
  'hazard/self-list': {
    area: 'mobile', method: 'GET', path: '/hazard/self-list', operation: 'read', mounted: true,
    permission: 'hse:mobile:hazard:view', roles: HAZARD_SELF_VIEW_ROLES.slice(),
    scope: 'SELF_REPORTED_OR_ASSIGNED',
    source: 'mobileV1R04Read.js:r27_self_list',
  },
  'hazard/self/:id': {
    area: 'mobile', method: 'GET', path: '/hazard/self/:id', operation: 'read', mounted: true,
    permission: 'hse:mobile:hazard:view', roles: HAZARD_SELF_VIEW_ROLES.slice(),
    scope: 'SELF_REPORTED_OR_ASSIGNED',
    source: 'mobileV1R04Read.js:r27_self_detail',
  },
  'inductions': {
    area: 'mobile', method: 'GET', path: '/inductions', operation: 'read', mounted: true,
    permission: 'hse:mobile:induction:view', roles: SELF_SERVICE_ROLES.slice(),
    scope: 'SELF',
    source: 'mobileV1R04Read.js:108',
  },
  'edu/status': {
    area: 'mobile', method: 'GET', path: '/edu/status', operation: 'read', mounted: true,
    permission: 'hse:mobile:edu:view', roles: SELF_SERVICE_ROLES.slice(),
    scope: 'SELF',
    source: 'mobileV1R04Read.js:122',
  },
  'summary': {
    area: 'mobile', method: 'GET', path: '/summary', operation: 'read', mounted: true,
    permission: 'hse:mobile:summary:view', roles: SELF_SERVICE_ROLES.slice(),
    scope: 'SELF',
    source: 'mobileV1R04Read.js:130',
  },
  'me': {
    area: 'mobile', method: 'GET', path: '/me', operation: 'read', mounted: true,
    permission: 'hse:mobile:profile:view', roles: SELF_SERVICE_ROLES.slice(),
    scope: 'SELF',
    source: 'mobileV1Profile.js:19',
  },
  'menus': {
    area: 'mobile', method: 'GET', path: '/menus', operation: 'read', mounted: true,
    permission: 'hse:mobile:profile:view', roles: SELF_SERVICE_ROLES.slice(),
    scope: 'SELF',
    source: 'mobileV1Profile.js:72',
  },
  'attachments': {
    area: 'mobile', method: 'POST', path: '/attachments', operation: 'upload', mounted: true,
    permission: 'hse:mobile:attachment:upload', roles: SELF_SERVICE_ROLES.slice(),
    scope: 'STAGING_SELF_UPLOADER',
    source: 'mobileV1Attachments.js:45',
  },
  'attachments/:id/url': {
    area: 'mobile', method: 'GET', path: '/attachments/:id/url', operation: 'read', mounted: true,
    permission: 'hse:mobile:attachment:view', roles: SELF_SERVICE_ROLES.slice(),
    scope: 'ATTACHMENT_ACL_IN_SERVICE',
    source: 'mobileV1Attachments.js:81',
  },
  'activities': {
    area: 'mobile', method: 'POST', path: '/activities', operation: 'submit', mounted: true,
    permission: 'hse:mobile:activity:submit-monthly', anyOfPermissions: ACTIVITY_SUBMIT_ANY.slice(),
    roles: ACTIVITY_SUBMIT_ROLES.slice(),
    scope: 'SELF_TOWN_BY_SERVICE',
    source: 'mobileV1Activities.js:17',
  },
});

/** PC /api/hse/v1 权限矩阵（保持 app.js:436 requireRole('admin','hse_manager') 的角色上限，权限码进一步收口） */
const PC_ROUTE_RBAC_MATRIX = Object.freeze({
  'training/activities': {
    area: 'hse', method: 'GET', path: '/training/activities', operation: 'read', mounted: true,
    permission: 'hse:training:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'ALL_ROWS_WITH_PERMISSION',
    source: 'hseV1AdminRead.js:30',
  },
  'hazard/list': {
    area: 'hse', method: 'GET', path: '/hazard/list', operation: 'read', mounted: true,
    permission: 'hse:hazard:hazards:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js:38',
  },
  'hazard/stats': {
    area: 'hse', method: 'GET', path: '/hazard/stats', operation: 'read', mounted: true,
    permission: 'hse:hazard:statistics:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js (R28 WP-C)',
  },
  'hazard/:id': {
    area: 'hse', method: 'GET', path: '/hazard/:id', operation: 'read', mounted: true,
    permission: 'hse:hazard:hazards:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js',
  },
  // R29：PC 剩余隐患只读/附件/版本/提醒（统一 PG，仅 admin/hse_manager）
  'hazard/:id/attachments': {
    area: 'hse', method: 'GET', path: '/hazard/:id/attachments', operation: 'read', mounted: true,
    permission: 'hse:hazard:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js (R29)',
  },
  'hazard/:id/attachments/:aid/content': {
    area: 'hse', method: 'GET', path: '/hazard/:id/attachments/:aid/content', operation: 'read', mounted: true,
    permission: 'hse:hazard:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ATTACHMENT_ACL_IN_SERVICE',
    source: 'hseV1AdminRead.js (R29)',
  },
  'hazard/:id/versions': {
    area: 'hse', method: 'GET', path: '/hazard/:id/versions', operation: 'read', mounted: true,
    permission: 'hse:hazard:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js (R29)',
  },
  'hazard/reminders/high-risk': {
    area: 'hse', method: 'GET', path: '/hazard/reminders/high-risk', operation: 'read', mounted: true,
    permission: 'hse:hazard:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js (R29)',
  },
  'hazard/reminders/overdue': {
    area: 'hse', method: 'GET', path: '/hazard/reminders/overdue', operation: 'read', mounted: true,
    permission: 'hse:hazard:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js (R29)',
  },
  'hazard/analysis/responsible-overdue': {
    area: 'hse', method: 'GET', path: '/hazard/analysis/responsible-overdue', operation: 'read', mounted: true,
    permission: 'hse:hazard:statistics:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js (R29)',
  },
  'patrol/records': {
    area: 'hse', method: 'GET', path: '/patrol/records', operation: 'read', mounted: true,
    permission: 'hse:site:grid:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'ALL_WITH_TOWNSHIP_FILTER',
    source: 'hseV1AdminRead.js (P06 WP-C)',
  },
  'three-violations': {
    area: 'hse', method: 'GET', path: '/three-violations', operation: 'read', mounted: true,
    permission: 'hse:site:violations:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'ALL_WITH_TOWNSHIP_FILTER',
    source: 'hseV1AdminRead.js (P06 WP-C)',
  },
  'three-violations/:id': {
    area: 'hse', method: 'GET', path: '/three-violations/:id', operation: 'read', mounted: true,
    permission: 'hse:site:violations:view', roles: PRIVILEGED_ROLES.slice(),
    scope: 'PRIVILEGED_ALL_ROWS',
    source: 'hseV1AdminRead.js (P06 WP-C)',
  },
});

function blockedEntry(method, path, permission, pendingDecision, reason) {
  // blocked 项恒 403 短路，roles 仅作矩阵元数据描述；静态从契约推导避免模块加载期依赖 auth.js 具体实现
  let holders = contractRolesWith(permission).filter((r) => r !== 'system_admin');
  if (holders.length === 0) holders = ['admin'];
  return {
    area: 'mobile', method, path, operation: 'write', mounted: false, blocked: true,
    permission, roles: holders,
    scope: 'BLOCKED_FAIL_CLOSED',
    errorCode: 'WRITE_ENDPOINT_BLOCKED',
    pendingDecision,
    reason,
  };
}

/** C-03~C-07 / 业务口径未裁决写端点：明确 fail-closed 403，列入待确认清单（未挂载，亦绝不在守卫层放行） */
const BLOCKED_WRITE_MATRIX = Object.freeze({
  'POST /patrol/records': blockedEntry('POST', '/patrol/records', 'hse:mobile:patrol:submit', 'C-03/C-06', '巡查提交写接口未经批准'),
  'PUT /patrol/records/:id': blockedEntry('PUT', '/patrol/records/:id', 'hse:mobile:patrol:submit', 'C-03/C-06', '巡查修改写接口未经批准'),
  'POST /patrol/records/:id/assign': blockedEntry('POST', '/patrol/records/:id/assign', 'hse:mobile:patrol:assign', 'C-03', '巡查指派审核类写接口未经批准'),
  'POST /patrol/records/:id/rectify': blockedEntry('POST', '/patrol/records/:id/rectify', 'hse:mobile:patrol:rectify', 'C-03/C-05', '巡查整改写接口未经批准'),
  'POST /patrol/records/:id/review': blockedEntry('POST', '/patrol/records/:id/review', 'hse:mobile:patrol:review', 'C-03', '巡查复核写接口未经批准'),
  'POST /training/activities/review': blockedEntry('POST', '/training/activities/review', 'hse:mobile:activity:review', 'C-03', '培训审核权限矩阵未批准'),
  'POST /training/activities/batch': blockedEntry('POST', '/training/activities/batch', 'hse:mobile:activity:submit-monthly', 'C-04', '批量提交上限与全有或全无持久化未裁决'),
  'POST /activities/review': blockedEntry('POST', '/activities/review', 'hse:mobile:activity:review', 'C-03', '活动审核写接口未挂载且未批准'),
  'POST /activities/batch': blockedEntry('POST', '/activities/batch', 'hse:mobile:activity:submit-monthly', 'C-04', '活动批量提交写接口未挂载且未批准'),
  'POST /hazard/report': blockedEntry('POST', '/hazard/report', 'hse:mobile:hazard:report', 'C-05/C-07', '隐患上报主表裁决与写权限未批准'),
  'POST /hazard/:id/assign': blockedEntry('POST', '/hazard/:id/assign', 'hse:mobile:hazard:assign', 'C-03/C-05', '隐患指派写接口未批准'),
  'POST /hazard/:id/rectify': blockedEntry('POST', '/hazard/:id/rectify', 'hse:mobile:hazard:rectify', 'C-03/C-05', '隐患整改提交写接口未批准'),
  'POST /hazard/:id/review': blockedEntry('POST', '/hazard/:id/review', 'hse:mobile:hazard:review', 'C-03', '隐患复查/关闭写接口未批准'),
  'POST /three-violations': blockedEntry('POST', '/three-violations', 'hse:site:violations:create', 'C-06/C-07', '三违新建写接口未批准'),
  'PUT /three-violations/:id': blockedEntry('PUT', '/three-violations/:id', 'hse:site:violations:update', 'C-06/C-07', '三违修改写接口未批准'),
  'POST /three-violations/:id/review': blockedEntry('POST', '/three-violations/:id/review', 'hse:site:violations:update', 'C-03/C-06', '三违审核/责任归属写接口未批准'),
});

/** P06 规划接口建议权限映射（未挂载规划项，仅供集成区/WP-C 接线参考，apiPermissionGuard 不放行未挂载项） */
const P06_PLANNED_ROUTE_MAP = Object.freeze([
  { area: 'mobile', method: 'GET', path: '/patrol/records', status: 'MOUNTED', permission: 'hse:mobile:patrol:view', operation: 'read', scope: 'PRIVILEGED_ALL_ELSE_SELF' },
  { area: 'mobile', method: 'GET', path: '/three-violations', status: 'MOUNTED', permission: 'hse:mobile:patrol:view', operation: 'read', scope: 'PRIVILEGED_ALL_ELSE_SELF' },
  { area: 'mobile', method: 'GET', path: '/inductions', status: 'MOUNTED', permission: 'hse:mobile:induction:view', operation: 'read', scope: 'SELF' },
  { area: 'mobile', method: 'GET', path: '/edu/status', status: 'MOUNTED', permission: 'hse:mobile:edu:view', operation: 'read', scope: 'SELF' },
  { area: 'mobile', method: 'POST', path: '/patrol/records', status: 'BLOCKED_NOT_MOUNTED', permission: 'hse:mobile:patrol:submit', operation: 'write', scope: 'BLOCKED_FAIL_CLOSED', pendingDecision: 'C-03/C-06' },
  { area: 'mobile', method: 'POST', path: '/three-violations', status: 'BLOCKED_NOT_MOUNTED', permission: 'hse:site:violations:create', operation: 'write', scope: 'BLOCKED_FAIL_CLOSED', pendingDecision: 'C-06/C-07' },
  { area: 'hse', method: 'GET', path: '/patrol/records', status: 'MOUNTED', permission: 'hse:site:grid:view', suggestedRoles: ['admin', 'hse_manager'], operation: 'read', scope: 'ALL_WITH_TOWNSHIP_FILTER', note: 'P06 WP-C 已挂载（admin/hse_manager）；若开放给乡镇/生产执行角色须先落地服务端乡镇映射' },
  { area: 'hse', method: 'GET', path: '/three-violations', status: 'MOUNTED', permission: 'hse:site:violations:view', suggestedRoles: ['admin', 'hse_manager'], operation: 'read', scope: 'ALL_WITH_TOWNSHIP_FILTER', note: 'P06 WP-C 已挂载（admin/hse_manager）；建议仍限 admin/hse_manager 直至乡镇映射批准' },
  { area: 'hse', method: 'GET', path: '/three-violations/:id', status: 'MOUNTED', permission: 'hse:site:violations:view', suggestedRoles: ['admin', 'hse_manager'], operation: 'read', scope: 'PRIVILEGED_ALL_ROWS', note: 'P06 WP-C 已挂载（admin/hse_manager）' },
  { area: 'hse', method: 'GET', path: '/inductions', status: 'PLANNED_SUGGESTED_NOT_MOUNTED', permission: 'hse:personnel:employees:view', suggestedRoles: ['admin', 'hse_manager'], operation: 'read', scope: 'ALL_ROWS_WITH_PERMISSION', note: '入职台账管理端查询建议码；若仅本业务台账视图可另议专用码' },
  { area: 'hse', method: 'GET', path: '/edu/status', status: 'PLANNED_SUGGESTED_NOT_MOUNTED', permission: 'hse:training:view', suggestedRoles: ['admin', 'hse_manager'], operation: 'read', scope: 'ALL_ROWS_WITH_PERMISSION', note: 'PC 三级教育状态只读建议复用 hse:training:view' },
  { area: 'hse', method: 'POST', path: '/patrol/records', status: 'BLOCKED_NOT_MOUNTED', permission: 'hse:site:grid:create', operation: 'write', scope: 'BLOCKED_FAIL_CLOSED', pendingDecision: 'C-03' },
  { area: 'hse', method: 'POST', path: '/three-violations', status: 'BLOCKED_NOT_MOUNTED', permission: 'hse:site:violations:create', operation: 'write', scope: 'BLOCKED_FAIL_CLOSED', pendingDecision: 'C-06/C-07' },
]);

// ── 模块加载期矩阵自检（配置错误立即抛错，绝不带病上线） ──
function assertValidMatrix(name, matrix) {
  for (const [key, entry] of Object.entries(matrix)) {
    if (typeof entry.permission !== 'string' || !FORMAL_CODE_RE.test(entry.permission)) {
      throw new Error(`[routeRbac] ${name}.${key} permission 非正式权限码: ` + String(entry.permission));
    }
    if (!Array.isArray(entry.roles) || entry.roles.length === 0) {
      throw new Error(`[routeRbac] ${name}.${key} roles 为空`);
    }
    for (const r of entry.roles) {
      if (!VALID_ROLES.includes(r)) {
        throw new Error(`[routeRbac] ${name}.${key} 含未知/无效角色`);
      }
      const codes = entry.anyOfPermissions || [entry.permission];
      if (!roleHasAnyCode(r, codes)) {
        throw new Error(`[routeRbac] ${name}.${key} 角色 ${r} 不具备声明权限码`);
      }
    }
    if (typeof entry.scope !== 'string' || !entry.scope || entry.scope === 'ALL_AUTHENTICATED') {
      throw new Error(`[routeRbac] ${name}.${key} scope 含糊或缺失`);
    }
  }
}
function assertAllMatrices() {
  assertValidMatrix('ROUTE_RBAC_MATRIX', ROUTE_RBAC_MATRIX);
  assertValidMatrix('PC_ROUTE_RBAC_MATRIX', PC_ROUTE_RBAC_MATRIX);
  assertValidMatrix('BLOCKED_WRITE_MATRIX', BLOCKED_WRITE_MATRIX);
}

function ensureUnifiedInitialized() {
  if (unifiedInitialized) return;
  buildUnifiedPermissionMap();
  assertAllMatrices();
  unifiedInitialized = true;
}

// 统一权限 map 构建与矩阵自检延迟到首次守卫请求执行（同进程内只执行一次并缓存）。
// 原因：app.js 加载 mobileV1 会同步 require 本模块，而部分无关路由单测会 mock middleware/auth（空或部分 ROLE_PERMISSIONS_MAP）；
// 延迟自检保证真实运行时任何受保护请求前必完成全量自检（异常一律 fail-closed 403），同时不阻断无关单测加载 app.js。

/** 深拷贝冻结 roles 数组，保持矩阵只读 */
for (const m of [ROUTE_RBAC_MATRIX, PC_ROUTE_RBAC_MATRIX, BLOCKED_WRITE_MATRIX]) {
  for (const entry of Object.values(m)) {
    Object.freeze(entry.roles);
    if (entry.anyOfPermissions) Object.freeze(entry.anyOfPermissions);
    Object.freeze(entry);
  }
}

/**
 * 统一 RBAC + 权限码裁决核心。
 * 返回 { allowed: boolean, status: number, body: object }
 */
function evaluateEntryAccess(entry, req) {
  const user = req.user && typeof req.user === 'object' ? req.user : null;
  const actor = req.actor && typeof req.actor === 'object' ? req.actor : null;

  if (!user && !actor) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '当前角色无权访问该接口' },
    };
  }

  const userRole = user && typeof user.role === 'string' && user.role ? user.role : null;
  const actorRole = actor && typeof actor.role === 'string' && actor.role ? actor.role : null;

  // req.user（authMiddleware 库内最新）与 req.actor（mobileAuthGuard 库内最新）同时存在却冲突 → fail-closed
  if (userRole && actorRole && userRole !== actorRole) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '身份角色上下文不一致' },
    };
  }
  if (user && user.id != null && actor && actor.userId != null && Number(user.id) !== Number(actor.userId)) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '身份主体上下文不一致' },
    };
  }

  const role = userRole || actorRole;
  if (!role || !Object.prototype.hasOwnProperty.call(UNIFIED_PERMISSION_MAP, role) || !entry.roles.includes(role)) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '当前角色无权访问该接口' },
    };
  }

  // 复用 auth.js createPermissionMiddleware 生成的权限中间件判定权限码（不另造认证体系）
  const codes = Array.isArray(entry.anyOfPermissions) && entry.anyOfPermissions.length > 0
    ? entry.anyOfPermissions
    : [entry.permission];

  const proxyReq = Object.create(req);
  proxyReq.user = {
    id: user && user.id != null ? user.id : actor && actor.userId,
    username: (user && user.username) || (actor && actor.username),
    role,
  };

  let permissionPassed = false;
  for (const code of codes) {
    if (typeof code !== 'string' || !FORMAL_CODE_RE.test(code)) continue;
    const checkMw = unifiedPermMw.requirePermission(code);
    const captureRes = {
      statusCode: 200,
      body: null,
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    };
    let passed = false;
    checkMw(proxyReq, captureRes, () => { passed = true; });
    if (passed) { permissionPassed = true; break; }
  }

  if (!permissionPassed) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '当前角色缺少访问该接口所需权限' },
    };
  }

  return { allowed: true, status: 200, body: null };
}

function sendForbidden(res, decision) {
  return res.status(decision.status || 403).json(decision.body);
}

/**
 * 路由级 RBAC 中间件工厂（保持 P05 导出签名兼容）。
 * 支持 ROUTE_RBAC_MATRIX 键、PC_ROUTE_RBAC_MATRIX 键（前缀 'hse-v1:' 或直接唯一键名）及 BLOCKED_WRITE_MATRIX 键。
 */
function findMatrixEntry(routeKey) {
  if (Object.prototype.hasOwnProperty.call(ROUTE_RBAC_MATRIX, routeKey)) return ROUTE_RBAC_MATRIX[routeKey];
  if (typeof routeKey === 'string' && routeKey.startsWith('hse-v1:')) {
    const k = routeKey.slice('hse-v1:'.length);
    if (Object.prototype.hasOwnProperty.call(PC_ROUTE_RBAC_MATRIX, k)) return PC_ROUTE_RBAC_MATRIX[k];
  }
  if (Object.prototype.hasOwnProperty.call(PC_ROUTE_RBAC_MATRIX, routeKey)) return PC_ROUTE_RBAC_MATRIX[routeKey];
  if (Object.prototype.hasOwnProperty.call(BLOCKED_WRITE_MATRIX, routeKey)) return BLOCKED_WRITE_MATRIX[routeKey];
  const bizHit = BIZ_CONTRACT_COVERAGE.mobile.find((e) => e.routeKey === routeKey)
    || BIZ_CONTRACT_COVERAGE.hse.find((e) => e.routeKey === routeKey);
  return bizHit || null;
}

function requireRouteAccess(routeKey) {
  const entry = findMatrixEntry(routeKey);
  if (!entry) {
    // 矩阵遗漏 = 配置错误，启动期即暴露，不允许默认放行
    throw new Error('[routeRbac] 权限矩阵缺少路由定义: ' + routeKey);
  }
  return function routeRbacMiddleware(req, res, next) {
    try { ensureUnifiedInitialized(); } catch (_e) {
      return sendForbidden(res, { status: 403, body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '权限配置校验未通过' } });
    }
    if (entry.blocked) {
      return res.status(403).json({
        ok: false, success: false, code: 403,
        errorCode: entry.errorCode || 'WRITE_ENDPOINT_BLOCKED',
        message: '该写接口业务规则未获批准，禁止访问',
      });
    }
    if (!isEntryFeatureEnabled(entry)) {
      return res.status(403).json(featureDisabledPayload(entry));
    }
    const decision = evaluateEntryAccess(entry, req);
    if (!decision.allowed) return sendForbidden(res, decision);
    return next();
  };
}

/** PC /api/hse/v1 路由级权限码守卫（键名如 'training/activities'、'hazard/list'、'hazard/:id'） */
function requirePcRouteAccess(pcRouteKey) {
  if (!Object.prototype.hasOwnProperty.call(PC_ROUTE_RBAC_MATRIX, pcRouteKey)) {
    throw new Error('[routeRbac] PC 权限矩阵缺少路由定义: ' + pcRouteKey);
  }
  return requireRouteAccess('hse-v1:' + pcRouteKey);
}

// ── R05 集成接线：WP-B 业务写/只读契约纳入统一守卫（不改动原 P06 矩阵键数，默认开关 OFF fail-closed） ──
const { ALL_BIZ_ROUTE_CONTRACT } = require('./bizWriteRouteContract');
const BIZ_CONTRACT_COVERAGE = { mobile: [], hse: [] };
for (const e of ALL_BIZ_ROUTE_CONTRACT) {
  BIZ_CONTRACT_COVERAGE[e.area].push(Object.freeze({
    ...e,
    roles: Object.freeze(e.roles.slice()),
    mounted: true,
    source: 'r05-bizWriteRouteContract',
  }));
}
Object.freeze(BIZ_CONTRACT_COVERAGE.mobile);
Object.freeze(BIZ_CONTRACT_COVERAGE.hse);

function isEntryFeatureEnabled(entry) {
  if (!entry || !entry.featureFlag) return true;
  return process.env[entry.featureFlag] === 'true';
}

function featureDisabledPayload(entry) {
  return {
    ok: false, success: false, code: 403,
    errorCode: 'WRITE_ENDPOINT_BLOCKED',
    disabledErrorCode: 'WRITE_ENDPOINT_BLOCKED',
    reason: 'WRITE_FEATURE_DISABLED',
    featureFlag: entry.featureFlag || null,
    message: `该业务写接口功能开关未开启（${entry.featureFlag}，fail-closed）`,
  };
}

// ── apiPermissionGuard：按 method + 挂载相对路径匹配的覆盖表匹配器 ──

function countLiteralSegments(p) {
  return p.split('/').filter((s) => s && !s.startsWith(':')).length;
}

function sortBySpecificity(list) {
  return list.slice().sort((a, b) => {
    if (a.path.length !== b.path.length) {
      // 先比字面段数（hazard/list 优先于 hazard/:id），再比段数
      const la = countLiteralSegments(a.path);
      const lb = countLiteralSegments(b.path);
      if (la !== lb) return lb - la;
    }
    return b.path.length - a.path.length;
  });
}

const MOUNTED_COVERAGE = Object.freeze({
  mobile: Object.freeze(sortBySpecificity([...Object.values(ROUTE_RBAC_MATRIX).filter((e) => e.mounted), ...BIZ_CONTRACT_COVERAGE.mobile])),
  hse: Object.freeze(sortBySpecificity([...Object.values(PC_ROUTE_RBAC_MATRIX).filter((e) => e.mounted), ...BIZ_CONTRACT_COVERAGE.hse])),
});

const BLOCKED_WRITE_LIST = Object.freeze({
  mobile: Object.freeze(sortBySpecificity(Object.values(BLOCKED_WRITE_MATRIX))),
  hse: Object.freeze([]),
});

function normalizeSubPath(p) {
  const clean = String(p || '').split('?')[0].replace(/\/+/g, '/').replace(/\/+$/, '');
  if (!clean || clean === '/') return '/';
  return clean.startsWith('/') ? clean : '/' + clean;
}

function matchRoutePattern(pattern, subPath) {
  const patSegs = pattern === '/' ? [] : pattern.slice(1).split('/');
  const subSegs = subPath === '/' ? [] : subPath.slice(1).split('/');
  if (patSegs.length !== subSegs.length) return false;
  for (let i = 0; i < patSegs.length; i++) {
    if (patSegs[i].startsWith(':')) {
      if (!subSegs[i]) return false;
    } else if (patSegs[i] !== subSegs[i]) {
      return false;
    }
  }
  return true;
}

const AREA_PREFIXES = [
  { prefix: '/api/mobile/v1', area: 'mobile' },
  { prefix: '/mobile/v1', area: 'mobile' },
  { prefix: '/api/hse/v1', area: 'hse' },
  { prefix: '/hse/v1', area: 'hse' },
];

function resolveAreaAndSubPath(req) {
  const rawUrl = String(req.originalUrl || '').split('?')[0];
  for (const item of AREA_PREFIXES) {
    if (rawUrl === item.prefix || rawUrl.startsWith(item.prefix + '/')) {
      return { area: item.area, subPath: normalizeSubPath(rawUrl.slice(item.prefix.length)) };
    }
  }
  const base = String(req.baseUrl || '');
  for (const item of AREA_PREFIXES) {
    if (base === item.prefix || base.endsWith(item.prefix)) {
      return { area: item.area, subPath: normalizeSubPath(req.path || req.url || '/') };
    }
  }
  return { area: null, subPath: '' };
}

function forbiddenPayload(errorCode, message) {
  return { ok: false, success: false, code: 403, errorCode, message };
}

/**
 * 路由级统一兜底权限守卫。
 * 建议挂载：
 *   - server/routes/mobileV1.js：router.use(mobileAuthGuard); router.use(apiPermissionGuard);（第 12 行之后）
 *   - /api/hse/v1：在 authMiddleware 之后挂载 apiPermissionGuard（或路由级 requirePcRouteAccess）
 */
function apiPermissionGuard(req, res, next) {
  if (req.method === 'OPTIONS') return next();
  try { ensureUnifiedInitialized(); } catch (_e) {
    return res.status(403).json(forbiddenPayload('ROLE_NOT_PERMITTED', '权限配置校验未通过'));
  }

  const { area, subPath } = resolveAreaAndSubPath(req);
  if (!area) {
    return res.status(403).json(forbiddenPayload('ROUTE_NOT_IN_PERMISSION_MATRIX', '接口未在权限覆盖表登记（fail-closed）'));
  }

  const method = String(req.method || 'GET').toUpperCase();
  const mounted = MOUNTED_COVERAGE[area] || [];
  const blockedList = BLOCKED_WRITE_LIST[area] || [];

  // 1. 精确匹配已挂载 (method, path)（含 R05 功能开关门控的业务闭环路由：开关 OFF 恒 403 WRITE_ENDPOINT_BLOCKED）
  const hit = mounted.find((e) => e.method === method && matchRoutePattern(e.path, subPath));
  if (hit) {
    if (!isEntryFeatureEnabled(hit)) {
      return res.status(403).json(featureDisabledPayload(hit));
    }
    const decision = evaluateEntryAccess(hit, req);
    if (!decision.allowed) return sendForbidden(res, decision);
    return next();
  }

  // 2. 显式 BLOCKED 写端点（未被已挂载路由接管的未批准写端点恒 403）
  const blockedHit = blockedList.find((e) => e.method === method && matchRoutePattern(e.path, subPath));
  if (blockedHit) {
    return res.status(403).json(forbiddenPayload(blockedHit.errorCode, '该写接口业务规则未获批准，禁止访问'));
  }

  // 3. 路径已登记但方法未挂载（尤其非 GET 写方法）：fail-closed 403，防止写接口绕过矩阵或状态码契约被误改
  const pathRegistered = mounted.some((e) => matchRoutePattern(e.path, subPath)) ||
    blockedList.some((e) => matchRoutePattern(e.path, subPath));
  if (pathRegistered) {
    const isWriteMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    return res.status(403).json(forbiddenPayload(
      isWriteMethod ? 'WRITE_ENDPOINT_BLOCKED' : 'METHOD_NOT_IN_PERMISSION_MATRIX',
      isWriteMethod ? '该路径写方法未开放（fail-closed）' : '该路径请求方法未在权限矩阵登记'
    ));
  }

  // 4. 未登记路径：fail-closed 403
  return res.status(403).json(forbiddenPayload('ROUTE_NOT_IN_PERMISSION_MATRIX', '接口未在权限覆盖表登记（fail-closed）'));
}

module.exports = {
  ROUTE_RBAC_MATRIX,
  PC_ROUTE_RBAC_MATRIX,
  BLOCKED_WRITE_MATRIX,
  P06_PLANNED_ROUTE_MAP,
  MODULE_DEFINED_PERMISSIONS,
  requireRouteAccess,
  requirePcRouteAccess,
  apiPermissionGuard,
  rolesWith,
  unifiedRolesWith,
  PRIVILEGED_ROLES,
  PATROL_VIEW_ROLES,
  ACTIVITY_VIEW_ROLES,
  SELF_SERVICE_ROLES,
};

Object.defineProperty(module.exports, 'UNIFIED_PERMISSION_MAP', {
  enumerable: true,
  get() {
    ensureUnifiedInitialized();
    return UNIFIED_PERMISSION_MAP;
  },
});
