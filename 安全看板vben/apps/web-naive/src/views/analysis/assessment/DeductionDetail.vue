<script lang="ts" setup>
/**
 * 扣分明细（web-naive）
 * antd 版 DeductionDetail.vue 通过 getDeductionDetail(category) 单独请求 indicator 维度数据；
 * 本 naive 壳传入的是 AssessmentAnalysisApi.DeductionData（reasonAnalysis/departmentDeduction/
 * personDeduction/rectificationStatus），因此明细按「责任人员 / 责任单位 / 原因」三个维度展示——
 * 全部为后端聚合返回的真实行，人员行含工号/岗位/部门，可追溯到具体考核对象，不虚构指标分值。
 */
import type { DataTableColumns } from 'naive-ui';

import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { computed, h, ref } from 'vue';

import {
  NCard,
  NDataTable,
  NRadioButton,
  NRadioGroup,
  NStatistic,
} from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.DeductionData;
}>();

type DetailTab = 'person' | 'department' | 'reason';
const currentTab = ref<DetailTab>('person');

type PersonRow = AssessmentAnalysisApi.PersonDeductionItem;
type DeptRow = AssessmentAnalysisApi.DepartmentDeductionItem;
type ReasonRow = AssessmentAnalysisApi.ReasonAnalysisItem;

function renderDeduction(value: number, danger = false) {
  return h(
    'span',
    { class: danger ? 'deduction-points danger' : 'deduction-points' },
    String(value),
  );
}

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

const deptColumns: DataTableColumns<DeptRow> = [
  { title: '部门名称', key: 'deptName', width: 180 },
  { title: '事故次数', key: 'accidentCount', width: 100, align: 'center' },
  { title: '三违次数', key: 'violationCount', width: 100, align: 'center' },
  { title: '逾期整改', key: 'overdueCount', width: 100, align: 'center' },
  { title: '总扣分', key: 'totalDeduction', width: 100, align: 'center', render: (row) => renderDeduction(row.totalDeduction, true) },
];

const reasonColumns: DataTableColumns<ReasonRow> = [
  { title: '原因类别', key: 'reasonType', width: 130 },
  { title: '具体原因', key: 'subReason', width: 220 },
  { title: '次数', key: 'count', width: 80, align: 'center' },
  { title: '扣分数', key: 'deductionPoints', width: 100, align: 'center', render: (row) => renderDeduction(row.deductionPoints) },
  { title: '严重程度', key: 'severity', width: 100, align: 'center' },
];

// 明细合计：与责任人员/单位/原因行的扣分求和一致（展示层合计，非新口径）
const personTotal = computed(() =>
  props.data.personDeduction.reduce((sum, r) => sum + (r.totalDeduction ?? 0), 0),
);
const deptTotal = computed(() =>
  props.data.departmentDeduction.reduce((sum, r) => sum + (r.totalDeduction ?? 0), 0),
);
const reasonTotal = computed(() =>
  props.data.reasonAnalysis.reduce((sum, r) => sum + (r.deductionPoints ?? 0), 0),
);

const summaryValue = computed(() => {
  if (currentTab.value === 'person') return personTotal.value;
  if (currentTab.value === 'department') return deptTotal.value;
  return reasonTotal.value;
});

const summaryLabel = computed(() => {
  if (currentTab.value === 'person') return '人员扣分合计';
  if (currentTab.value === 'department') return '单位扣分合计';
  return '原因扣分合计';
});

const tabOptions: Array<{ label: string; value: DetailTab }> = [
  { label: '责任人员明细', value: 'person' },
  { label: '责任单位明细', value: 'department' },
  { label: '原因明细', value: 'reason' },
];
</script>

<template>
  <div class="deduction-detail">
    <NCard :bordered="false" class="mb-4">
      <div class="selector-row">
        <span class="selector-label">扣分明细维度:</span>
        <NRadioGroup v-model:value="currentTab">
          <NRadioButton
            v-for="opt in tabOptions"
            :key="opt.value"
            :value="opt.value"
          >
            {{ opt.label }}
          </NRadioButton>
        </NRadioGroup>
        <NStatistic :label="summaryLabel" class="summary-statistic">
          {{ summaryValue }} 分
        </NStatistic>
      </div>
    </NCard>

    <NCard v-if="currentTab === 'person'" :bordered="false">
      <NDataTable
        :columns="personColumns"
        :data="data.personDeduction"
        :pagination="false"
        :row-key="(r: any) => r.employeeId"
        :scroll-x="900"
      />
    </NCard>

    <NCard v-else-if="currentTab === 'department'" :bordered="false">
      <NDataTable
        :columns="deptColumns"
        :data="data.departmentDeduction"
        :pagination="false"
        :row-key="(r: any) => r.deptName"
      />
    </NCard>

    <NCard v-else :bordered="false">
      <NDataTable
        :columns="reasonColumns"
        :data="data.reasonAnalysis"
        :pagination="false"
        :row-key="(r: any) => `${r.reasonType}-${r.subReason}`"
      />
    </NCard>
  </div>
</template>

<style scoped>
.deduction-detail .selector-row {
  display: flex;
  align-items: center;
  gap: 16px;
}

.deduction-detail .selector-label {
  color: hsl(var(--foreground));
  font-size: 14px;
  font-weight: 600;
}

.deduction-detail .summary-statistic {
  margin-left: auto;
}

.deduction-detail .deduction-points {
  color: hsl(var(--warning));
  font-weight: 600;
}

.deduction-detail .deduction-points.danger {
  color: hsl(var(--error));
}
</style>
