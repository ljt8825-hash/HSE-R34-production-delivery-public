<script lang="ts" setup>
/**
 * 考核总览（web-naive）
 * 参照 web-antd views/hse/assessment-analysis/AssessmentOverview.vue 1:1 移植：
 * Card/Row/Col/Statistic/Tag → NCard/NGrid/NGi/NStatistic/NTag；
 * EchartsUI 主题色改用 hex 字面量（Canvas 无法解析 CSS 变量，见 cockpit-dashboard/RiskTrend.vue 惯例）。
 * 数据契约：AssessmentAnalysisApi.OverviewData（外壳 props 驱动，本组件不自行请求）。
 */
import type { EchartsUIType } from '@vben/plugins/echarts';

import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { onMounted, ref, watch } from 'vue';

import { IconifyIcon } from '@vben/icons';
import { EchartsUI, useEcharts } from '@vben/plugins/echarts';
import {
  NCard,
  NGrid,
  NGi,
  NStatistic,
  NTag,
} from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.OverviewData;
}>();

const trendChartRef = ref<EchartsUIType>();
const { renderEcharts } = useEcharts(trendChartRef);

function getRateTagType(rate: number): 'success' | 'info' | 'warning' | 'error' {
  if (rate >= 95) return 'success';
  if (rate >= 80) return 'info';
  if (rate >= 60) return 'warning';
  return 'error';
}

function formatMoney(value: number): string {
  if (value >= 10_000) {
    return `${(value / 10_000).toFixed(2)} 万`;
  }
  return `${value.toFixed(2)}`;
}

function initTrendChart() {
  const years = props.data.trend.map((t) => t.year);
  const accidentCounts = props.data.trend.map((t) => t.accidentCount);
  const weightedIndices = props.data.trend.map((t) => t.weightedIndex);

  renderEcharts({
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#ffffff',
      textStyle: { color: '#1f1f1f' },
      formatter: (params: any) => {
        const year = params[0]?.name;
        let html = `<div style="font-weight:bold;margin-bottom:8px">${year}年</div>`;
        params.forEach((item: any) => {
          const unit =
            item.seriesName === '经济损失'
              ? ' 元'
              : item.seriesName === '事故指数'
                ? ' 分'
                : ' 起';
          html += `<div style="display:flex;justify-content:space-between;gap:20px"><span>${item.seriesName}</span><span style="font-weight:bold">${item.value}${unit}</span></div>`;
        });
        return html;
      },
    },
    legend: { data: ['事故起数', '事故指数', '经济损失'], top: 0, textStyle: { color: '#1f1f1f' } },
    grid: { left: '3%', right: '4%', bottom: '3%', top: '15%', containLabel: true },
    xAxis: {
      type: 'category',
      data: years,
      axisLine: { lineStyle: { color: '#f0f0f0' } },
      axisLabel: { formatter: '{value}年', color: '#1f1f1f' },
    },
    yAxis: [
      {
        type: 'value',
        name: '数量',
        position: 'left',
        axisLabel: { color: '#1f1f1f' },
        splitLine: { lineStyle: { color: '#f0f0f0', type: 'dashed' } },
      },
      {
        type: 'value',
        name: '经济损失(元)',
        position: 'right',
        axisLabel: { color: '#1f1f1f' },
        splitLine: { lineStyle: { color: '#f0f0f0', type: 'dashed' } },
      },
    ],
    series: [
      { name: '事故起数', type: 'bar', data: accidentCounts, itemStyle: { color: '#f5222d' } },
      {
        name: '事故指数',
        type: 'line',
        data: weightedIndices,
        itemStyle: { color: '#1890ff' },
        smooth: true,
        lineStyle: { width: 3 },
      },
      {
        name: '经济损失',
        type: 'line',
        yAxisIndex: 1,
        data: props.data.trend.map((t) => t.totalLoss),
        itemStyle: { color: '#faad14' },
        smooth: true,
      },
    ],
  });
}

onMounted(() => {
  initTrendChart();
});

watch(
  () => props.data,
  () => {
    initTrendChart();
  },
  { deep: true },
);
</script>

