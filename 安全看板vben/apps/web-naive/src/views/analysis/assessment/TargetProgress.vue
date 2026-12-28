<script lang="ts" setup>
/**
 * 目标完成进度（web-naive）
 * antd 版 TargetProgress.vue 数据契约含 responsibleUnit/responsibilityLevel（来自另一个 API）；
 * naive 壳传入 AssessmentAnalysisApi.GoalsData（goals[] 无责任单位/层级字段），
 * 因此表格列仅呈现 GoalsData 中真实存在的字段：名称/类别/目标值/实际值/差距/完成率/状态/说明，
 * 顶部展示责任书版本（GoalsData.contractVersion，可为 null → 默认目标提示）。不虚构字段。
 */
import type { DataTableColumns } from 'naive-ui';

import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { h } from 'vue';

import { IconifyIcon } from '@vben/icons';
import {
  NCard,
  NDataTable,
  NProgress,
  NTag,
} from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.GoalsData;
}>();

type Row = AssessmentAnalysisApi.GoalItem;

function renderProgress(rate: number | null, unconfigured: boolean) {
  if (unconfigured) {
    return h('span', { class: 'value-unconfigured' }, '目标未配置');
  }
  if (rate == null) {
    return h('span', { class: 'value-unconfigured' }, '无有效考核数据');
  }
  return h(NProgress, {
    type: 'line',
    percentage: Math.min(Math.round(rate), 100),
    status: rate >= 100 ? 'success' : rate >= 80 ? 'default' : rate >= 60 ? 'warning' : 'error',
    indicatorPlacement: 'inside',
    style: 'width: 120px',
  });
}

function renderStatus(status: Row['status'] | undefined | null) {
  const map: Record<string, { text: string; type: 'success' | 'info' | 'warning' }> = {
    completed: { text: '已完成', type: 'success' },
    in_progress: { text: '进行中', type: 'info' },
    warning: { text: '预警', type: 'warning' },
    unconfigured: { text: '未配置', type: undefined as never },
  };
  const conf = (status != null && map[status]) || { type: undefined as never, text: String(status ?? '-') };
  const tagProps = conf.type
    ? { type: conf.type, size: 'small' as const }
    : { size: 'small' as const };
  return h(NTag, tagProps, { default: () => conf.text });
}

function renderTargetValue(row: Row) {
  if (row.targetStatus === 'unconfigured' || row.targetValue == null) {
    return h('span', { class: 'value-unconfigured' }, '未配置');
  }
  return h('span', { class: 'value-text' }, `${row.targetValue}${row.targetUnit || ''}`);
}

function renderGap(row: Row) {
  if (row.gap == null || row.targetStatus === 'unconfigured') {
    return h('span', { class: 'value-unconfigured' }, '-');
  }
  return h(
    'span',
    {
      class: row.gap > 0 ? 'gap-negative' : 'gap-positive',
    },
    `${row.gap > 0 ? '+' : ''}${row.gap}${row.targetUnit || ''}`,
  );
}

const columns: DataTableColumns<Row> = [
  { title: '目标名称', key: 'name', width: 180 },
  { title: '类别', key: 'category', width: 110 },
  {
    title: '目标值',
    key: 'targetValue',
    width: 110,
    align: 'center',
    render: renderTargetValue,
  },
  {
    title: '实际值',
    key: 'actualValue',
    width: 110,
    align: 'center',
    render: (row) => {
      if (row.actualValue == null) {
        return h('span', { class: 'value-unconfigured' }, '无数据');
      }
      return h('span', { class: row.gap != null && row.gap > 0 ? 'value-text value-warn' : 'value-text' }, `${row.actualValue}${row.actualUnit || ''}`);
    },
  },
  { title: '差距', key: 'gap', width: 100, align: 'center', render: renderGap },
  {
    title: '完成率',
    key: 'completionRate',
    width: 160,
    render: (row) => renderProgress(row.completionRate, row.targetStatus === 'unconfigured'),
  },
  { title: '状态', key: 'status', width: 90, align: 'center', render: (row) => renderStatus(row.status) },
  { title: '说明', key: 'description', ellipsis: { tooltip: true } },
];

const VERSION_STATUS_TEXT: Record<string, string> = {
  draft: '草稿',
  pending: '待签订',
  signed: '生效中',
  archived: '已归档',
  void: '已废止',
};
</script>

<template>
  <div class="target-progress">
    <NCard v-if="data.contractVersion" :bordered="false" class="mb-4">
      <div class="contract-header">
        <IconifyIcon icon="lucide:file-check" :size="20" class="contract-icon" />
        <span class="contract-name">{{ data.contractVersion.title }}</span>
        <NTag type="info" size="small">{{ data.contractVersion.version }}</NTag>
        <NTag :type="data.contractVersion.status === 'signed' ? 'success' : 'default'" size="small">
          {{ VERSION_STATUS_TEXT[data.contractVersion.status] || data.contractVersion.status }}
        </NTag>
      </div>
      <div class="contract-meta">
        <span>生效日期: {{ data.contractVersion.effectiveDate || '-' }}</span>
        <span>层级: {{ data.contractVersion.contractType }}</span>
        <span>年度: {{ data.currentYear }}</span>
      </div>
    </NCard>
    <NCard v-else :bordered="false" class="mb-4">
      <div class="contract-header">
        <IconifyIcon icon="lucide:file-check" :size="20" class="contract-icon" />
        <span class="contract-name">{{ data.currentYear }}年度HSE目标责任书</span>
        <NTag type="warning" size="small">当前年度无生效版本，目标均未配置</NTag>
      </div>
    </NCard>

    <NCard :bordered="false">
      <NDataTable
        :columns="columns"
        :data="data.goals"
        :pagination="false"
        :row-key="(r: any) => r.id"
        :scroll-x="980"
      />
    </NCard>
  </div>
</template>

<style scoped>
.target-progress .contract-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.target-progress .contract-icon {
  color: hsl(var(--primary));
}

.target-progress .contract-name {
  color: hsl(var(--foreground));
  font-size: 16px;
  font-weight: 600;
}

.target-progress .contract-meta {
  display: flex;
  gap: 24px;
  color: hsl(var(--muted-foreground));
  font-size: 13px;
}

.target-progress .value-text {
  color: hsl(var(--foreground));
  font-weight: 600;
}

.target-progress .value-warn {
  color: hsl(var(--error));
}

.target-progress .gap-negative {
  color: hsl(var(--error));
  font-weight: 600;
}

.target-progress .gap-positive {
  color: hsl(var(--success));
  font-weight: 600;
}

.target-progress .value-unconfigured {
  color: hsl(var(--muted-foreground));
  font-size: 13px;
}
</style>
