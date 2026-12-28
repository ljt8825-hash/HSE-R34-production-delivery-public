<script lang="ts" setup>
/**
 * 目标责任书关联展示（web-naive）
 * 参照 web-antd views/hse/assessment-analysis/GoalsAssociation.vue 1:1 移植。
 * 数据契约：AssessmentAnalysisApi.GoalsData（外壳 props 驱动）——
 * goals[]（目标值/实际值/差距/完成率/状态均为后端口径）+ contractVersion 责任书版本。
 */
import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { computed } from 'vue';

import { IconifyIcon } from '@vben/icons';
import {
  NAlert,
  NCard,
  NGrid,
  NGi,
  NProgress,
  NTag,
} from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.GoalsData;
}>();

const completedCount = computed(
  () => props.data.goals.filter((g) => g.status === 'completed').length,
);
const inProgressCount = computed(
  () => props.data.goals.filter((g) => g.status === 'in_progress').length,
);
const warningCount = computed(
  () => props.data.goals.filter((g) => g.status === 'warning').length,
);
const unconfiguredCount = computed(
  () => props.data.goals.filter((g) => g.status === 'unconfigured').length,
);

function getCategoryIcon(category: string): string {
  const icons: Record<string, string> = {
    '安全事故': 'lucide:alert-circle',
    '三违管理': 'lucide:alert-triangle',
    '培训考核': 'lucide:graduation-cap',
    '隐患整改': 'lucide:check-circle',
    '驾驶风险': 'lucide:car',
    '风险管控': 'lucide:shield-alert',
  };
  return icons[category] || 'lucide:target';
}

function statusType(status: AssessmentAnalysisApi.GoalStatus): 'default' | 'success' | 'info' | 'warning' {
  const map: Record<AssessmentAnalysisApi.GoalStatus, 'default' | 'success' | 'info' | 'warning'> = {
    completed: 'success',
    in_progress: 'info',
    warning: 'warning',
    unconfigured: 'default',
  };
  return map[status];
}

function statusText(status: AssessmentAnalysisApi.GoalStatus): string {
  const texts: Record<AssessmentAnalysisApi.GoalStatus, string> = {
    completed: '已完成',
    in_progress: '进行中',
    warning: '预警',
    unconfigured: '未配置',
  };
  return texts[status];
}

function statusBorderClass(status: AssessmentAnalysisApi.GoalStatus): string {
  return `status-${status}`;
}

/** 版本状态中文映射（后端 status 为规则枚举） */
const VERSION_STATUS_TEXT: Record<string, string> = {
  draft: '草稿',
  pending: '待签订',
  signed: '生效中',
  archived: '已归档',
  void: '已废止',
};

const contractStatusText = computed(() => {
  const s = props.data.contractVersion?.status;
  return s ? (VERSION_STATUS_TEXT[s] || s) : '';
});
</script>

<template>
  <div class="goals-association">
    <div v-if="data.contractVersion" class="contract-bar">
      <IconifyIcon icon="lucide:file-check" :size="16" />
      <span>{{ data.contractVersion.title }}</span>
      <NTag type="info" size="small">{{ data.contractVersion.version }}</NTag>
      <NTag
        :type="data.contractVersion.status === 'signed' ? 'success' : 'default'"
        size="small"
      >
        {{ contractStatusText }}
      </NTag>
      <span v-if="data.contractVersion.effectiveDate" class="contract-dates">
        生效日期 {{ data.contractVersion.effectiveDate }}
      </span>
    </div>
    <NAlert v-else type="warning" class="mb-4" show-icon>
      当前年度暂无生效的目标责任书版本，以下指标均显示为「未配置」。请前往「目标职责 → 目标责任书版本管理」建立并生效目标责任书。
    </NAlert>

    <NGrid :x-gap="16" :y-gap="16" cols="1 l:2" responsive="screen" class="mb-4">
      <NGi v-for="item in data.goals" :key="item.id">
        <NCard :bordered="false" class="goal-card" :class="statusBorderClass(item.status)">
          <div class="card-inner">
            <div class="card-icon">
              <IconifyIcon :icon="getCategoryIcon(item.category)" :size="28" />
            </div>
            <div class="card-content">
              <div class="card-header">
                <span class="card-name">{{ item.name }}</span>
                <NTag :type="statusType(item.status)" size="small">{{ statusText(item.status) }}</NTag>
              </div>
              <div class="card-values">
                <div class="value-item">
                  <span class="value-label">目标值</span>
                  <span v-if="item.targetStatus === 'unconfigured'" class="value-number value-unconfigured">
                    未配置
                  </span>
                  <span v-else class="value-number">
                    {{ item.targetValue }}<span class="value-unit">{{ item.targetUnit }}</span>
                  </span>
                </div>
                <div class="value-arrow">
                  <IconifyIcon icon="lucide:arrow-right" :size="16" />
                </div>
                <div class="value-item">
                  <span class="value-label">实际值</span>
                  <span v-if="item.actualValue == null" class="value-number value-unconfigured">无数据</span>
                  <span v-else class="value-number">
                    {{ item.actualValue }}<span class="value-unit">{{ item.actualUnit }}</span>
                  </span>
                </div>
              </div>
              <div v-if="item.targetStatus === 'unconfigured'" class="card-progress">
                <span class="progress-text progress-unconfigured">
                  目标未配置，暂不计算完成率
                </span>
              </div>
              <div v-else-if="item.completionRate == null" class="card-progress">
                <span class="progress-text progress-unconfigured">
                  {{ item.dataNote || '暂无有效考核数据，不计算完成率' }}
                </span>
              </div>
              <div v-else class="card-progress">
                <NProgress
                  class="progress-bar"
                  type="line"
                  :percentage="Math.round(item.completionRate || 0)"
                  :status="item.status === 'warning' ? 'error' : 'success'"
                  :show-indicator="false"
                />
                <span class="progress-text">完成率 {{ Math.round(item.completionRate || 0) }}%</span>
              </div>
              <div v-if="item.targetStatus !== 'unconfigured'" class="card-gap" :class="{ danger: item.gap != null && item.gap > 0 }">
                <span>差距: {{ item.gap == null ? '-' : `${item.gap} ${item.targetUnit}` }}</span>
              </div>
              <div class="card-desc">{{ item.description }}</div>
            </div>
          </div>
        </NCard>
      </NGi>
    </NGrid>

    <NGrid :x-gap="16" :y-gap="16" cols="1 s:2 l:4" responsive="screen">
      <NGi>
        <NCard :bordered="false" class="summary-item">
          <span class="summary-icon success"><IconifyIcon icon="lucide:check-circle" :size="24" /></span>
          <span class="summary-count success">{{ completedCount }}</span>
          <span class="summary-label">已完成</span>
        </NCard>
      </NGi>
      <NGi>
        <NCard :bordered="false" class="summary-item">
          <span class="summary-icon info"><IconifyIcon icon="lucide:clock" :size="24" /></span>
          <span class="summary-count info">{{ inProgressCount }}</span>
          <span class="summary-label">进行中</span>
        </NCard>
      </NGi>
      <NGi>
        <NCard :bordered="false" class="summary-item">
          <span class="summary-icon warning"><IconifyIcon icon="lucide:alert-triangle" :size="24" /></span>
          <span class="summary-count warning">{{ warningCount }}</span>
          <span class="summary-label">预警</span>
        </NCard>
      </NGi>
      <NGi>
        <NCard :bordered="false" class="summary-item">
          <span class="summary-icon unconfigured"><IconifyIcon icon="lucide:circle-off" :size="24" /></span>
          <span class="summary-count unconfigured">{{ unconfiguredCount }}</span>
          <span class="summary-label">未配置</span>
        </NCard>
      </NGi>
    </NGrid>
  </div>
