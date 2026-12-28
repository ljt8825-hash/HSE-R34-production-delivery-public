<script lang="ts" setup>
/**
 * 部门排名（web-naive）
 * 参照 web-antd views/hse/assessment-analysis/DepartmentRanking.vue 1:1 移植：
 * a-tabs/a-table → NTabs/NDataTable；rank/score 徽标改用 NTag/类名渲染。
 * 数据契约：AssessmentAnalysisApi.DepartmentRankingData（外壳 props 驱动）。
 */
import type { DataTableColumns } from 'naive-ui';

import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { h, ref } from 'vue';

import { NCard, NDataTable, NTabPane, NTabs, NTag } from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.DepartmentRankingData;
}>();

const activeTab = ref('safety');

function renderRank(rank: number) {
  const type = rank === 1 ? 'warning' : rank === 2 ? 'default' : rank === 3 ? 'warning' : 'default';
  const label = rank <= 3 ? ['金', '银', '铜'][rank - 1] : String(rank);
  return h(
    NTag,
    { type, size: 'small', bordered: false, round: true },
    { default: () => (rank <= 3 ? `${label} #${rank}` : String(rank)) },
  );
}

function scoreColor(score: number): string {
  if (score >= 90) return 'hsl(var(--success))';
  if (score >= 80) return 'hsl(var(--primary))';
  if (score >= 60) return 'hsl(var(--warning))';
  return 'hsl(var(--error))';
}

function renderScore(score: number) {
  return h(
    'span',
    { style: { color: scoreColor(score), fontWeight: '600' } },
    score.toFixed(1),
  );
}

type Row = AssessmentAnalysisApi.DepartmentRankingItem;

function buildColumns(
  rankKey: keyof Row,
  scoreKey: keyof Row,
  scoreTitle: string,
  extras: Array<{ key: string; title: string; get?: (row: Row) => string | number }>,
): DataTableColumns<Row> {
  const cols: DataTableColumns<Row> = [
    { title: '排名', key: 'rank', width: 80, align: 'center', render: (row) => renderRank(row[rankKey] as number) },
    { title: '部门名称', key: 'deptName', width: 160 },
    { title: '类型', key: 'unitType', width: 90 },
    { title: scoreTitle, key: 'score', width: 100, align: 'center', render: (row) => renderScore(row[scoreKey] as number) },
    ...extras.map((e) => ({
      title: e.title,
      key: e.key,
      width: 90,
      align: 'center' as const,
      render: (row: Row) => (e.get ? e.get(row) : (row[e.key as keyof Row] as number) ?? 0),
    })),
  ];
  return cols;
}

const safetyColumns = buildColumns('safetyRank', 'safetyScore', '安全得分', [
  { key: 'accidentCount', title: '事故起数' },
  { key: 'majorAccidentCount', title: '重大事故' },
  { key: 'violationCount', title: '三违次数' },
  { key: 'seriousViolationCount', title: '严重三违' },
]);

const riskColumns = buildColumns('riskRank', 'riskScore', '风险得分', [
  { key: 'employeeCount', title: '员工数' },
  { key: 'majorRiskCount', title: '重大风险' },
  { key: 'highRiskCount', title: '高风险' },
  { key: 'avgRiskScore', title: '平均评分', get: (r) => Math.round(r.avgRiskScore) },
]);

const accidentColumns = buildColumns('accidentRank', 'accidentScore', '事故得分', [
  { key: 'accidentCount', title: '事故起数' },
  { key: 'majorAccidentCount', title: '重大事故' },
  { key: 'accidentClosedCount', title: '已结案' },
]);

const rectificationColumns = buildColumns('rectificationRank', 'rectificationScore', '整改得分', [
  { key: 'taskCount', title: '整改任务' },
  { key: 'completedTaskCount', title: '已完成' },
  { key: 'overdueTaskCount', title: '逾期' },
]);

const managementColumns = buildColumns('managementRank', 'managementScore', '管理得分', [
  { key: 'gridCompliance', title: '网格合规率', get: (r) => `${r.gridCompliance}%` },
  { key: 'totalGridChiefCount', title: '总网格长' },
  { key: 'inspectionCount', title: '巡查次数' },
  { key: 'demeritPointsCurrent', title: '本年扣分' },
]);

const overallColumns: DataTableColumns<Row> = [
  { title: '综合排名', key: 'rank', width: 90, align: 'center', render: (row) => renderRank(row.safetyRank) },
  { title: '部门名称', key: 'deptName', width: 160 },
  { title: '类型', key: 'unitType', width: 90 },
  { title: '综合得分', key: 'overallScore', width: 100, align: 'center', render: (row) => renderScore(row.overallScore) },
  { title: '安全得分', key: 'safetyScore', width: 100, align: 'center', render: (row) => renderScore(row.safetyScore) },
  { title: '风险得分', key: 'riskScore', width: 100, align: 'center', render: (row) => renderScore(row.riskScore) },
  { title: '事故得分', key: 'accidentScore', width: 100, align: 'center', render: (row) => renderScore(row.accidentScore) },
  { title: '整改得分', key: 'rectificationScore', width: 100, align: 'center', render: (row) => renderScore(row.rectificationScore) },
  { title: '管理得分', key: 'managementScore', width: 100, align: 'center', render: (row) => renderScore(row.managementScore) },
];

const weightText = () => {
  const w = props.data.scoringWeights;
  return `综合权重：安全 ${w.safety} / 风险 ${w.risk} / 事故 ${w.accident} / 整改 ${w.rectification} / 管理 ${w.management}`;
};
</script>

<template>
  <div class="department-ranking">
    <NCard :bordered="false">
      <NTabs v-model:value="activeTab" type="line">
        <NTabPane name="safety" tab="安全排名">
          <NDataTable :columns="safetyColumns" :data="data.rankings" :pagination="false" :row-key="(r: any) => r.deptId" />
        </NTabPane>
        <NTabPane name="risk" tab="风险排名">
          <NDataTable :columns="riskColumns" :data="data.rankings" :pagination="false" :row-key="(r: any) => r.deptId" />
        </NTabPane>
        <NTabPane name="accident" tab="事故排名">
          <NDataTable :columns="accidentColumns" :data="data.rankings" :pagination="false" :row-key="(r: any) => r.deptId" />
        </NTabPane>
        <NTabPane name="rectification" tab="整改排名">
          <NDataTable :columns="rectificationColumns" :data="data.rankings" :pagination="false" :row-key="(r: any) => r.deptId" />
        </NTabPane>
        <NTabPane name="management" tab="管理排名">
          <NDataTable :columns="managementColumns" :data="data.rankings" :pagination="false" :row-key="(r: any) => r.deptId" />
        </NTabPane>
        <NTabPane name="overall" tab="综合排名">
          <div class="weight-note">{{ weightText() }}</div>
          <NDataTable :columns="overallColumns" :data="data.rankings" :pagination="false" :row-key="(r: any) => r.deptId" />
        </NTabPane>
      </NTabs>
    </NCard>
  </div>
</template>

<style scoped>
.department-ranking .weight-note {
  margin-bottom: 8px;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}
</style>
