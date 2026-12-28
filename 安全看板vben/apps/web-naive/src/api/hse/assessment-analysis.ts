/**
 * HSE 考核分析中心 API - Sprint6.5
 *
 * 对应后端路由: server/routes/hse-assessment-analysis.js
 * 路由前缀: /hse/assessment-analysis
 * 复用: #/api/request 的 requestClient
 */

import { requestClient } from '#/api/request';

const BASE = '/hse/assessment-analysis';

export namespace AssessmentAnalysisApi {
  export interface Targets {
    accidentCount: number;
    majorAccidentCount: number;
    accidentWeightedIndex: number;
    violationCount: number;
    trainingCompletionRate: number;
    rectificationRate: number;
    avgRiskScore: number;
    demeritRate: number;
    gridInspectionCompliance: number;
  }

  export interface TrainingMetric {
    /** 培训合格率：无有效考核记录时为 null（页面显示“无数据”，不得当作 0%） */
    rate: number | null;
    status: 'available' | 'no_data' | 'untrained_only';
    statusText: string;
    source: {
      table: string;
      periodField: string;
      softDeleteField: string;
      formula: string;
      excluded: string[];
    };
    period: { start: string | null; end: string | null };
    counts: {
      total: number;
      qualified: number;
      unqualified: number;
      other: number;
      assessed: number;
      untrained: number;
      incomplete: number;
    };
  }

  export interface ActualData {
    accidentCount: number;
    majorAccidentCount: number;
    seriousAccidentCount: number;
    generalAccidentCount: number;
    minorAccidentCount: number;
    accidentClosedCount: number;
    accidentCasualties: number;
    accidentInjuries: number;
    accidentLoss: number;
    accidentWeightedIndex: number;
    violationCount: number;
    violationSeriousCount: number;
    violationGeneralCount: number;
    violationMinorCount: number;
    violationClosedCount: number;
    violationPendingCount: number;
    trainingCount: number;
    trainingQualifiedCount: number;
    trainingUnqualifiedCount: number;
    /** 培训指标口径：未培训人数（签到表未签到，不进入分母） */
    trainingUntrainedCount: number;
    /** 培训指标口径：结果缺失记录数（不进入分母） */
    trainingIncompleteCount: number;
    /** 培训指标口径：有效考核记录数（合格+不合格+其它非空结果） */
    trainingAssessedCount: number;
    trainingMetricStatus: 'available' | 'no_data' | 'untrained_only';
    trainingAvgScore: number;
    hazardCount: number;
    hazardCompletedCount: number;
    hazardOverdueCount: number;
    hazardPendingCount: number;
    hazardInProgressCount: number;
    demeritRecords: number;
    demeritPoints: number;
    demeritDriverCount: number;
    totalDriverCount: number;
    currentYearDemeritRecords: number;
    currentYearDemeritPoints: number;
    demeritRate: number;
    riskTotalEmployees: number;
    riskMajorCount: number;
    riskHighCount: number;
    riskMediumCount: number;
    riskLowCount: number;
    riskAvgScore: number;
    gridInspectionCompliance: number;
    gridChiefStats: Array<{
      gridLevel: string;
      chiefCount: number;
      inspectionCount: number;
    }>;
  }

  export interface CompletionRates {
    accidentTargetRate: number;
    accidentIndexRate: number;
    /** 三违目标完成率依赖目标值：目标未配置时为 null（页面显示未配置） */
    violationTargetRate: number | null;
    /** 培训合格率：无有效考核记录时为 null（不以 0 伪装） */
    trainingCompletionRate: number | null;
    rectificationRate: number;
    demeritRate: number;
    gridInspectionCompliance: number;
  }

  export interface TrendItem {
    year: number;
    accidentCount: number;
    totalLoss: number;
    weightedIndex: number;
  }

  export interface OverviewData {
    currentYear: number;
    targets: Targets;
    /** 逐键目标来源标记：'confirmed'=生效责任书已确认指标 / 'unconfigured'=兜底目录值（页面须显示未配置） */
    targetsMeta: Record<string, 'confirmed' | 'unconfigured'>;
    /** 当年生效目标责任书版本（无生效版本为 null） */
    targetVersion: TargetContractVersion | null;
    actual: ActualData;
    completionRates: CompletionRates;
    /** 培训指标来源、口径与计数（页面展示，可追溯） */
    trainingMetric: TrainingMetric;
    trend: TrendItem[];
  }

  export interface DepartmentRankingItem {
    deptId: number;
    deptName: string;
    unitType: string;
    safetyRank: number;
    safetyScore: number;
    riskRank: number;
    riskScore: number;
    accidentRank: number;
    accidentScore: number;
    rectificationRank: number;
    rectificationScore: number;
    managementRank: number;
    managementScore: number;
    overallScore: number;
    accidentCount: number;
    majorAccidentCount: number;
    seriousAccidentCount: number;
    generalAccidentCount: number;
    minorAccidentCount: number;
    accidentClosedCount: number;
    accidentWeightedIndex: number;
    violationCount: number;
    seriousViolationCount: number;
    generalViolationCount: number;
    violationClosedCount: number;
    employeeCount: number;
    majorRiskCount: number;
    highRiskCount: number;
    mediumRiskCount: number;
    avgRiskScore: number;
    taskCount: number;
    completedTaskCount: number;
    overdueTaskCount: number;
    inProgressTaskCount: number;
    gridCompliance: number;
    totalGridChiefCount: number;
    level1GridChiefCount: number;
    level2GridChiefCount: number;
    level3GridChiefCount: number;
    inspectionCount: number;
    driverCount: number;
    demeritCount5y: number;
    demeritPoints5y: number;
    demeritCountCurrent: number;
    demeritPointsCurrent: number;
  }

