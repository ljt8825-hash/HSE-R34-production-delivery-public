<script lang="ts" setup>
/**
 * 指标分析（web-naive）
 * antd 版 IndicatorAnalysis.vue 的数据来自另一个 API（AssessmentApi.IndicatorAnalysisData，
 * 含 categories/chartData）；naive 壳传入的是 AssessmentAnalysisApi.OverviewData，
 * 因此本组件从 OverviewData 中真实存在的 targets/actual/completionRates 三组后端字段
 * 派生指标对照表与完成率图表。状态仅依据后端 completionRates 阈值做展示分级，
 * 不自行定义评分规则；无完成率口径的指标（如平均风险评分）不显示状态。
 */
import type { DataTableColumns } from 'naive-ui';

import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { h, onMounted, ref, watch } from 'vue';

import type { EchartsUIType } from '@vben/plugins/echarts';

import { EchartsUI, useEcharts } from '@vben/plugins/echarts';
import { NCard, NDataTable, NTag } from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.OverviewData;
}>();

const rateChartRef = ref<EchartsUIType>();
const { renderEcharts } = useEcharts(rateChartRef);

type IndicatorRow = {
  key: string;
  name: string;
  target: string;
  actual: string;
  rate: number | null;
  status: string;
};

function fmt(n: number): string {
  if (n == null) return '-';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function statusFromRate(rate: number | null): string {
  if (rate == null) return '-';
  if (rate >= 95) return '优秀';
  if (rate >= 80) return '良好';
  if (rate >= 60) return '预警';
  return '危险';
}

/** 目标来源标记：unconfigured=兜底目录值，页面显示未配置（WP-06 口径） */
function isUnconfigured(key: string): boolean {
  return props.data.targetsMeta?.[key] === 'unconfigured';
}

function targetCell(key: string, display: string): string {
  return isUnconfigured(key) ? '未配置' : display;
}

function statusCell(key: string, rate: number | null): string {
  return isUnconfigured(key) ? '未配置' : statusFromRate(rate);
}

function statusType(status: string): 'success' | 'info' | 'warning' | 'error' | 'default' {
  if (status === '优秀') return 'success';
  if (status === '良好') return 'info';
  if (status === '预警') return 'warning';
  if (status === '危险') return 'error';
  return 'default';
}

const rows = (): IndicatorRow[] => {
  const { targets, actual, completionRates } = props.data;
  return [
    {
      key: 'accidentCount',
      name: '事故起数',
      target: targetCell('accidentCount', `${targets.accidentCount} 起`),
      actual: `${actual.accidentCount} 起`,
      rate: completionRates.accidentTargetRate,
      status: statusCell('accidentCount', completionRates.accidentTargetRate),
    },
    {
      key: 'majorAccidentCount',
      name: '重大事故起数',
      target: targetCell('majorAccidentCount', `${targets.majorAccidentCount} 起`),
      actual: `${actual.majorAccidentCount} 起`,
      rate: null,
      status: isUnconfigured('majorAccidentCount') ? '未配置' : '-',
    },
    {
      key: 'accidentWeightedIndex',
      name: '事故加权指数',
      target: targetCell('accidentWeightedIndex', fmt(targets.accidentWeightedIndex)),
      actual: fmt(actual.accidentWeightedIndex),
      rate: completionRates.accidentIndexRate,
      status: statusCell('accidentWeightedIndex', completionRates.accidentIndexRate),
    },
    {
      key: 'violationCount',
      name: '三违次数',
      target: targetCell('violationCount', `${targets.violationCount} 次`),
      actual: `${actual.violationCount} 次`,
      rate: completionRates.violationTargetRate,
      status: statusCell('violationCount', completionRates.violationTargetRate),
    },
    {
      key: 'trainingCompletionRate',
      name: '培训完成率',
      target: targetCell('trainingCompletionRate', `${targets.trainingCompletionRate}%`),
      actual: completionRates.trainingCompletionRate == null ? '无数据' : `${fmt(completionRates.trainingCompletionRate)}%`,
      rate: completionRates.trainingCompletionRate,
      status: statusCell('trainingCompletionRate', completionRates.trainingCompletionRate),
    },
    {
      key: 'rectificationRate',
      name: '隐患整改率',
      target: targetCell('rectificationRate', `${targets.rectificationRate}%`),
      actual: `${fmt(completionRates.rectificationRate)}%`,
      rate: completionRates.rectificationRate,
      status: statusCell('rectificationRate', completionRates.rectificationRate),
    },
    {
      key: 'avgRiskScore',
      name: '平均风险评分',
      target: targetCell('avgRiskScore', fmt(targets.avgRiskScore)),
      actual: fmt(actual.riskAvgScore),
      rate: null,
      status: isUnconfigured('avgRiskScore') ? '未配置' : '-',
    },
    {
      key: 'demeritRate',
      name: '扣分率',
      target: targetCell('demeritRate', `${targets.demeritRate}%`),
      actual: `${fmt(actual.demeritRate)}%`,
      rate: completionRates.demeritRate,
      status: statusCell('demeritRate', completionRates.demeritRate),
    },
    {
      key: 'gridInspectionCompliance',
      name: '网格巡查合规率',
      target: targetCell('gridInspectionCompliance', `${targets.gridInspectionCompliance}%`),
      actual: `${fmt(actual.gridInspectionCompliance)}%`,
      rate: completionRates.gridInspectionCompliance,
      status: statusCell('gridInspectionCompliance', completionRates.gridInspectionCompliance),
    },
  ];
};

const columns: DataTableColumns<IndicatorRow> = [
  { title: '指标名称', key: 'name', width: 180 },
  { title: '目标值', key: 'target', width: 110, align: 'center', render: (r) => h('span', { class: 'indicator-target' }, r.target) },
  { title: '当前值', key: 'actual', width: 110, align: 'center', render: (r) => h('span', { class: 'indicator-value' }, r.actual) },
  {
    title: '完成率',
    key: 'rate',
    width: 100,
    align: 'center',
    render: (r) => (r.rate == null ? h('span', '-') : h('span', { class: 'indicator-value' }, `${Math.round(r.rate)}%`)),
  },
  {
    title: '状态',
    key: 'status',
    width: 100,
    align: 'center',
    render: (r) => h(NTag, { type: statusType(r.status), size: 'small', bordered: r.status === '-' }, { default: () => r.status }),
  },
];

const chartData = () => {
  const rates = props.data.completionRates;
  return [
    { name: '事故目标率', value: Math.round(rates.accidentTargetRate) },
    { name: '事故指数率', value: Math.round(rates.accidentIndexRate) },
    // 三违目标未配置时后端返回 null，不计入图表（不以兜底值伪装）
    ...(rates.violationTargetRate == null
      ? []
      : [{ name: '三违目标率', value: Math.round(rates.violationTargetRate) }]),
    // 培训无有效考核记录时后端返回 null，不计入图表（不以 0 伪装）
    ...(rates.trainingCompletionRate == null
      ? []
      : [{ name: '培训完成率', value: Math.round(rates.trainingCompletionRate) }]),
    { name: '隐患整改率', value: Math.round(rates.rectificationRate) },
    { name: '扣分率', value: Math.round(rates.demeritRate) },
    { name: '网格巡查合规率', value: Math.round(rates.gridInspectionCompliance) },
  ];
};

function initChart() {
  const items = chartData();
  renderEcharts({
    tooltip: { trigger: 'axis', backgroundColor: '#ffffff', textStyle: { color: '#1f1f1f' }, formatter: '{b}: {c}%' },
    grid: { left: '3%', right: '6%', bottom: '3%', top: '8%', containLabel: true },
    xAxis: {
      type: 'value',
      max: 100,
      axisLabel: { color: '#1f1f1f', formatter: '{value}%' },
      splitLine: { lineStyle: { color: '#f0f0f0', type: 'dashed' } },
    },
    yAxis: {
      type: 'category',
      data: items.map((i) => i.name),
      axisLabel: { color: '#1f1f1f' },
      axisLine: { lineStyle: { color: '#f0f0f0' } },
    },
    series: [
      {
        name: '完成率',
        type: 'bar',
        data: items.map((i) => ({
          value: i.value,
          itemStyle: {
            color:
              i.value >= 95 ? '#52c41a' : i.value >= 80 ? '#1890ff' : i.value >= 60 ? '#faad14' : '#f5222d',
            borderRadius: [0, 4, 4, 0],
          },
        })),
        barWidth: '55%',
        label: { show: true, position: 'right', fontSize: 12, color: '#1f1f1f', formatter: '{c}%' },
      },
    ],
  });
}

onMounted(() => {
  initChart();
});

watch(
  () => props.data,
  () => {
    initChart();
  },
  { deep: true },
);
</script>

<template>
  <div class="indicator-analysis">
    <NCard :bordered="false" class="mb-4" title="考核指标对照（目标值 / 当前值 / 后端完成率口径）">
      <NDataTable :columns="columns" :data="rows()" :pagination="false" :row-key="(r: any) => r.key" />
    </NCard>

    <NCard :bordered="false" title="完成率分布（%）">
      <EchartsUI ref="rateChartRef" style="width: 100%; height: 300px" />
    </NCard>
  </div>
</template>

<style scoped>
.indicator-analysis .indicator-value {
  color: hsl(var(--foreground));
  font-weight: 600;
}

.indicator-analysis .indicator-target {
  color: hsl(var(--muted-foreground));
}
</style>
