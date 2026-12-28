<script lang="ts" setup>
/**
 * 乡镇排名（web-naive）
 * 参照 web-antd views/hse/assessment-analysis/TownshipRanking.vue 1:1 移植：
 * a-radio/a-table/a-tooltip/卡片 → NRadioGroup/NDataTable/NTooltip/NCard。
 * 数据契约：AssessmentAnalysisApi.TownshipRankingData（外壳 props 驱动）。
 * scoreSource: 'manager'（责任书经理评分）/'admin_aggregate'（管理员聚合），空值安全展示。
 */
import type { DataTableColumns } from 'naive-ui';

import type { AssessmentAnalysisApi } from '#/api/hse/assessment-analysis';

import { h, ref } from 'vue';

import { NCard, NDataTable, NGrid, NGi, NRadioButton, NRadioGroup, NTag, NTooltip } from 'naive-ui';

const props = defineProps<{
  data: AssessmentAnalysisApi.TownshipRankingData;
}>();

const viewMode = ref<'table' | 'card'>('table');

type Row = AssessmentAnalysisApi.TownshipRankingItem;

function renderRank(rank: number | null) {
  if (rank == null) return h('span', { class: 'rank-normal' }, '-');
  const label = rank <= 3 ? ['金', '银', '铜'][rank - 1] : String(rank);
  return h(
    NTag,
    { type: rank === 1 || rank === 3 ? 'warning' : 'default', size: 'small', bordered: false, round: true },
    { default: () => (rank <= 3 ? `${label} #${rank}` : String(rank)) },
  );
}

function scoreClass(score: number | null): string {
  if (score == null) return 'score-danger';
  if (score >= 90) return 'score-excellent';
  if (score >= 80) return 'score-good';
  if (score >= 60) return 'score-warning';
  return 'score-danger';
}

function renderScore(score: number | null) {
  return h('span', { class: scoreClass(score) }, score != null ? score.toFixed(1) : '-');
}

function gradeType(grade: string | null): 'success' | 'info' | 'warning' | 'error' | 'default' {
  if (!grade) return 'default';
  if (grade === 'A') return 'success';
  if (grade === 'B') return 'info';
  if (grade === 'C') return 'warning';
  return 'error';
}

function reviewText(status: string | null): string {
  if (!status) return '-';
  const map: Record<string, string> = {
    pending: '待审',
    approved: '已确认（锁定）',
    rejected: '已驳回',
    adjusted: '已调整（锁定）',
  };
  return map[status] ?? status;
}

function renderManager(row: Row) {
  if (row.hasData && row.scoreSource === 'manager') {
    return h('span', row.managerName ?? '-');
  }
  if (row.scoreSource === 'admin_aggregate') {
    return h(
      NTooltip,
      { trigger: 'hover' },
      {
        trigger: () =>
          h('span', { class: 'admin-aggregate' }, `管理员（${row.adminCount ?? '-'}人）`),
        default: () =>
          `管理员聚合得分：${row.adminCount ?? '-'}人平均 ${row.adminAvgScore ?? '-'}，最高 ${row.adminMaxScore ?? '-'}`,
      },
    );
  }
  return h('span', { class: 'rank-normal' }, '无考核对象');
}

const tableColumns: DataTableColumns<Row> = [
  { title: '排名', key: 'rank', width: 80, align: 'center', render: (row) => renderRank(row.overallRank) },
  { title: '乡镇/片区', key: 'townshipName', width: 160 },
  { title: '经理', key: 'manager', width: 130, align: 'center', render: renderManager },
  { title: '综合得分', key: 'scoreTotal', width: 100, align: 'center', render: (row) => renderScore(row.scoreTotal) },
  {
    title: '等级',
    key: 'grade',
    width: 80,
    align: 'center',
    render: (row) =>
      row.grade
        ? h(NTag, { type: gradeType(row.grade), size: 'small' }, { default: () => row.grade })
        : h('span', '-'),
  },
  { title: '审核状态', key: 'reviewStatus', width: 130, align: 'center', render: (row) => reviewText(row.reviewStatus) },
];
</script>

