<script lang="ts" setup>
/**
 * 扣分原因分析（web-naive）
 * 参照 web-antd views/hse/assessment-analysis/DeductionAnalysis.vue 1:1 移植。
 * 数据契约：AssessmentAnalysisApi.DeductionData（外壳 props 驱动）。
 * 口径全部来自后端聚合（reasonAnalysis/departmentDeduction/personDeduction/rectificationStatus），
 * 本组件只做展示，不自行计算任何评分。
 */
import type { DataTableColumns } from 'naive-ui';

import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { h, onMounted, ref, watch } from 'vue';

import type { EchartsUIType } from '@vben/plugins/echarts';

import { IconifyIcon } from '@vben/icons';
import { EchartsUI, useEcharts } from '@vben/plugins/echarts';
import {
  NCard,
  NDataTable,
  NGrid,
  NGi,
  NStatistic,
  NTabPane,
  NTabs,
  NTag,
} from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.DeductionData;
}>();

const activeTab = ref('reason');
const reasonChartRef = ref<EchartsUIType>();
const rectPieChartRef = ref<EchartsUIType>();
const { renderEcharts: renderReasonChart } = useEcharts(reasonChartRef);
const { renderEcharts: renderRectPieChart } = useEcharts(rectPieChartRef);

type ReasonRow = AssessmentAnalysisApi.ReasonAnalysisItem;
type DeptRow = AssessmentAnalysisApi.DepartmentDeductionItem;
type PersonRow = AssessmentAnalysisApi.PersonDeductionItem;

function severityType(severity: string): 'error' | 'warning' | 'info' | 'default' {
  const map: Record<string, 'error' | 'warning' | 'info' | 'default'> = {
    '重大': 'error',
    '较大': 'warning',
    '一般': 'info',
    '轻微': 'default',
  };
  return map[severity] ?? 'default';
}

function renderDeduction(value: number, danger = false) {
  return h(
    'span',
    { class: danger ? 'deduction-points danger' : 'deduction-points' },
    String(value),
  );
}

const reasonColumns: DataTableColumns<ReasonRow> = [
  { title: '原因类别', key: 'reasonType', width: 130 },
  { title: '具体原因', key: 'subReason', width: 200 },
  { title: '次数', key: 'count', width: 80, align: 'center' },
  { title: '扣分数', key: 'deductionPoints', width: 100, align: 'center', render: (row) => renderDeduction(row.deductionPoints) },
  {
    title: '严重程度',
    key: 'severity',
    width: 100,
    align: 'center',
    render: (row) => h(NTag, { type: severityType(row.severity), size: 'small' }, { default: () => row.severity }),
  },
];

const deptColumns: DataTableColumns<DeptRow> = [
  { title: '部门名称', key: 'deptName', width: 180 },
  { title: '事故次数', key: 'accidentCount', width: 100, align: 'center' },
  { title: '三违次数', key: 'violationCount', width: 100, align: 'center' },
  { title: '逾期整改', key: 'overdueCount', width: 100, align: 'center' },
  { title: '总扣分', key: 'totalDeduction', width: 100, align: 'center', render: (row) => renderDeduction(row.totalDeduction, true) },
];

const personColumns: DataTableColumns<PersonRow> = [
  { title: '人员姓名', key: 'employeeName', width: 110 },
  { title: '工号', key: 'employeeCode', width: 110 },
  { title: '岗位', key: 'positionName', width: 120, render: (row) => row.positionName || '-' },
  { title: '所属部门', key: 'deptName', width: 140, render: (row) => row.deptName || '-' },
  { title: '事故次数', key: 'accidentCount', width: 90, align: 'center' },
  { title: '三违次数', key: 'violationCount', width: 90, align: 'center' },
  { title: '扣分次数', key: 'demeritCount', width: 90, align: 'center' },
  { title: '总扣分', key: 'totalDeduction', width: 100, align: 'center', render: (row) => renderDeduction(row.totalDeduction, row.totalDeduction > 0) },
];

function initReasonChart() {
  const grouped = props.data.reasonAnalysis.reduce<Record<string, number>>((acc, item) => {
    acc[item.reasonType] = (acc[item.reasonType] ?? 0) + item.deductionPoints;
    return acc;
  }, {});
  const categories = Object.keys(grouped);
  const values = Object.values(grouped);
  const palette = ['#f5222d', '#faad14', '#1890ff', '#52c41a', '#722ed1'];

  renderReasonChart({
    tooltip: { trigger: 'item', backgroundColor: '#ffffff', textStyle: { color: '#1f1f1f' }, formatter: '{b}: {c} 分' },
    legend: { bottom: 0, textStyle: { color: '#1f1f1f' } },
    series: [
      {
        name: '扣分原因',
        type: 'pie',
        radius: ['40%', '70%'],
        avoidLabelOverlap: false,
        itemStyle: { borderRadius: 4, borderColor: '#ffffff', borderWidth: 2 },
        label: { show: false },
        emphasis: { label: { show: true, fontSize: 14, fontWeight: 'bold' } },
        labelLine: { show: false },
        data: categories.map((cat, idx) => ({
          value: values[idx],
          name: cat,
          itemStyle: { color: palette[idx % palette.length] },
        })),
      },
    ],
  });
}