</template>

<style scoped>
.goals-association .contract-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  color: hsl(var(--foreground));
  font-size: 14px;
  font-weight: 600;
}

.goals-association .contract-dates {
  color: hsl(var(--muted-foreground));
  font-size: 12px;
  font-weight: normal;
}

.goals-association .goal-card {
  height: 100%;
  border-left: 4px solid hsl(var(--border));
}

.goals-association .goal-card.status-completed { border-left-color: hsl(var(--success)); }
.goals-association .goal-card.status-in_progress { border-left-color: hsl(var(--primary)); }
.goals-association .goal-card.status-warning { border-left-color: hsl(var(--warning)); }
.goals-association .goal-card.status-unconfigured { border-left-color: hsl(var(--muted-foreground)); opacity: 0.85; }

.goals-association .card-inner {
  display: flex;
  gap: 16px;
}

.goals-association .card-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 48px;
  height: 48px;
  background: hsl(var(--muted));
  border-radius: 12px;
}

.goals-association .card-content {
  flex: 1;
  min-width: 0;
}

.goals-association .card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.goals-association .card-name {
  color: hsl(var(--foreground));
  font-size: 15px;
  font-weight: 600;
}

.goals-association .card-values {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 12px;
}

.goals-association .value-item {
  flex: 1;
}

.goals-association .value-label {
  display: block;
  margin-bottom: 4px;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}

.goals-association .value-number {
  color: hsl(var(--foreground));
  font-size: 20px;
  font-weight: 600;
}

.goals-association .value-unit {
  color: hsl(var(--muted-foreground));
  font-size: 12px;
  font-weight: normal;
  margin-left: 2px;
}

.goals-association .value-unconfigured,
.goals-association .progress-unconfigured {
  color: hsl(var(--muted-foreground));
  font-size: 14px;
  font-weight: 500;
}

.goals-association .value-arrow {
  color: hsl(var(--border));
}

.goals-association .card-progress {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.goals-association .progress-bar {
  flex: 1;
}

.goals-association .progress-text {
  color: hsl(var(--success));
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}

.goals-association .card-gap {
  margin-bottom: 8px;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}

.goals-association .card-gap.danger {
  color: hsl(var(--error));
  font-weight: 500;
}

.goals-association .card-desc {
  color: hsl(var(--muted-foreground));
  font-size: 12px;
  line-height: 1.5;
}

.goals-association .summary-item {
  height: 100%;
}

.goals-association .summary-item > .n-card__content {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.goals-association .summary-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  background: hsl(var(--muted));
  border-radius: 10px;
}

.goals-association .summary-icon.success { color: hsl(var(--success)); }
.goals-association .summary-icon.info { color: hsl(var(--primary)); }
.goals-association .summary-icon.warning { color: hsl(var(--warning)); }
.goals-association .summary-icon.unconfigured { color: hsl(var(--muted-foreground)); }

.goals-association .summary-count {
  font-size: 28px;
  font-weight: 700;
}

.goals-association .summary-count.success { color: hsl(var(--success)); }
.goals-association .summary-count.info { color: hsl(var(--primary)); }
.goals-association .summary-count.warning { color: hsl(var(--warning)); }
.goals-association .summary-count.unconfigured { color: hsl(var(--muted-foreground)); }

.goals-association .summary-label {
  color: hsl(var(--muted-foreground));
  font-size: 14px;
}
</style>