<template>
  <div class="township-ranking">
    <NCard :bordered="false" class="mb-4">
      <div class="ranking-header-row">
        <NRadioGroup v-model:value="viewMode">
          <NRadioButton value="table">列表视图</NRadioButton>
          <NRadioButton value="card">卡片视图</NRadioButton>
        </NRadioGroup>
        <NTag v-if="data.cycleName" type="info" size="small">考核周期：{{ data.cycleName }}</NTag>
      </div>
    </NCard>

    <NCard v-if="viewMode === 'table'" :bordered="false">
      <NDataTable :columns="tableColumns" :data="data.rankings" :pagination="false" :row-key="(r: any) => r.targetId ?? r.townshipId" />
    </NCard>

    <NGrid v-else :x-gap="16" :y-gap="16" cols="1 s:2 l:3" responsive="screen">
      <NGi v-for="item in data.rankings" :key="item.targetId ?? item.townshipId">
        <NCard :bordered="false" class="township-card" :class="scoreClass(item.scoreTotal).replace('score-', 'card-')">
          <div class="card-header">
            <span class="card-rank" :class="item.overallRank != null && item.overallRank <= 3 ? 'rank-top' : 'rank-normal'">
              {{ item.overallRank ?? '-' }}
            </span>
            <span class="card-name">{{ item.townshipName }}</span>
            <NTag v-if="item.grade" :type="gradeType(item.grade)" size="small">{{ item.grade }}</NTag>
          </div>
          <div class="card-manager">
            <span v-if="item.hasData && item.scoreSource === 'manager'">{{ item.managerName }}（经理）</span>
            <span v-else-if="item.scoreSource === 'admin_aggregate'">管理员聚合（{{ item.adminCount ?? '-' }}人平均）</span>
            <span v-else>无考核对象</span>
          </div>
          <div class="card-score">
            <span class="score-value">{{ item.scoreTotal != null ? item.scoreTotal.toFixed(1) : '-' }}</span>
            <span class="score-label">综合得分</span>
          </div>
          <div class="card-stats">
            <div class="stat-item">
              <span class="stat-label">审核</span>
              <span class="stat-value">{{ reviewText(item.reviewStatus) }}</span>
            </div>
            <div v-if="item.scoreSource === 'admin_aggregate'" class="stat-item">
              <span class="stat-label">管理员最高分</span>
              <span class="stat-value">{{ item.adminMaxScore ?? '-' }}</span>
            </div>
          </div>
        </NCard>
      </NGi>
    </NGrid>

    <div v-if="data.noDataTownships && data.noDataTownships.length > 0" class="no-data-note">
      暂无考核数据乡镇：{{ data.noDataTownships.join('、') }}
    </div>
  </div>
</template>

<style scoped>
.township-ranking .ranking-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.township-ranking .admin-aggregate {
  color: hsl(var(--muted-foreground));
  cursor: help;
  text-decoration: underline dotted;
}

.township-ranking .score-excellent { color: hsl(var(--success)); font-weight: 600; }
.township-ranking .score-good { color: hsl(var(--primary)); font-weight: 600; }
.township-ranking .score-warning { color: hsl(var(--warning)); font-weight: 600; }
.township-ranking .score-danger { color: hsl(var(--error)); font-weight: 600; }

.township-ranking .card-excellent { border-left: 4px solid hsl(var(--success)); }
.township-ranking .card-good { border-left: 4px solid hsl(var(--primary)); }
.township-ranking .card-warning { border-left: 4px solid hsl(var(--warning)); }
.township-ranking .card-danger { border-left: 4px solid hsl(var(--error)); }

.township-ranking .township-card .card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.township-ranking .card-rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  font-size: 14px;
  font-weight: 700;
}

.township-ranking .rank-top {
  background: hsl(var(--warning));
  color: hsl(var(--warning-foreground, 0 0% 100%));
}

.township-ranking .rank-normal {
  background: hsl(var(--border));
  color: hsl(var(--muted-foreground));
}

.township-ranking .card-name {
  flex: 1;
  color: hsl(var(--foreground));
  font-size: 15px;
  font-weight: 600;
}

.township-ranking .card-manager {
  margin-bottom: 12px;
  color: hsl(var(--muted-foreground));
  font-size: 13px;
}

.township-ranking .card-score {
  padding: 12px;
  margin-bottom: 12px;
  background: hsl(var(--muted));
  border-radius: 8px;
  text-align: center;
}

.township-ranking .score-value {
  display: block;
  color: hsl(var(--foreground));
  font-size: 32px;
  font-weight: 700;
}

.township-ranking .score-label {
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}

.township-ranking .card-stats .stat-item {
  text-align: center;
}

.township-ranking .card-stats .stat-value {
  display: block;
  color: hsl(var(--foreground));
  font-size: 14px;
  font-weight: 600;
}

.township-ranking .card-stats .stat-label {
  color: hsl(var(--muted-foreground));
  font-size: 11px;
}

.township-ranking .no-data-note {
  margin-top: 12px;
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}
</style>
