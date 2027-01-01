const fs = require('fs');
const path = require('path');
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'raw-inventory.json'), 'utf8'));

const REPO = 'F:\\hse-production-acceleration-01\\worktrees\\business-integration-frontend-01';
const appJs = fs.readFileSync(path.join(REPO, 'server', 'app.js'), 'utf8');

// ---- resolve mount prefixes: const X = require('./routes/yyy'); app.use('/prefix', X) ----
const constRe = /const\s+([A-Za-z0-9_$]+)\s*=\s*require\(['"]\.\/routes\/([^'"]+)['"]\)/g;
const varToRoute = {};
let cm;
while ((cm = constRe.exec(appJs))) varToRoute[cm[1]] = 'routes/' + cm[2] + '.js';
// also inline require('./routes/x')
const prefixByFile = {};
for (const m of raw.mounts) {
  let file = null;
  if (m.require && m.require.startsWith('./routes/')) file = m.require.replace(/^\.\//, 'routes/') + '.js';
  else if (m.require && varToRoute[m.require]) file = varToRoute[m.require];
  if (file) prefixByFile[file] = prefixByFile[file] || [];
  if (file) prefixByFile[file].push(m.prefix);
}

const endpointsByFile = {};
for (const e of raw.endpoints) (endpointsByFile[e.file] = endpointsByFile[e.file] || []).push(e);

// nested inheritance: routes/<seg>/x.js inherits prefix of routes/<seg>.js
function inheritPrefixes(file) {
  const rel = file.replace(/\\/g, '/');
  const parts = rel.split('/');
  if (parts[0] === 'routes' && parts.length > 2) {
    const parent = 'routes/' + parts[1] + '.js';
    if (prefixByFile[parent] && !prefixByFile[file]) prefixByFile[file] = prefixByFile[parent];
  }
}
for (const f of Object.keys(endpointsByFile)) inheritPrefixes(f);

// tables flattened
const tableByFile = raw.tables;
const allTables = {};
for (const [f, ts] of Object.entries(tableByFile)) for (const t of ts) (allTables[t] = allTables[t] || new Set()).add(f);

// test files grouped
const allTests = raw.tests.__tests__.concat(raw.tests.tests || [], raw.tests.test || []);

function matchTests(keywords) {
  const kws = Array.isArray(keywords) ? keywords : [keywords];
  return allTests.filter(t => kws.some(k => t.toLowerCase().includes(k.toLowerCase())));
}

// controller/service files matching keywords
function matchFiles(list, kws) {
  return list.filter(f => kws.some(k => f.toLowerCase().includes(k.toLowerCase())));
}

// Module configuration. routeFiles are paths under server/routes (relative).
const modules = [
  {
    module: '人员管理（员工主数据 / 花名册 / 组织岗位）',
    routeFiles: ['routes/personnel.js', 'routes/over-age-personnel.js', 'routes/hse-employee.js', 'routes/hse-employee/employee.js', 'routes/hse-employee/assignment.js', 'routes/hse-employee/certificates.js', 'routes/hse-employee/history.js', 'routes/hse-employee/import.js', 'routes/hse-employee/org-tree.js', 'routes/hse-employee/over-age.js', 'routes/hse-employee/position.js', 'routes/hse-employee/profile-center.js', 'routes/hse-employee/safety-profiles.js', 'routes/hse-employee/selector.js', 'routes/hse-employee/trainings.js', 'routes/hse-employee-import-v2/main.js', 'routes/hse-roster-import/main.js', 'routes/over-age-personnel.js'],
    csKws: ['employeeService', 'employeeProfileService', 'employeeImportService', 'employeeImportV2Service', 'employeeAssignmentService', 'employeeCertificateService', 'employeeHistoryService', 'employeeSelectorService', 'overAgeService', 'rosterImportService', 'orgTreeService', 'positionService', 'employeeResolver', 'authenticatedEmployeeResolver', 'currentEmployeeContext'],
    tableKws: ['personnel', 'employee', 'position', 'department', 'certificate', 'over_age_personnel', 'employee_import_batch', 'employee_import_pending', 'hse_employee_org', 'hse_employee_relation', 'hse_operation_unit', 'hse_org_unit', 'hse_position_alias', 'employee_safety_profile', 'employee_certificate', 'employee_assignment', 'position_safety_profile'],
    testKws: ['employee', 'personnel', 'roster', 'over-age', 'overage', 'hse-employee', 'selector', 'assignment', 'certificate', 'org-tree'],
    note: '员工主数据 CRUD、花名册导入、组织/岗位/任职/证书；身份证/手机号加密（middleware/encryption）；组织范围收敛见 middleware/orgScope.js 与 services/employeeResolver.js。'
  },
  {
    module: '隐患排查（隐患登记 / 列表 / 详情）',
    routeFiles: ['routes/hazards.js', 'routes/hazards/main.js'],
    csKws: ['hazardService', 'hazardScope', 'hazardStatusVocab', 'hazardController'],
    tableKws: ['hazards', 'hazard_attachments', 'hazard_versions', 'hazard_record', 'rectification_task', 'rectification_action', 'review_record'],
    testKws: ['hazard', 'hazards'],
    note: '隐患主表 hazards；标准四态 discovered/processing/pending_review/closed（services/hazardStatusVocab.js）；数据范围收敛 services/hazardScope.js（responsible_dept_id 子树）。'
  },
  {
    module: '隐患整改（整改闭环中心）',
    routeFiles: ['routes/hse-hazard-rectification/main.js'],
    csKws: ['hazardRectificationService', 'hazardRectificationController'],
    tableKws: ['hse_rectifications', 'hazard_record', 'rectification_task', 'rectification_action', 'review_record', 'hse_rectification_evaluation'],
    testKws: ['hazard-rectification', 'rectification'],
    note: '独立隐患整改闭环中心路由 /api/hse/hazard-rectification；与 hazards 主表通过 hse_rectifications 关联。'
  },
  {
    module: '复查验收（复查 / 关闭 / 状态流转）',
    routeFiles: ['routes/hazards/main.js', 'routes/hse-hazard-rectification/main.js'],
    csKws: ['hazardService', 'hazardRectificationService', 'hazardStatusVocab'],
    tableKws: ['hazards', 'hazard_versions', 'review_record', 'hse_rectification_evaluation'],
    testKws: ['hazard-state-guard', 'hazard-safe-closure', 'hazardTransitionAudit', 'hazardOrgAttribution', 'hazardProductionScope', 'hazardResolvedMapping', 'hazard-edit-delete-boundary', 'fix09-hazard'],
    note: '复查/关闭为高危流转，独立权限码 hse:hazard:review / hse:hazard:close（middleware/auth.js 352）；状态守卫与审计见 hazard-state-guard、hazardTransitionAudit 测试。'
  },
  {
    module: '安全事故（事故登记 / 调查 / 整改 / 附件）',
    routeFiles: ['routes/accidents/main.js', 'routes/hse-accident-analysis.js'],
    csKws: ['accidentService', 'accidentController', 'hseAssessmentAnalysisService'],
    tableKws: ['accidents', 'accident_persons', 'accident_rectifications', 'accident_versions', 'accident_attachments', 'accident_investigations', 'hse_event_timeline', 'hse_event_links'],
    testKws: ['accident'],
    note: '事故主表 accidents；调查/整改/人员/版本/附件 aux 表见 server/sql/pending-approval/20261229_accident_aux_tables.sql（待批准，未在生产执行证据中验证）。'
  },
  {
    module: '三违管理（三违记录 / 候选识别 / 考核台账）',
    routeFiles: ['routes/violations/main.js', 'routes/hse-violation-assessment.js', 'routes/hse-grid-violation-candidates.js', 'routes/hse-grid-attribution.js', 'routes/hse-sanwei-analysis.js', 'routes/hse-assessment-category.js'],
    csKws: ['violationService', 'violationController', 'violationAssessmentService', 'gridViolationCandidateService', 'gridAttributionService', 'companyViolationDeduct', 'violatorResolver', 'violationCheckerScope', 'sanweiLedgerDerive', 'sanweiAnalysisImport', 'sanweiAdminRoster', 'sanweiBehaviorDict'],
    tableKws: ['violation_records', 'hse_sanwei_score_monthly', 'license_demerit_records', 'hse_assessment_deduction', 'hse_assessment_event_log'],
    testKws: ['violation', 'sanwei', 'grid-candidate', 'grid-attribution'],
    note: '三违记录 violation_records；网格候选识别与人工确认 /api/grid-violation-candidates；三违月度分数 hse_sanwei_score_monthly；扣分一致性见 companyViolationDeduct / violationAssessmentService。'
  },
  {
    module: '安全培训（计划 / 台账 / 记录 / 考核 / OCR / 提醒）',
    routeFiles: ['routes/training/main.js', 'routes/training-ocr/main.js', 'routes/training-assessment.js', 'routes/training-ocr.js'],
    csKws: ['trainingService', 'trainingRecordService', 'trainingLedgerService', 'trainingRegisterService', 'trainingStatsService', 'trainingPlanService', 'trainingRequirementService', 'trainingReminderService', 'trainingAttachmentService', 'trainingOcrService', 'trainingLedgerAutoInitScheduler', 'trainingLedgerService', 'examService', 'trainingController', 'trainingOcrController', 'trainingSchemaDdl', 'inductionLedgerService'],
    tableKws: ['training_plans', 'training_records', 'training_record', 'training_requirements', 'training_attachments', 'training_versions', 'training_activity_records', 'training_roster', 'trainingLedger', 'employee_induction_records', 'assessment_records', 'certificates', 'hse_training_ledger_monthly', 'hse_untrained_log', 'employee_induction_training', 'employee_training_status'],
    testKws: ['training', 'exam', 'induction', 'trainingAssessment', 'training-ocr', 'trainingLedger'],
    note: '培训子域拆分至 services/training* 与 controllers/trainingController；OCR 导入 training-ocr；新员工 induction 台账；月度台账自动初始化调度器。'
  },
  {
    module: '日常检查（检查中心 / 检查任务 / 记录录入）',
    routeFiles: ['routes/hse-employee/inspection-center.js', 'routes/hse-employee/special-inspection.js'],
    csKws: ['inspectionCenterService', 'specialInspectionService', 'inspectionHazardBridgeService', 'checkLedgerFactory', 'inspectionScope'],
    tableKws: ['inspection_plan', 'inspection_record', 'inspection_task', 'inspection_checklist_item', 'inspection_checklist_template', 'hse_inspection_plans', 'hse_inspection_tasks', 'hse_inspection_executions', 'hse_inspection_records'],
    testKws: ['inspection', 'specialInspection', 'inspectionCenter', 'inspection-hazard'],
    note: '检查任务身份/归属约束见 middleware/inspectionScope.js（未绑定员工/非本人任务拒绝）；检查-隐患联动 inspectionHazardBridgeService。'
  },
  {
    module: '网格巡查（网格长巡查台账 / 未巡扣分）',
    routeFiles: ['routes/site-mgmt/main.js', 'routes/hse-grid-attribution.js', 'routes/wps-grid-sync.js'],
    csKws: ['gridScope', 'gridCompletionService', 'gridUncheckedDeductionService', 'gridEmployeeCodeResolver', 'gridAttributionService', 'wpsGridSyncService', 'wpsGridPullEngine', 'wpsGridMigrationService', 'wpsGridSyncScheduler'],
    tableKws: ['grid_inspection_records', 'hse_grid_inspection_records', 'grid_areas', 'grid_patrol_logs', 'mobile_dispatch_tasks'],
    testKws: ['grid', 'wps', 'site-mgmt'],
    note: '网格数据范围 services/gridScope.js（own_grid 反查 grid_areas.personnel_id；管理员角色全量）；WPS 多维表格同步调度器；未巡扣分 gridUncheckedDeductionService。'
  },
  {
    module: '车辆管理（车辆主数据 / 三检 / 转运站检查）',
    routeFiles: ['routes/vehicles.js', 'routes/vehicle-checks.js', 'routes/transfer-stations.js', 'routes/insurance/vehicle.js'],
    csKws: ['insuranceVehicleService', 'vehicles', 'vehicleChecks', 'transferStations', 'riskMapService'],
    tableKws: ['vehicles', 'vehicle_inspection_records', 'vehicle_check_record', 'hse_driver_inspection_records', 'transfer_station_check', 'license_demerit_records'],
    testKws: ['vehicles', 'vehicle-check', 'transfer-station', 'driver'],
    note: '车辆主数据唯一入口为 /api/insurance/vehicle（routes/vehicles.js 为遗留兼容，已标注 @deprecated）；三检记录 vehicle_inspection_records / hse_driver_inspection_records；转运站检查 transfer_station_check。'
  },
  {
    module: '保险管理（车辆险 / 人员险 / 超龄 / 其他险 / 保单 / 附件）',
    routeFiles: ['routes/insurance/personnel.js', 'routes/insurance/vehicle.js', 'routes/insurance/overage.js', 'routes/insurance/other.js', 'routes/insurance/policies.js', 'routes/insurance/attachments.js', 'routes/insurance/policy-read.js', 'routes/insurance/stats.js'],
    csKws: ['insurancePersonnelService', 'insuranceVehicleService', 'insuranceOverageService', 'insuranceOtherService', 'insurancePolicyService', 'insurancePolicyReadService', 'insuranceStatsService', 'insuranceAttachmentService', 'insuranceShared', 'insuranceTypeDict', 'personnelInsurancePolicyService'],
    tableKws: ['personnel_insurance', 'vehicles', 'over_age_personnel', 'insurance_history', 'insurance_policies', 'file_records', 'biz_attachments'],
    testKws: ['insurance'],
    note: '保险子域拆分至 routes/insurance/*；保单静态直链已终止（app.js 259-277 返回 410），受保护读取走 policy-read；加密字段脱敏 insuranceShared。'
  },
  {
    module: '乡镇 / 月度安全履职考核（规则引擎 / 扣分 / 审核 / 版本 / 分析中心）',
    routeFiles: ['routes/hse-assessment-monthly/main.js', 'routes/hse-assessment-analysis/main.js', 'routes/hse-assessment/main.js', 'routes/hse-assessment-rule.js', 'routes/hse-assessment-category.js', 'routes/hse-responsibility-forms.js', 'routes/hse-meeting-records.js', 'routes/hse-responsibility-forms.js'],
    csKws: ['assessmentMonthlyChainService', 'assessmentMonthlyCycleService', 'assessmentMonthlyDeductionService', 'assessmentMonthlyScoringService', 'assessmentMonthlyResultService', 'assessmentMonthlyFreezeService', 'assessmentMonthlyMetricService', 'assessmentMonthlyTargetService', 'assessmentMonthlyStandardService', 'assessmentMonthlyExportService', 'assessmentMonthlyHealthService', 'assessmentMonthlyShared', 'assessmentRuleCategoryService', 'assessmentService', 'assessmentScoringEngine', 'assessmentTargetEligibility', 'hseAssessmentAnalysisService', 'objectiveService'],
    tableKws: ['hse_assessment_cycle', 'hse_assessment_deduction', 'hse_assessment_metric', 'hse_assessment_metric_rule', 'hse_assessment_metric_source', 'hse_assessment_plan', 'hse_assessment_plan_item', 'hse_assessment_rule', 'hse_assessment_category_limit', 'hse_assessment_score', 'hse_assessment_score_detail', 'hse_assessment_standard', 'hse_assessment_target', 'hse_assessment_audit_log', 'hse_assessment_event_log', 'hse_assessment_veto_rule', 'hse_deduction_adjustment', 'hse_responsibility_chain', 'hse_responsibility_assessment', 'meeting_records', 'safety_responsibility_forms'],
    testKws: ['assessment', 'deduction', 'assessmentTarget', 'rule', 'category-limit', 'veto'],
    note: '月度履职考核规则引擎、扣分/审核/冻结/版本；规则库 hse_assessment_rule 与类别上限 hse_assessment_category_limit；责任书/会议出席为 RESP-002/004 数据源。'
  },
  {
    module: '安全目标（目标责任书 / 指标 / 安委会 / 预算 / 责任考核）',
    routeFiles: ['routes/objectives/main.js', 'routes/objectives/target-versions.js'],
    csKws: ['objectiveService', 'objectiveController', 'targetVersionService'],
    tableKws: ['hse_target_contracts', 'hse_target_contract_indicators', 'hse_safety_committee', 'hse_safety_committee_activity', 'hse_responsibility_assessment', 'hse_safety_budget', 'hse_objectives_attachments', 'safety_goals', 'hse_responsibility_unmatched'],
    testKws: ['objective', 'targetVersion', 'responsibility-forms'],
    note: '目标责任书/指标/安委会/活动/预算/责任考核；目标版本管理 targetVersionService；附件 hse_objectives_attachments。'
  },
  {
    module: '统计分析与驾驶舱（统计中心 / 总览 / 领导驾驶舱 / 执行驾驶舱）',
    routeFiles: ['routes/hse-statistics.js', 'routes/overview.js', 'routes/dashboard.js', 'routes/hse-dashboard/main.js', 'routes/hse-executive-cockpit/main.js', 'routes/hse-leader-dashboard.js', 'routes/safety-overview.js', 'routes/bi.js', 'routes/hse-analysis-center/main.js', 'routes/hse-accident-analysis.js', 'routes/hse-assessment-analysis/main.js'],
    csKws: ['statisticsService', 'statisticsTrustService', 'safetyOverviewService', 'hseDashboardService', 'leaderDashboardService', 'executiveCockpitService', 'biService', 'analysisCenterService', 'hseRiskProfileService'],
    tableKws: ['hse_statistics_daily', 'hse_statistics_dept', 'hse_statistics_monthly', 'hse_statistics_person', 'hse_statistics_yearly', 'hse_analysis_snapshot', 'hse_risk_prediction', 'hse_prediction_model_version', 'hse_reports', 'hse_report_templates'],
    testKws: ['statistics', 'dashboard', 'overview', 'cockpit', 'leaderDashboard', 'bi', 'analysis-center', 'safetyOverview', 'trust'],
    note: '只读聚合为主；统计可信度 statisticsTrustService；安全总览 /api/hse/safety-overview；领导/执行驾驶舱；BI 大屏 /api/hse/bi；分析中心 /api/hse/analysis-center。'
  },
  {
    module: '应急管理（预案 / 演练 / 物资 / 队伍 / 事件）',
    routeFiles: ['routes/emergency/main.js'],
    csKws: ['emergencyService', 'emergencyController'],
    tableKws: ['emergency_plans', 'emergency_plan_attachments', 'emergency_plan_versions', 'emergency_materials', 'emergency_supplies', 'emergency_teams', 'emergency_team_members', 'emergency_events', 'emergency_attachments'],
    testKws: ['emergency'],
    note: '预案/演练/物资/队伍/事件五类台账；附件与版本表 emergency_plan_attachments / emergency_plan_versions。'
  },
  {
    module: '附件与照片（通用附件 / 附件版本 / 上传静态访问 / 附件 GC）',
    routeFiles: ['routes/files.js', 'routes/file-records.js', 'routes/insurance/attachments.js', 'routes/mobileV1Attachments.js', 'routes/mobileV1Attachments.js'],
    csKws: ['attachmentService', 'attachmentStorage', 'attachmentGcService', 'insuranceAttachmentService', 'trainingAttachmentService', 'attachmentService'],
    tableKws: ['biz_attachments', 'file_records', 'hazard_attachments', 'risk_attachments', 'emergency_attachments', 'emergency_plan_attachments', 'training_attachments', 'attachment_storage_gc_tasks', 'regulation_attachments'],
    testKws: ['attachment', 'upload', 'gc', 'file-records', 'fix01-attachment', 'r03-attachments'],
    note: '通用附件 biz_attachments + file_records；受控静态目录 middleware/uploadStaticAuth.js（Bearer JWT/短期签名，防穿越）；附件回收 attachmentGcService 与 attachment_storage_gc_tasks。'
  },
  {
    module: '用户 / 组织 / 角色 / 菜单 / 权限',
    routeFiles: ['routes/users.js', 'routes/roles.js', 'routes/menus.js', 'routes/system-mgmt.js', 'routes/vben-compat.js', 'routes/menu-order.js', 'routes/visual-layout.js', 'routes/auth.js', 'routes/current-employee.js', 'routes/mobileAuth.js', 'routes/wechatAuth.js', 'routes/mobileV1Profile.js'],
    csKws: ['mobilePermissionService', 'currentEmployeeContext', 'wechatBindingService', 'employeeResolver', 'authenticatedEmployeeResolver'],
    tableKws: ['users', 'roles', 'menus', 'role_menu', 'user_role', 'tenants', 'token_blacklist', 'login_attempts', 'wechat_user_bindings'],
    testKws: ['users', 'auth', 'role', 'permission', 'menu', 'vben-compat', 'wechat', 'mobileAuth', 'current-employee', 'p1-backend-role', 'users-auth'],
    note: '角色-权限映射 middleware/auth.js ROLE_PERMISSIONS_MAP（system_admin/admin/hse_manager/production/group_admin/township_manager/manager/viewer/grid_inspector）；权限码 requirePermission；JWT 黑名单 token_blacklist；移动端 hse:mobile:* 权限码来自 constants/r03Contracts。'
  },
  {
    module: '制度 / 标准 / 文件（规章制度 / 标准化条款 / 资料中心 / 评价）',
    routeFiles: ['routes/regulations/main.js', 'routes/standards/main.js', 'routes/hse-standard.js', 'routes/hse-standard-relation.js', 'routes/hse-standard-evaluation.js', 'routes/hse-documents.js'],
    csKws: ['regulationsService', 'standardsService', 'standardService', 'standardRelationService', 'standardEvaluationService', 'documentService', 'regulationsController', 'standardsController'],
    tableKws: ['regulation_attachments', 'regulation_versions', 'safety_standard_clauses', 'standard_evaluation_items', 'standard_evaluation_tasks', 'document_categories', 'document_files', 'document_versions', 'document_tags', 'document_tag_relation', 'document_standard_relation', 'document_ai_analysis'],
    testKws: ['regulation', 'standard', 'document', 'standard-relation', 'standard-evaluation'],
    note: '规章制度 regulations；标准化条款/评价 hse_standard*；资料中心 document_*；AI 辅助评价 standardEvaluationService。'
  },
  {
    module: 'AI / 预警 / 通知 / 工作流（预警中心 / 通知 / 待办 / 工作流 / AI 能力）',
    routeFiles: ['routes/alerts.js', 'routes/notifications.js', 'routes/workflow.js', 'routes/todos.js', 'routes/todo-plans.js', 'routes/hse-warning-center/main.js', 'routes/hse-events.js', 'routes/hse-chain.js', 'routes/hse-tasks/main.js', 'routes/hse-notice.js', 'routes/ai.js', 'routes/ai-v2.js', 'routes/ai-enhanced/main.js', 'routes/ai-knowledge.js', 'routes/company-ai.js', 'routes/iot.js', 'routes/hse-business-help.js', 'routes/hse-dynamic-capability.js', 'routes/risk-snapshot-admin.js'],
    csKws: ['warningCenterService', 'notificationService', 'workflowService', 'reminderService', 'hseTasksService', 'hseEventSyncService', 'aiService', 'aiEnhancedService', 'analysisCenterService', 'documentAiService', 'reportService', 'knowledgeController', 'riskSnapshotService', 'hseEventSyncService', 'wsServer'],
    tableKws: ['hse_warning_record', 'hse_warning_rule', 'hse_warning_rule_version', 'hse_warning_task', 'hse_warning_scheduler', 'hse_rectification_evaluation', 'notifications', 'workflows', 'workflow_instances', 'workflow_tasks', 'workflow_history', 'hse_tasks', 'hse_inspection_tasks', 'hse_task_reminders', 'hse_todo_sources', 'hse_events', 'hse_event_timeline', 'hse_event_links', 'hse_reviews', 'ai_generation_records', 'ai_generation_reviews', 'ai_prompt_registry', 'knowledge_documents', 'knowledge_chunks', 'knowledge_embeddings', 'knowledge_sources', 'document_ai_analysis'],
    testKws: ['alert', 'notification', 'workflow', 'todo', 'warning', 'ai', 'knowledge', 'event', 'chain', 'tasks', 'notice', 'iot', 'risk-snapshot'],
    note: '预警中心规则/任务/调度；通知/待办/工作流引擎；AI 生成记录/评审/知识库；事件中心与闭环链；WebSocket 推送 services/wsServer.js。'
  },
];

// ---- build modules ----
const outModules = modules.map(mod => {
  const routeMounts = [...new Set(mod.routeFiles.flatMap(f => prefixByFile[f] || []))];
  const endpoints = [];
  for (const f of mod.routeFiles) {
    for (const e of (endpointsByFile[f] || [])) {
      endpoints.push({ method: e.method, path: e.path, file: e.file, line: e.line, auth: e.auth, permission: e.permission.length ? e.permission : (e.roles.length ? ['role:' + e.roles.join(',')] : null) });
    }
  }
  const controllerServiceFiles = [...new Set(
    matchFiles(raw.controllers, mod.csKws).concat(matchFiles(raw.services, mod.csKws))
  )];
  const tables = [...new Set(Object.keys(allTables).filter(t => mod.tableKws.some(k => t.toLowerCase().includes(k.toLowerCase()))))];
  const testFiles = matchTests(mod.testKws);
  // status determination
  let status;
  if (endpoints.length === 0) status = 'NOT_IMPLEMENTED';
  else if (testFiles.length === 0 && controllerServiceFiles.length === 0) status = 'API_ONLY';
  else if (testFiles.length === 0) status = 'IMPLEMENTED_NOT_E2E';
  else status = 'IMPLEMENTED_AND_TESTED';

  const gaps = [];
  if (endpoints.length && !controllerServiceFiles.length) gaps.push('NOT_FOUND: 未匹配到独立 controller/service 文件（业务逻辑可能内联在路由）');
  if (!testFiles.length) gaps.push('NOT_FOUND: 未在 __tests__/tests/test 中定位到模块专属自动化测试');
  const evidence = [
    { kind: 'route-mount', ref: 'server/app.js', detail: `挂载点: ${routeMounts.join(', ') || 'NOT_FOUND'}` },
    { kind: 'route-files', ref: mod.routeFiles.join('; ') },
    { kind: 'note', ref: mod.note },
  ];
  return {
    module: mod.module,
    routeMounts,
    endpoints,
    controllerServiceFiles,
    tables,
    stateTransitionsEvidence: [],
    auditEvidence: [],
    outboxEvidence: [],
    testFiles,
    status,
    gaps,
    evidence,
  };
});

// attach state-transition / audit / outbox evidence by scanning specific files
// state transitions
const stateEv = {
  '隐患排查（隐患登记 / 列表 / 详情）': ['server/services/hazardStatusVocab.js:14 HAZARD_STATUS 四态; services/hazardService.js 状态守卫'],
  '复查验收（复查 / 关闭 / 状态流转）': ['server/routes/hazards/main.js 权限码 hse:hazard:review/close; 测试 __tests__/hazard-state-guard.unit.test.js, __tests__/fix09-hazard-safe-closure.unit.test.js, __tests__/hazardTransitionAudit.unit.test.js'],
  '安全事故（事故登记 / 调查 / 整改 / 附件）': ['server/controllers/accidentController.js; 测试 __tests__/accidentInvestigationCloseGuard02.*, __tests__/finalFixAccidentWriteGate.unit.test.js'],
  '隐患整改（整改闭环中心）': ['server/services/hazardRectificationService.js; 测试 __tests__/hse-hazard-rectification.test.js'],
};
const auditEv = {
  '人员管理（员工主数据 / 花名册 / 组织岗位）': ['server/routes/audit.js:42 auditLog() -> sys_operation_log; middleware/encryption 身份证/手机号'],
  '安全事故（事故登记 / 调查 / 整改 / 附件）': ['server/routes/audit.js sys_operation_log; 事故调查关闭守卫测试 accidentInvestigationCloseGuard02'],
  '三违管理（三违记录 / 候选识别 / 考核台账）': ['server/routes/audit.js sys_operation_log; 三违扣分一致性 companyViolationDeduct'],
};
const outboxEv = {
  '安全培训（计划 / 台账 / 记录 / 考核 / OCR / 提醒）': ['services/activityService.js:711 enqueueOutbox; services/inductionLedgerService.js:136 induction_ledger 聚合; pg_sync_outbox'],
  '人员管理（员工主数据 / 花名册 / 组织岗位）': ['services/mobileV1OpsService.js:41 enqueueOutbox; 小程序活动批次提交入队 pg_sync_outbox'],
};
for (const m of outModules) {
  m.stateTransitionsEvidence = stateEv[m.module] || [];
  m.auditEvidence = auditEv[m.module] || [];
  m.outboxEvidence = outboxEv[m.module] || [];
}

// ---- permission summary ----
const permissionSummary = {
  authEntry: 'server/middleware/auth.js:207 authMiddleware；公开接口清单 auth.js:103 PUBLIC_ROUTES',
  publicRoutes: ['POST /auth/login', 'POST /auth/refresh', 'POST /auth/logout', 'GET /health', 'GET /health/ready', 'POST /mobile/auth/login', 'POST /wechat-auth/login', 'POST /wechat-auth/bind', 'POST /wechat-auth/refresh'],
  roleMap: 'ROLE_PERMISSIONS_MAP auth.js:409；角色: system_admin(*), admin, hse_manager, production, group_admin, township_manager, manager, viewer, grid_inspector',
  permissionGuard: 'requireRole() auth.js:298; requirePermission() auth.js:550; fail-closed 空角色/空权限拒绝',
  dataScope: {
    org: 'middleware/orgScope.js attachOrgScope + services/employeeResolver/employeeResolver（组织子树）',
    hazard: 'services/hazardScope.js resolveHazardScope（production 收敛 responsible_dept_id 子树）',
    grid: 'services/gridScope.js resolveGridScope（own_grid 反查 grid_areas.personnel_id；管理员角色全量）',
    inspection: 'middleware/inspectionScope.js applyProductionScope（未绑定员工/非本人任务拒绝）',
    supervision: 'services/supervisionScope.js + middleware/supervisionScopeGuard.js',
  },
  mobilePermissions: 'constants/r03Contracts.js MOBILE_ROLE_DEFAULT_PERMISSIONS 并入 ROLE_PERMISSIONS_MAP（auth.js:523-528）',
  notes: '权限码校验仅在后端 requirePermission 调用点生效；部分路由使用 requireRole(admin) 粗粒度守卫，未逐端点挂细粒度权限码。'
};

// ---- outbox summary ----
const outboxSummary = {
  table: 'public.pg_sync_outbox（server/db/migrations/001_r03_core_tables.sql）',
  publisherServices: ['services/syncOutboxService.js:80 enqueueOutbox（强制事务 client，拒绝 Pool）', 'services/outboxPublishers.js:16 makePublisher 领域发布器', 'services/activityService.js:711', 'services/inductionLedgerService.js:136', 'services/mobileV1OpsService.js:41'],
  workers: ['workers/outboxWorkerRuntime.js:258 createOutboxWorkerRuntime', 'workers/feishuOutboxWorker.js（飞书同步 worker）', 'workers/outboxWorkerHealth.js'],
  reconciliation: ['services/outboxReconciliationService.js:413 scanReconciliationDiffs / :467 requeueMissingOutbox（只读扫描 + 受控重投）'],
  adminRoute: 'routes/outboxAdmin.js /api/admin/outbox（admin/system_admin 受权重放/积压监控）',
  dualSwitch: 'app.js:671 isInProcessOutboxEnabled：FEISHU_SYNC_ENABLED=true 且 OUTBOX_IN_PROCESS_WORKER_ENABLED=true 双开关；默认关闭',
  direction: 'PG 为业务主库；Outbox 同事务写入，Worker 异步幂等同步飞书；飞书为只读展示副本，禁止反向覆盖 PG（r04-feishu-write-governance / wps-reverse-write-block 测试）',
  aggregateTypes: ["activity → training_activity_records（services/activityService.js:712, services/mobileV1OpsService.js:42）", "induction_ledger → employee_induction_records（services/inductionLedgerService.js:136；枚举见 constants/r03Contracts.js:40 AGGREGATE_TYPES）"],
  gaps: ['NOT_FOUND: 未在事故/隐患/三违/考核等业务服务中检出独立 Outbox 入队调用（除上述 activity/induction/mobile 批次外）']
};

// ---- test summary ----
const testCounts = {
  __tests__: raw.tests.__tests__.length,
  tests: (raw.tests.tests || []).length,
  test: (raw.tests.test || []).length,
};
const testSummary = {
  counts: testCounts,
  unit: allTests.filter(t => t.includes('unit.test')).length,
  integration: allTests.filter(t => t.includes('integration.test') || t.includes('pg.integration.test')).length,
  e2e: allTests.filter(t => /flow|e2e/i.test(t)).length,
  dirs: ['server/__tests__', 'server/tests', 'server/test'],
  notes: '测试为 Jest/CJS 单测与 PG 集成测试；生产真实环境 E2E/数据一致性未在本只读盘点中验证。pending-approval 下 SQL 未在生产执行证据中核验。'
};

// ---- schema / migration ledger evidence ----
const migDir = path.join(REPO, 'server', 'db', 'migrations');
const migrationFiles = fs.readdirSync(migDir).filter(f => f.endsWith('.sql') && !f.includes('down'));
const schemaMigrations = migrationFiles.map(f => {
  const txt = fs.readFileSync(path.join(migDir, f), 'utf8');
  const tables = [...txt.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-zA-Z0-9_]+)/gi)].map(x => x[1]);
  const indexes = (txt.match(/CREATE\s+(?:UNIQUE\s+)?INDEX/gi) || []).length;
  const fk = (txt.match(/REFERENCES\s+public\./gi) || []).length;
  const pk = (txt.match(/PRIMARY\s+KEY/gi) || []).length;
  return { file: 'server/db/migrations/' + f, tables: [...new Set(tables)], indexes, foreignKeys: fk, primaryKeys: pk };
});
const schemaSummary = {
  migrations: schemaMigrations,
  ledger: {
    tables: ['legacy_migration_batches', 'legacy_migration_records', 'legacy_migration_failures'],
    source: 'server/db/migrations/007_r04_legacy_migration_ledger.sql',
    note: '旧库迁移批次/记录/失败账本；008/009 为批次 partial 状态与状态宽度兼容列；010/011/012 为遗留核心表与运行期模块表；014 为规则引擎可观测列。',
  },
  pendingApprovalSql: fs.readdirSync(path.join(REPO, 'server', 'sql', 'pending-approval')).filter(f => f.endsWith('.sql')).map(f => 'server/sql/pending-approval/' + f),
  note: '字段/索引/外键以迁移 SQL 原文为准；本盘点未连接数据库，未核验生产库实际表结构与索引是否与迁移文件一致。'
};

const report = {
  generatedAt: new Date().toISOString(),
  repo: REPO,
  scanScope: 'server/app.js, server/routes, server/controllers, server/services, server/middleware/auth.js, server/db/migrations/**.sql, server/workers, server/services(outbox), server/__tests__, server/tests, server/test',
  modules: outModules,
  permissionSummary,
  outboxSummary,
  testSummary,
  schemaSummary,
};

fs.writeFileSync(path.join(__dirname, 'backend-module-inventory.json'), JSON.stringify(report, null, 2));
console.log('modules', outModules.length, 'endpoints', outModules.reduce((a, m) => a + m.endpoints.length, 0), 'tests', allTests.length);