  export interface DepartmentRankingData {
    currentYear: number;
    rankings: DepartmentRankingItem[];
    scoringWeights: {
      safety: number;
      risk: number;
      accident: number;
      rectification: number;
      management: number;
    };
  }

  export interface TownshipRankingItem {
    targetId: number | null;
    townshipId: number;
    townshipName: string;
    unitType: string;
    managerName: string | null;
    managerEmployeeId: number | null;
    managerCode: string | null;
    position: string | null;
    scoreAuto: number | null;
    scoreTotal: number | null;
    grade: string | null;
    status: string | null;
    reviewStatus: string | null;
    scoreSource: 'manager' | 'admin_aggregate' | null;
    adminCount: number | null;
    adminAvgScore: number | null;
    adminMaxScore: number | null;
    overallRank: number | null;
    hasData: boolean;
  }

  export interface TownshipRankingData {
    currentYear: number;
    cycleId: number | null;
    cycleName: string | null;
    cycleStatus: string | null;
    rankings: TownshipRankingItem[];
    noDataTownships: string[];
  }

  export type GoalStatus = 'completed' | 'in_progress' | 'warning' | 'unconfigured';

  export interface GoalItem {
    id: number;
    name: string;
    category: string;
    /** 指标键（与目标责任书指标目录同源） */
    indicatorKey: string | null;
    /** 未配置目标时为 null（页面显示未配置，禁以兜底值伪装） */
    targetValue: number | null;
    targetUnit: string;
    /** 实际值：培训无有效考核记录时为 null（页面显示“无数据”，不得当作 0） */
    actualValue: number | null;
    actualUnit: string;
    gap: number | null;
    completionRate: number | null;
    status: GoalStatus;
    /** 目标来源状态：confirmed=生效责任书已确认 / unconfigured=未配置 */
    targetStatus: 'confirmed' | 'unconfigured';
    /** 指标数据可用性：培训指标区分 无记录/仅未培训/有效考核 */
    dataStatus?: 'available' | 'no_data' | 'untrained_only';
    dataNote?: string | null;
    description: string;
  }

  /** 目标责任书版本摘要（目标责任书版本管理，OBJECTIVES-TARGET-DATA-ENABLE-01） */
  export interface TargetContractVersion {
    id: number;
    contractNo: string | null;
    title: string;
    version: string;
    status: string;
    contractType: string;
    periodYear: number | null;
    orgUnitId: number | null;
    department: string | null;
    township: string | null;
    effectiveDate: string | null;
  }

  export interface GoalsData {
    currentYear: number;
    goals: GoalItem[];
    contractVersion: TargetContractVersion | null;
    allVersions: TargetContractVersion[];
    /** 目标来源：contract=生效责任书 / none=当年无生效版本 */
    targetSource: 'contract' | 'none';
  }

  export interface ReasonAnalysisItem {
    reasonType: string;
    subReason: string;
    count: number;
    deductionPoints: number;
    severity: string;
  }

  export interface DepartmentDeductionItem {
    deptName: string;
    accidentCount: number;
    violationCount: number;
    overdueCount: number;
    totalDeduction: number;
  }

  export interface PersonDeductionItem {
    employeeId: number;
    employeeName: string;
    employeeCode: string;
    positionName: string;
    deptName: string;
    accidentCount: number;
    violationCount: number;
    demeritCount: number;
    totalDeduction: number;
  }

  export interface RectificationStatus {
    total: number;
    completed: number;
    overdue: number;
    pending: number;
    inProgress: number;
  }

  export interface DeductionData {
    currentYear: number;
    reasonAnalysis: ReasonAnalysisItem[];
    departmentDeduction: DepartmentDeductionItem[];
    personDeduction: PersonDeductionItem[];
    rectificationStatus: RectificationStatus;
  }
}

export function getAssessmentOverview() {
  return requestClient.get<AssessmentAnalysisApi.OverviewData>(`${BASE}/overview`);
}

export function getDepartmentRanking() {
  return requestClient.get<AssessmentAnalysisApi.DepartmentRankingData>(`${BASE}/department-ranking`);
}

export function getTownshipRanking(cycleId?: number | string) {
  return requestClient.get<AssessmentAnalysisApi.TownshipRankingData>(`${BASE}/township-ranking`, {
    params: cycleId != null && cycleId !== '' ? { cycleId } : undefined,
  });
}

export function getAssessmentGoals() {
  return requestClient.get<AssessmentAnalysisApi.GoalsData>(`${BASE}/goals`);
}

export function getAssessmentDeduction() {
  return requestClient.get<AssessmentAnalysisApi.DeductionData>(`${BASE}/deduction`);
}