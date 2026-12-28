<script lang="ts" setup>
/**
 * 公司HSE考核分析中心（web-naive）
 * 从 web-antd 1:1 移植外壳：Page → HsePageLayout；Tabs/Select/Button → NTabs/NSelect/NButton。
 * 数据统一通过 assessment-analysis API 的 5 个端点拉取，分发给各子组件（props 驱动）。
 */
import {
  getAssessmentDeduction,
  getAssessmentGoals,
  getAssessmentOverview,
  getDepartmentRanking,
  getTownshipRanking,
} from '#/api/hse/assessment-analysis';

import { IconifyIcon } from '@vben/icons';
import {
  NAlert,
  NButton,
  NSelect,
  NSpace,
  NTabPane,
  NTabs,
} from 'naive-ui';

import { HseAsyncNotice, HsePageLayout } from '#/components/hse';
import { useHsePermission } from '#/composables/useHsePermission';
import { useAsyncSources } from '#/composables/useAsyncState';
import { computed, onMounted, ref } from 'vue';

import AssessmentOverview from './AssessmentOverview.vue';
import DepartmentRanking from './DepartmentRanking.vue';
import DeductionAnalysis from './DeductionAnalysis.vue';
import DeductionDetail from './DeductionDetail.vue';
import GoalsAssociation from './GoalsAssociation.vue';
import IndicatorAnalysis from './IndicatorAnalysis.vue';
import TargetProgress from './TargetProgress.vue';
import TownshipRanking from './TownshipRanking.vue';
import { message } from '#/adapter/naive';

defineOptions({ name: 'HseAssessmentAnalysis' });

// 考核分析读取口径：hse:objectives:view 或 hse:training:assessment:view；
// 无权限不发起统计请求、不展示统计数据。
const { canAny } = useHsePermission();
const canViewAssessment = computed(() =>
  canAny(['hse:objectives:view', 'hse:training:assessment:view']),
);

const currentYear = new Date().getFullYear();
const activeTab = ref('overview');
const selectedPeriod = ref('year');

const periodOptions = [
  { label: '年度', value: 'year' },
  { label: '季度', value: 'quarter' },
  { label: '月度', value: 'month' },
];

const sources = useAsyncSources({
  overview: { fetcher: getAssessmentOverview, label: '考核总览' },
  department: { fetcher: getDepartmentRanking, label: '部门排名' },
  township: { fetcher: getTownshipRanking, label: '乡镇排名' },
  goals: { fetcher: getAssessmentGoals, label: '目标责任书' },
  deduction: { fetcher: getAssessmentDeduction, label: '扣分分析' },
});

const src = sources.sources;
const failureText = computed(() =>
  sources.failures.map((f) => `${f.label}：${f.message}`).join('；'),
);

async function fetchData() {
  if (!canViewAssessment.value) return;
  await sources.loadAll();
}

async function reload(key: string) {
  await sources.reload(key);
}

function handleExport() {
  message.info('报告导出功能开发中');
}

onMounted(() => {
  fetchData();
});
</script>

<template>
  <HsePageLayout
    :title="$t('page.hse.assessmentAnalysis')"
    :description="`${currentYear}年度考核数据总览`"
  >
    <template #extra>
      <NSpace :size="8">
        <NSelect v-model:value="selectedPeriod" :options="periodOptions" style="width: 120px" />
        <NButton v-if="canViewAssessment" type="primary" @click="handleExport">
          <template #icon><IconifyIcon icon="lucide:download" :size="16" /></template>
          导出报告
        </NButton>
      </NSpace>
    </template>

    <NAlert v-if="!canViewAssessment" type="info" :bordered="false" class="mb-3">
      当前角色无考核分析权限（hse:objectives:view / hse:training:assessment:view），不发起统计请求、不展示统计数据。
    </NAlert>
    <HseAsyncNotice
      v-if="canViewAssessment && ['forbidden', 'partial', 'unavailable'].includes(sources.status)"
      class="mb-3"
      :status="sources.status"
      :error="failureText"
      :partial-text="failureText"
      @retry="sources.reloadFailed"
    />

    <NTabs v-if="canViewAssessment" v-model:value="activeTab" type="line" display-directive="show:lazy">
      <NTabPane name="overview" tab="考核总览">
        <HseAsyncNotice
          :status="src.overview.status"
          :error="src.overview.error"
          empty-text="暂无考核总览数据"
          @retry="reload('overview')"
        >
          <AssessmentOverview v-if="src.overview.data" :data="src.overview.data" />
        </HseAsyncNotice>
      </NTabPane>
      <NTabPane name="department" tab="部门排名">
        <HseAsyncNotice
          :status="src.department.status"
          :error="src.department.error"
          empty-text="暂无部门排名数据"
          @retry="reload('department')"
        >
          <DepartmentRanking v-if="src.department.data" :data="src.department.data" />
        </HseAsyncNotice>
      </NTabPane>
      <NTabPane name="township" tab="乡镇排名">
        <HseAsyncNotice
          :status="src.township.status"
          :error="src.township.error"
          empty-text="暂无乡镇排名数据"
          @retry="reload('township')"
        >
          <TownshipRanking v-if="src.township.data" :data="src.township.data" />
        </HseAsyncNotice>
      </NTabPane>
      <NTabPane name="indicator" tab="指标分析">
        <HseAsyncNotice
          :status="src.overview.status"
          :error="src.overview.error"
          empty-text="暂无指标分析数据"
          @retry="reload('overview')"
        >
          <IndicatorAnalysis v-if="src.overview.data" :data="src.overview.data" />
        </HseAsyncNotice>
      </NTabPane>
      <NTabPane name="goals" tab="目标责任书">
        <HseAsyncNotice
          :status="src.goals.status"
          :error="src.goals.error"
          empty-text="暂无目标责任书数据"
          @retry="reload('goals')"
        >
          <GoalsAssociation v-if="src.goals.data" :data="src.goals.data" />
        </HseAsyncNotice>
      </NTabPane>
      <NTabPane name="target" tab="目标完成进度">
        <HseAsyncNotice
          :status="src.goals.status"
          :error="src.goals.error"
          empty-text="暂无目标进度数据"
          @retry="reload('goals')"
        >
          <TargetProgress v-if="src.goals.data" :data="src.goals.data" />
        </HseAsyncNotice>
      </NTabPane>
      <NTabPane name="deduction" tab="扣分原因分析">
        <HseAsyncNotice
          :status="src.deduction.status"
          :error="src.deduction.error"
          empty-text="暂无扣分分析数据"
          @retry="reload('deduction')"
        >
          <DeductionAnalysis v-if="src.deduction.data" :data="src.deduction.data" />
        </HseAsyncNotice>
      </NTabPane>
      <NTabPane name="detail" tab="扣分明细">
        <HseAsyncNotice
          :status="src.deduction.status"
          :error="src.deduction.error"
          empty-text="暂无扣分明细数据"
          @retry="reload('deduction')"
        >
          <DeductionDetail v-if="src.deduction.data" :data="src.deduction.data" />
        </HseAsyncNotice>
      </NTabPane>
    </NTabs>
  </HsePageLayout>
</template>

<style scoped>
.tab-empty {
  padding: 48px 0;
}
</style>