function initRectPieChart() {
  const { completed, inProgress, overdue, pending } = props.data.rectificationStatus;
  renderRectPieChart({
    tooltip: { trigger: 'item', backgroundColor: '#ffffff', textStyle: { color: '#1f1f1f' }, formatter: '{b}: {c} 项 ({d}%)' },
    legend: { bottom: 0, textStyle: { color: '#1f1f1f' } },
    series: [
      {
        name: '整改状态',
        type: 'pie',
        radius: ['40%', '70%'],
        data: [
          { value: completed, name: '已完成', itemStyle: { color: '#52c41a' } },
          { value: inProgress, name: '进行中', itemStyle: { color: '#1890ff' } },
          { value: overdue, name: '已逾期', itemStyle: { color: '#f5222d' } },
          { value: pending, name: '待处理', itemStyle: { color: '#d9d9d9' } },
        ],
        itemStyle: { borderRadius: 4, borderColor: '#ffffff', borderWidth: 2 },
        label: { show: false },
        labelLine: { show: false },
      },
    ],
  });
}

function handleTabChange(key: string) {
  if (key === 'rectification') {
    initRectPieChart();
  }
}

onMounted(() => {
  initReasonChart();
});

watch(
  () => props.data,
  () => {
    initReasonChart();
    if (activeTab.value === 'rectification') {
      initRectPieChart();
    }
  },
  { deep: true },
);
</script>

<template>
  <div class="deduction-analysis">
    <NCard :bordered="false">
      <NTabs v-model:value="activeTab" type="line" @update:value="handleTabChange">
        <NTabPane name="reason" tab="扣分原因分析">
          <EchartsUI
            v-if="data.reasonAnalysis.length"
            ref="reasonChartRef"
            style="width: 100%; height: 200px"
          />
          <div v-else class="empty-note">暂无数据</div>
          <NDataTable
            v-if="data.reasonAnalysis.length"
            :columns="reasonColumns"
            :data="data.reasonAnalysis"
            :pagination="false"
            :row-key="(r: any) => r.subReason"
          />
        </NTabPane>
        <NTabPane name="department" tab="责任单位">
          <NDataTable
            :columns="deptColumns"
            :data="data.departmentDeduction"
            :pagination="false"
            :row-key="(r: any) => r.deptName"
          />
        </NTabPane>
        <NTabPane name="person" tab="责任人员">
          <NDataTable
            :columns="personColumns"
            :data="data.personDeduction"
            :pagination="false"
            :row-key="(r: any) => r.employeeId"
            :scroll-x="900"
          />
        </NTabPane>
        <NTabPane name="rectification" tab="整改情况">
          <NGrid :x-gap="16" :y-gap="16" cols="2 s:3 l:5" responsive="screen" class="rectification-stats">
            <NGi>
              <NStatistic label="总任务">
                <template #prefix><IconifyIcon icon="lucide:clipboard-list" /></template>
                {{ data.rectificationStatus.total }}
              </NStatistic>
            </NGi>
            <NGi>
              <NStatistic label="已完成">
                <template #prefix><IconifyIcon icon="lucide:check-circle" /></template>
                {{ data.rectificationStatus.completed }}
              </NStatistic>
            </NGi>
            <NGi>
              <NStatistic label="进行中">
                <template #prefix><IconifyIcon icon="lucide:clock" /></template>
                {{ data.rectificationStatus.inProgress }}
              </NStatistic>
            </NGi>
            <NGi>
              <NStatistic label="已逾期">
                <template #prefix><IconifyIcon icon="lucide:alert-triangle" /></template>
                {{ data.rectificationStatus.overdue }}
              </NStatistic>
            </NGi>
            <NGi>
              <NStatistic label="待处理">
                <template #prefix><IconifyIcon icon="lucide:circle" /></template>
                {{ data.rectificationStatus.pending }}
              </NStatistic>
            </NGi>
          </NGrid>
          <EchartsUI ref="rectPieChartRef" style="width: 100%; height: 220px" />
        </NTabPane>
      </NTabs>
    </NCard>
  </div>
</template>

<style scoped>
.deduction-analysis .deduction-points {
  color: hsl(var(--warning));
  font-weight: 600;
}

.deduction-analysis .deduction-points.danger {
  color: hsl(var(--error));
}

.deduction-analysis .rectification-stats {
  margin-bottom: 20px;
}

.deduction-analysis .empty-note {
  padding: 32px 0;
  color: hsl(var(--muted-foreground));
  text-align: center;
}
</style>
