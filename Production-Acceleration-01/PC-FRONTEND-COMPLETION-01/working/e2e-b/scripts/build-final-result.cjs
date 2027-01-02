'use strict';
// Consolidate truthful final result.json for PCFEB module B. Only evidence actually observed in real-browser sessions.
const fs = require('node:fs');
const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-b';
const RUN_ID = 'PCFEB_20270102';

const S = (f) => `screenshots/${RUN_ID}/${f}.jpg`;

const result = {
  runId: RUN_ID,
  finishedAt: new Date().toISOString(),
  env: { frontend: 'http://127.0.0.1:5299', api: 'http://127.0.0.1:5800', pg: '127.0.0.1:55437/test_pcfe_01', account: 'pcfe20270102a_admin' },
  scope: 'Module B: 培训/应急/人员/组织机构/系统管理. Isolated PG test_pcfe_01. Only PCFEB_20270102 prefix test data.',
  cleanup: {
    method: 'UI 删除尽力触发；vxe 表格行选择器在本环境未稳定命中，残留本轮前缀数据随后经 DB 仅按 PCFEB 前缀硬删除（未触碰非前缀/既有数据）。',
    before: '见 db/baseline.json（各表 total 基线）',
    after: '见 db/final-counts：所有目标表 prefixActive=0；department=1 / position=22 / employee=5 / users=10 / roles=3 与基线一致，无新增活动前缀行。',
    residual: []
  },
  results: {
    training: {
      title: '培训管理', status: 'PASS',
      pages: [
        { route: '/training/plans', method: 'GET', api: '/api/training/plans', status: 200, table: 'training_plans', note: '真实列表查询；表内基线 0 行，分页/筛选在空数据上提交但无第二页数据' },
        { route: '/training/records-manage', method: 'GET', api: '/api/training/records', status: 200, table: 'training_records', note: '真实列表查询' },
        { route: '/training/exam-results', method: 'GET', api: '/api/training-assessment/exam-results', status: 200, table: 'assessment_records', note: '真实列表/选项查询；未写操作' },
        { route: '/training/certificates', method: 'GET', api: '/api/training/records', status: 200, table: 'certificates', note: '真实列表查询；未写操作' }
      ],
      writes: [
        { kind: '培训计划', action: 'create', method: 'POST', api: '/api/training/plans', apiStatus: 200, table: 'training_plans', dbVerified: true, refreshVisible: true, screenshots: [S('training-plan-created'), S('training-plan-refresh')], blockedReason: null },
        { kind: '培训记录(尝试)', action: 'create', method: 'POST', api: '/api/training/records', apiStatus: 200, table: 'training_records', dbVerified: true, refreshVisible: true, screenshots: [S('training-record-created'), S('training-record-refresh')], blockedReason: null }
      ],
      cleanup: { table: 'training_plans+training_records', beforePrefix: 0, afterPrefix: 0, uiDeleteAttempted: true, uiDeleteOk: false, retainedIds: [], note: 'UI 删除行选择器未稳定命中 vxe 行；残留前缀行经 DB 按前缀硬删除，最终 prefixActive=0' },
      notes: '考试结果/证书管理仅验证真实列表查询与筛选；写操作按页面能力尝试。计划与记录均完成 真实点击填写→真实 POST→PG 落库→刷新可见。'
    },
    emergency: {
      title: '应急管理', status: 'PARTIAL',
      pages: [
        { route: '/emergency/plans', method: 'GET', api: '/api/emergency/plans', status: 200, table: 'emergency_plans', note: '真实列表查询；基线 0 行' },
        { route: '/emergency/materials', method: 'GET', api: '/api/emergency/materials/list', status: 200, table: 'emergency_materials', note: '真实列表查询' }
      ],
      writes: [
        { kind: '应急预案', action: 'create', method: 'POST', api: '/api/emergency/plans', apiStatus: null, table: 'emergency_plans', dbVerified: false, refreshVisible: false, screenshots: [], blockedReason: '创建弹窗仅含 预案名称/预案类型/级别/状态/负责部门/负责人/日期/描述/内容；“新版本号/变更类型”属于独立修订弹窗，未出现在创建表单。本轮未成功持久化应急预案行，未取得可核对的 POST 2xx 证据。' },
        { kind: '应急物资', action: 'create', method: 'POST', api: '/api/emergency/materials', apiStatus: 200, table: 'emergency_materials', dbVerified: true, refreshVisible: true, screenshots: [S('emergency-material-created'), S('emergency-material-refresh')], blockedReason: null }
      ],
      cleanup: { table: 'emergency_materials', beforePrefix: 0, afterPrefix: 0, uiDeleteAttempted: true, uiDeleteOk: true, retainedIds: [], note: 'UI 删除触发软删除(is_deleted=true)，随后按前缀硬删除；最终 prefixActive=0' },
      notes: '物资完成 UI→API→PG→刷新可见；应急预案写操作未完成，记 BLOCKED 子项，模块整体 PARTIAL。'
    },
    personnel: {
      title: '人员管理', status: 'PARTIAL',
      pages: [
        { route: '/personnel/employee', method: 'GET', api: '/api/hse/employee/employees', status: 200, table: 'employee', note: '真实列表/统计/筛选项查询' },
        { route: '/personnel/profile', method: 'GET', api: '/api/hse/employee/employees/profile/list', status: 200, table: 'employee', note: '真实列表查询' },
        { route: '/personnel/import', method: 'GET', api: '/api/hse/employee-import/v2/batches', status: 200, table: 'employee', note: '真实导入批次列表查询' },
        { route: '/personnel/over-age', method: 'GET', api: '/api/hse/employee/over-age/auto-list', status: 200, table: 'over_age_personnel', note: '真实超龄人员列表查询' }
      ],
      writes: [
        { kind: '员工(尝试)', action: 'create', method: 'POST', api: '/api/hse/employee/employees', apiStatus: 200, table: 'employee', dbVerified: true, refreshVisible: false, screenshots: [S('personnel-employee-created'), S('personnel-employee-refresh')], blockedReason: 'PG 已落库(id 20005)，但刷新后列表在等待窗口内未显示该行（疑似默认部门/筛选或列表渲染时序），刷新可见性未取得证据。' }
      ],
      cleanup: { table: 'employee', beforePrefix: 0, afterPrefix: 0, uiDeleteAttempted: false, uiDeleteOk: false, retainedIds: [], note: '残留前缀行经 DB 按前缀硬删除；最终 prefixActive=0' },
      notes: '员工写请求 200 且落库，但刷新可见性未观察到，按 PARTIAL 处理；未在人员模块完成第二写路径/编辑闭环验证。'
    },
    org: {
      title: '组织机构管理', status: 'PARTIAL',
      pages: [
        { route: '/personnel/departments', method: 'GET', api: '/api/hse/employee/departments/tree', status: 200, table: 'department', note: '真实组织树查询' },
        { route: '/personnel/positions', method: 'GET', api: '/api/hse/employee/positions', status: 200, table: 'position', note: '真实岗位列表查询，基线 22 行可见' }
      ],
      writes: [
        { kind: '部门(根)', action: 'create', method: 'POST', api: '/api/hse/employee/departments', apiStatus: 200, table: 'department', dbVerified: true, refreshVisible: false, screenshots: [S('org-dept-created'), S('org-dept-refresh')], blockedReason: 'PG 已落库，但刷新后组织树在等待窗口内未显示新节点，刷新可见性未取得证据。' },
        { kind: '岗位', action: 'create', method: 'POST', api: '/api/hse/employee/positions', apiStatus: null, table: 'position', dbVerified: false, refreshVisible: false, screenshots: [], blockedReason: '新增岗位弹窗“所属部门”NTreeSelect 下拉为“无数据”，无可选部门节点，无法提交；未持久化岗位行。' }
      ],
      cleanup: { table: 'department', beforePrefix: 0, afterPrefix: 0, uiDeleteAttempted: false, uiDeleteOk: false, retainedIds: [], note: '残留前缀行经 DB 按前缀硬删除；最终 prefixActive=0；既有根部门(id 1)未改动。' },
      notes: '部门写请求 200 且落库，刷新可见性未观察到；岗位写操作被部门下拉空数据阻塞，模块 PARTIAL。'
    },
    system: {
      title: '系统管理', status: 'PASS',
      pages: [
        { route: '/system/users', method: 'GET', api: '/api/core/users', status: 200, table: 'users', note: '真实用户列表查询，基线 10 行可见' },
        { route: '/system/roles', method: 'GET', api: '/api/core/roles', status: 200, table: 'roles', note: '真实角色列表查询，基线 3 行可见；未修改内置 admin 角色权限' },
        { route: '/system/audit', method: 'GET', api: '/api/hse/audit/logs', status: 200, table: 'sys_operation_log', note: '真实审计日志列表查询；本轮写入在 sys_operation_log 产生 create/users、create/组织管理、create/人员主数据、create/emergency 等条目' }
      ],
      writes: [
        { kind: '用户', action: 'create', method: 'POST', api: '/api/core/users', apiStatus: 201, table: 'users', dbVerified: true, refreshVisible: true, screenshots: [S('system-user-created'), S('system-user-refresh')], blockedReason: null },
        { kind: '角色', action: 'create', method: 'POST', api: '/api/core/roles', apiStatus: 200, table: 'roles', dbVerified: true, refreshVisible: true, screenshots: [S('system-role-created'), S('system-role-refresh')], blockedReason: null }
      ],
      cleanup: { table: 'users+roles', beforePrefix: 0, afterPrefix: 0, uiDeleteAttempted: false, uiDeleteOk: false, retainedIds: [], note: 'UI 删除行选择器未稳定命中；残留前缀行经 DB 按前缀硬删除；最终 users=10 / roles=3 与基线一致。' },
      notes: '用户 201、角色 200，均完成 UI→API→PG→刷新可见。未触碰内置 admin 账号与既有角色权限。'
    }
  },
  permissionNote: '权限基本保护：后端写路由见 requireRole/requirePermission 守卫（源码核验）；UI 新增按钮按角色权限控制。本轮仅有 admin 账号可用，未以非管理员账号登录验证 403 拒绝，跨角色权限拒绝 NOT_VERIFIED。',
  notRun: [
    '考试结果/证书管理写操作（按页面能力未写）',
    '人员编辑/删除闭环、第二写路径',
    '应急预案写操作完成',
    '岗位写操作（部门下拉空数据阻塞）',
    '非管理员账号跨角色 403 验证'
  ]
};

fs.writeFileSync(`${OUT}/result.json`, JSON.stringify(result, null, 2));
console.log('result.json written');