<template>
  <div class="assessment-overview">
    <NGrid :x-gap="16" :y-gap="16" cols="1 s:2 l:4" responsive="screen" class="mb-4">
      <NGi>
        <NCard :bordered="false">
          <NStatistic label="事故起数">
            <template #prefix><IconifyIcon icon="lucide:alert-circle" /></template>
            {{ data.actual.accidentCount }} 起
          </NStatistic>
          <div class="metric-target">目标：{{ data.targets.accidentCount }} 起</div>
          <NTag :type="getRateTagType(data.completionRates.accidentTargetRate)" size="small">
            完成率 {{ Math.round(data.completionRates.accidentTargetRate) }}%
          </NTag>
        </NCard>
      </NGi>
      <NGi>
        <NCard :bordered="false">
          <NStatistic label="三违次数">
            <template #prefix><IconifyIcon icon="lucide:alert-triangle" /></template>
            {{ data.actual.violationCount }} 次
          </NStatistic>
          <div class="metric-target">
            目标：<template v-if="data.targetsMeta?.violationCount === 'confirmed'">{{ data.targets.violationCount }} 次</template><template v-else>未配置</template>
          </div>
          <NTag
            v-if="data.completionRates.violationTargetRate != null"
            :type="getRateTagType(data.completionRates.violationTargetRate)"
            size="small"
          >
            完成率 {{ Math.round(data.completionRates.violationTargetRate) }}%
          </NTag>
          <NTag v-else size="small">目标未配置</NTag>
        </NCard>
      </NGi>
      <NGi>
        <NCard :bordered="false">
          <NStatistic label="培训完成率">
            <template #prefix><IconifyIcon icon="lucide:graduation-cap" /></template>
            <template v-if="data.trainingMetric.status === 'available' && data.trainingMetric.rate != null">
              {{ data.trainingMetric.rate }}%
            </template>
            <template v-else>无数据</template>
          </NStatistic>
          <div class="metric-target">
            目标：<template v-if="data.targetsMeta?.trainingCompletionRate === 'confirmed'">{{ data.targets.trainingCompletionRate }}%</template><template v-else>未配置</template>
          </div>
          <NTag
            v-if="data.trainingMetric.status === 'available'"
            :type="getRateTagType(data.trainingMetric.rate ?? 0)"
            size="small"
          >
            合格 {{ data.trainingMetric.counts.qualified }}/{{ data.trainingMetric.counts.assessed }} 条有效考核
          </NTag>
          <NTag v-else-if="data.trainingMetric.status === 'untrained_only'" type="warning" size="small">
            仅有未培训记录
          </NTag>
          <NTag v-else size="small">无培训记录</NTag>
          <div class="metric-source">
            未培训 {{ data.trainingMetric.counts.untrained }} · 结果缺失 {{ data.trainingMetric.counts.incomplete }}
          </div>
        </NCard>
      </NGi>
      <NGi>
        <NCard :bordered="false">
          <NStatistic label="隐患整改率">
            <template #prefix><IconifyIcon icon="lucide:check-circle" /></template>
            {{ Math.round(data.completionRates.rectificationRate) }}%
          </NStatistic>
          <div class="metric-target">目标：{{ data.targets.rectificationRate }}%</div>
          <NTag :type="getRateTagType(data.completionRates.rectificationRate)" size="small">
            {{ data.actual.hazardCompletedCount }}/{{ data.actual.hazardCount }} 项完成
          </NTag>
        </NCard>
      </NGi>
    </NGrid>

    <NCard :bordered="false" class="mb-4" title="年度关键指标">
      <NGrid :x-gap="16" :y-gap="16" cols="2 s:3 l:6" responsive="screen">
        <NGi><NStatistic label="重大事故" :value="data.actual.majorAccidentCount" /></NGi>
        <NGi><NStatistic label="事故指数" :value="data.actual.accidentWeightedIndex" /></NGi>
        <NGi><NStatistic label="死亡人数" :value="data.actual.accidentCasualties" /></NGi>
        <NGi><NStatistic label="受伤人数" :value="data.actual.accidentInjuries" /></NGi>
        <NGi><NStatistic label="经济损失" :value="formatMoney(data.actual.accidentLoss)" /></NGi>
        <NGi><NStatistic label="严重三违" :value="data.actual.violationSeriousCount" /></NGi>
        <NGi><NStatistic label="逾期整改" :value="data.actual.hazardOverdueCount" /></NGi>
        <NGi><NStatistic label="扣分驾驶员" :value="data.actual.demeritDriverCount" /></NGi>
        <NGi><NStatistic label="本年扣分" :value="data.actual.currentYearDemeritPoints" /></NGi>
        <NGi><NStatistic label="扣分率" :value="data.actual.demeritRate" /></NGi>
        <NGi><NStatistic label="网格巡查合规率" :value="data.actual.gridInspectionCompliance" /></NGi>
        <NGi><NStatistic label="平均风险评分" :value="Math.round(data.actual.riskAvgScore)" /></NGi>
      </NGrid>
    </NCard>

    <NCard :bordered="false" class="mb-4" title="培训指标来源与统计口径">
      <div class="training-metric-source">
        <div>
          来源：<strong>{{ data.trainingMetric.source.table }}</strong>
          （{{ data.trainingMetric.period.start }} ~ {{ data.trainingMetric.period.end }}，按
          {{ data.trainingMetric.source.periodField }} 统计，排除已删除记录）
        </div>
        <div>
          口径：{{ data.trainingMetric.source.formula }}。排除：{{ data.trainingMetric.source.excluded.join('；') }}。
        </div>
        <div>
          本期记录 {{ data.trainingMetric.counts.total }} 条：合格 {{ data.trainingMetric.counts.qualified }}、不合格
          {{ data.trainingMetric.counts.unqualified }}、其它有效结果 {{ data.trainingMetric.counts.other }}；未培训
          {{ data.trainingMetric.counts.untrained }}、结果缺失 {{ data.trainingMetric.counts.incomplete }}。
        </div>
        <div>当前状态：{{ data.trainingMetric.statusText }}</div>
      </div>
    </NCard>

    <NCard :bordered="false" class="mb-4" title="年度事故趋势（近5年）">
      <EchartsUI ref="trendChartRef" style="width: 100%; height: 280px" />
    </NCard>

    <NCard
      v-if="data.actual.gridChiefStats && data.actual.gridChiefStats.length > 0"
      :bordered="false"
      title="网格长巡查统计"
    >
      <NGrid :x-gap="16" :y-gap="16" cols="1 s:2 l:4" responsive="screen">
        <NGi v-for="stat in data.actual.gridChiefStats" :key="stat.gridLevel">
          <NCard size="small" :bordered="false">
            <NStatistic label="网格长" :value="stat.chiefCount" />
            <NStatistic label="巡查" :value="stat.inspectionCount" />
          </NCard>
        </NGi>
      </NGrid>
    </NCard>
  </div>
</template>

<style scoped>
.assessment-overview .metric-target {
  margin: 8px 0;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}

.assessment-overview .metric-source {
  margin-top: 6px;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}

.assessment-overview .training-metric-source {
  display: grid;
  gap: 6px;
  font-size: 13px;
  line-height: 1.6;
  color: hsl(var(--muted-foreground));
}
</style>
