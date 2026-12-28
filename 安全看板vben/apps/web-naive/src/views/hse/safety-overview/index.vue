<script lang="ts" setup>
/**
 * 安全总览（HSE-SAFETY-OVERVIEW-REAL-IMPLEMENTATION-01）
 * 项目公司级安全管理总览：展示、汇总、预警与导航，不替代业务模块执行操作。
 *
 * 数据来源：GET /api/hse/safety-overview/summary（只读聚合，逐域降级）。
 * 语义契约：
 *   - 域 status=ok / schema_missing（暂不可用）/ error（故障上浮），绝不把
 *     接口异常或未接入显示为 0；累计与本期分字段，不混用；
 *   - 目标未配置（unconfigured）保留未配置语义，不显示 100% 完成率；
 *   - 组织按 org_type 分层展示（company/department/center/town_center）。
 * 布局：A 顶部管理概况 / B 核心指标 / C 业务情况 / D 组织情况 / E 业务快捷入口。
 */
import type { SafetyOverviewApi } from '#/api/hse/safety-overview';
import { SafetyOverviewApi as api } from '#/api/hse/safety-overview';

import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import {
  NAlert,
  NButton,
  NCard,
  NDivider,
  NEmpty,
  NGrid,
  NGi,
  NSelect,
  NSpin,
  NTag,
} from 'naive-ui';
import { IconifyIcon } from '@vben/icons';

import { HsePageLayout, HseStatCard } from '#/components/hse';
import { useHsePermission } from '#/composables/useHsePermission';
import { message } from '#/adapter/naive';

defineOptions({ name: 'HseSafetyOverview' });

const router = useRouter();
// 安全总览统计仅对持有 hse:overview:view 的角色开放；无权限不发起统计请求。
const { can } = useHsePermission();
const canViewOverview = computed(() => can('hse:overview:view'));

const loading = ref(false);
const data = ref<SafetyOverviewApi.SummaryData | null>(null);
// 聚合接口失败与「业务域未接入」是两回事：失败必须显式提示并可重试，
// 不能把一次网络/服务异常渲染成「未接入」，误导用户以为系统没有该模块。
const loadError = ref(false);
const notReadyText = computed(() => (loadError.value ? '加载失败，请重试' : '未接入'));

const currentYear = new Date().getFullYear();
const year = ref<number>(currentYear);
const month = ref<number | null>(null);
const yearOptions = [0, 1, 2, 3].map((d) => ({
  label: `${currentYear - d}年`,
  value: currentYear - d,
}));
const monthOptions = [
  { label: '全年', value: 0 },
  ...Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1}月`, value: i + 1 })),
];

/** 域就绪 = ok；schema_missing=暂不可用；error=异常（均非 0 值语义） */
function isReady(d: { status?: string } | undefined): boolean {
  return d?.status === 'ok';
}

function domainTag(d: { status?: string; message?: string } | undefined) {
  if (!d) return { text: '未接入', type: 'warning' as const };
  if (d.status === 'schema_missing') return { text: '暂不可用', type: 'warning' as const };
  if (d.status === 'error') return { text: '数据异常', type: 'error' as const };
  return null;
}

const integrity = computed(() => data.value?.integrity);
const integrityTags = computed(() => {
  const i = integrity.value;
  if (!i) return [];
  const tags: Array<{ text: string; type: 'success' | 'warning' | 'error' }> = [];
  if (i.domainsOk > 0) tags.push({ text: `${i.domainsOk} 个业务域正常`, type: 'success' });
  if (i.domainsSchemaMissing > 0)
    tags.push({ text: `${i.domainsSchemaMissing} 个业务域暂不可用`, type: 'warning' });
  if (i.domainsError > 0) tags.push({ text: `${i.domainsError} 个业务域异常`, type: 'error' });
  return tags;
});

const domains = computed(() => data.value?.domains);

// ---- B 区核心指标（每张卡绑定域状态，未就绪显示占位语义而非 0） ----
interface StatCard {
  key: string;
  title: string;
  value: string;
  icon: string;
  color: string;
  ready: boolean;
  tag?: { text: string; type: 'warning' | 'error' };
  subs: Array<{ label: string; value: string }>;
}

function fmt(x: number | undefined | null): string {
  return x == null ? '—' : String(x);
}

const statCards = computed<StatCard[]>(() => {
  const d = domains.value;
  if (!d) return [];
  return [
    {
      key: 'hazardTotal',
      title: '隐患总量（旧链）',
      value: isReady(d.hazard) ? fmt(d.hazard?.cumulative?.total) : '—',
      icon: 'lucide:shield-alert',
      color: 'red',
      ready: isReady(d.hazard),
      tag: domainTag(d.hazard) ?? undefined,
      subs: [
        { label: '本期新增', value: isReady(d.hazard) ? fmt(d.hazard?.period?.count) : '—' },
        { label: '已闭环', value: isReady(d.hazard) ? fmt(d.hazard?.cumulative?.closed) : '—' },
      ],
    },
    {
      key: 'hazardOpen',
      title: '待闭环隐患',
      value: isReady(d.hazard) ? fmt(d.hazard?.cumulative?.open) : '—',
      icon: 'lucide:wrench',
      color: 'orange',
      ready: isReady(d.hazard),
      subs: [{ label: '逾期未闭环', value: isReady(d.hazard) ? fmt(d.hazard?.cumulative?.overdue) : '—' }],
    },
    {
      key: 'reviewPending',
      title: '隐患待复查（新链）',
      value: isReady(d.hazardRecord) ? fmt(d.hazardRecord?.cumulative?.reviewPending) : '—',
      icon: 'lucide:search-check',
      color: 'purple',
      ready: isReady(d.hazardRecord),
      tag: domainTag(d.hazardRecord) ?? undefined,
      subs: [
        { label: '复查驳回', value: isReady(d.hazardRecord) ? fmt(d.hazardRecord?.cumulative?.reviewRejected) : '—' },
        { label: '整改中', value: isReady(d.hazardRecord) ? fmt(d.hazardRecord?.cumulative?.processing) : '—' },
      ],
    },
    {
      key: 'rectOverdue',
      title: '整改逾期（未完成）',
      value: isReady(d.rectification) ? fmt(d.rectification?.cumulative?.overdue) : '—',
      icon: 'lucide:alarm-clock',
      color: 'red',
      ready: isReady(d.rectification),
      tag: domainTag(d.rectification) ?? undefined,
      subs: [
        { label: '整改任务总量', value: isReady(d.rectification) ? fmt(d.rectification?.cumulative?.total) : '—' },
        { label: '已实际完成', value: isReady(d.rectification) ? fmt(d.rectification?.cumulative?.completed) : '—' },
      ],
    },
    {
      key: 'inspection',
      title: '本期检查次数',
      value: isReady(d.inspection) ? fmt(d.inspection?.period?.count) : '—',
      icon: 'lucide:clipboard-list',
      color: 'blue',
      ready: isReady(d.inspection),
      tag: domainTag(d.inspection) ?? undefined,
      subs: [
        { label: '累计检查', value: isReady(d.inspection) ? fmt(d.inspection?.cumulative?.total) : '—' },
        { label: '需整改检查', value: isReady(d.inspection) ? fmt(d.inspection?.cumulative?.needRectification) : '—' },
      ],
    },
    {
      key: 'violation',
      title: '三违数量（累计）',
      value: isReady(d.violation) ? fmt(d.violation?.cumulative?.total) : '—',
      icon: 'lucide:gavel',
      color: 'red',
      ready: isReady(d.violation),
      tag: domainTag(d.violation) ?? undefined,
      subs: [{ label: '本期新增', value: isReady(d.violation) ? fmt(d.violation?.period?.count) : '—' }],
    },
    {
      key: 'training',
      title: '培训覆盖员工数',
      value: isReady(d.training) ? fmt(d.training?.cumulative?.coveredEmployees) : '—',
      icon: 'lucide:graduation-cap',
      color: 'cyan',
      ready: isReady(d.training),
      tag: domainTag(d.training) ?? undefined,
      subs: [
        { label: '培训人次', value: isReady(d.training) ? fmt(d.training?.cumulative?.recordTotal) : '—' },
        { label: '培训时长(h)', value: isReady(d.training) ? fmt(d.training?.cumulative?.totalHours) : '—' },
      ],
    },
    {
      key: 'accident',
      title: '事故事件（累计）',
      value: isReady(d.accident) ? fmt(d.accident?.cumulative?.total) : '—',
      icon: 'lucide:alert-octagon',
      color: 'purple',
      ready: isReady(d.accident),
      tag: domainTag(d.accident) ?? undefined,
      subs: [{ label: '本期发生', value: isReady(d.accident) ? fmt(d.accident?.period?.count) : '—' }],
    },
  ];
});

// ---- C 区业务情况 ----
function breakdownEntries(m: Record<string, number> | undefined, limit = 8) {
  if (!m) return [];
  return Object.entries(m).slice(0, limit);
}

const orgCounts = computed(() => domains.value?.org?.counts ?? {});
const ORG_TYPE_LABEL: Record<string, string> = {
  company: '公司',
  department: '部门',
  center: '作业中心',
  town_center: '乡镇作业中心',
};

const orgGroups = computed(() => {
  const units = domains.value?.org?.units ?? [];
  const order = ['company', 'department', 'center', 'town_center'];
  return order
    .filter((t) => units.some((u) => u.type === t))
    .map((t) => ({
      type: t,
      label: ORG_TYPE_LABEL[t] ?? t,
      count: orgCounts.value[t] ?? 0,
      units: units.filter((u) => u.type === t),
    }));
});

const targetsDomain = computed(() => domains.value?.targets);

// ---- E 区快捷入口（全部为已存在真实路由） ----
const quickEntries = [
  { title: '隐患排查治理', desc: '隐患台账与闭环', icon: 'lucide:shield-alert', path: '/hazards/list' },
  { title: '网格巡查台账', desc: '检查记录（检查管理）', icon: 'lucide:clipboard-list', path: '/ledger/grid' },
  { title: '三违台账', desc: '三违行为记录', icon: 'lucide:gavel', path: '/ledger/violation' },
  { title: '培训计划', desc: '培训教育与台账', icon: 'lucide:graduation-cap', path: '/training/plans' },
  { title: '事故管理', desc: '事故事件处置', icon: 'lucide:alert-circle', path: '/accidents' },
  { title: '目标责任书版本', desc: '目标职责与考核配置', icon: 'lucide:file-stack', path: '/objectives/target-version' },
  { title: '考核分析', desc: '目标完成与评分分析', icon: 'lucide:pie-chart', path: '/overview/assessment-analysis' },
];

function go(path: string) {
  router.push(path);
}

async function load() {
  if (!canViewOverview.value) return;
  loading.value = true;
  try {
    const res: any = await api.getSummary({
      year: year.value,
      ...(month.value ? { month: month.value } : {}),
    });
    // requestClient 已解包 success envelope；res 即 SummaryData
    data.value = res;
    loadError.value = false;
    const i = (res as any)?.integrity;
    if (i && i.domainsError > 0) {
      message.warning(`存在 ${i.domainsError} 个业务域数据异常，详情见对应卡片标注`);
    }
  } catch (e: any) {
    data.value = null;
    loadError.value = true;
    message.error(e?.message || '安全总览数据加载失败');
  } finally {
    loading.value = false;
  }
}

watch([year, month], () => load());
onMounted(() => load());
</script>

<template>
  <HsePageLayout title="安全总览">
    <NAlert
      v-if="!canViewOverview"
      type="info"
      :bordered="false"
      class="mb-3"
      data-testid="ov-no-permission"
    >
      当前角色无安全总览统计权限（hse:overview:view），不发起统计请求、不展示统计数据。
    </NAlert>
    <NAlert
      v-else-if="loadError"
      type="error"
      :bordered="false"
      class="mb-3"
      data-testid="ov-load-error"
    >
      安全总览数据加载失败，当前展示的不是真实统计结果。
      <NButton size="tiny" class="ml-2" data-testid="ov-load-retry" @click="load">
        重试
      </NButton>
    </NAlert>
    <NSpin v-else :show="loading">
      <!-- A 区：顶部管理概况 -->
      <NCard size="small" class="mb-3" data-testid="ov-meta">
        <div class="flex flex-wrap items-center gap-3">
          <span class="font-semibold">统计周期</span>
          <NSelect v-model:value="year" :options="yearOptions" size="small" class="w-28" />
          <NSelect v-model:value="month" :options="monthOptions" size="small" class="w-28" />
          <template v-if="data?.meta">
            <NTag type="info" size="small">{{ data.meta.period.label }}</NTag>
            <NTag size="small">数据更新时间：{{ new Date(data.meta.generatedAt).toLocaleString() }}</NTag>
            <NTag size="small" :bordered="false">{{ data.meta.scopeNote }}</NTag>
          </template>
          <NTag
            v-for="(t, idx) in integrityTags"
            :key="idx"
            :type="t.type"
            size="small"
            data-testid="ov-integrity"
          >
            {{ t.text }}
          </NTag>
          <div class="ml-auto">
            <NButton size="small" type="primary" ghost @click="load">刷新</NButton>
          </div>
        </div>
        <NAlert
          v-if="integrity && integrity.domainsError > 0"
          type="error"
          class="mt-2"
          :bordered="false"
        >
          部分业务域读取异常（真实故障已上浮，不按零数据处理）；相关卡片已标注「数据异常」。
        </NAlert>
        <NAlert
          v-else-if="integrity && integrity.domainsSchemaMissing > 0"
          type="warning"
          class="mt-2"
          :bordered="false"
        >
          部分业务域数据结构未就绪（暂不可用，非零值语义）；相关卡片已标注「暂不可用」。
        </NAlert>
      </NCard>

      <!-- B 区：核心指标 -->
      <NCard title="核心指标" size="small" class="mb-3" data-testid="ov-stats">
        <NGrid :cols="4" :x-gap="12" :y-gap="12" responsive="screen" item-responsive>
          <NGi v-for="c in statCards" :key="c.key" span="4" s="2" m="1" l="1">
            <div class="relative">
              <HseStatCard
                :title="c.title"
                :value="c.ready ? c.value : '—'"
                :icon="c.icon"
                :color="c.color"
              />
              <div class="stat-subs">
                <span v-for="s in c.subs" :key="s.label" class="stat-sub">
                  {{ s.label }}: <b>{{ s.value }}</b>
                </span>
                <NTag v-if="c.tag" :type="c.tag.type" size="tiny" class="stat-tag">
                  {{ c.tag.text }}
                </NTag>
              </div>
            </div>
          </NGi>
        </NGrid>
      </NCard>

      <!-- C 区：业务情况 -->
      <NGrid :cols="2" :x-gap="12" :y-gap="12" responsive="screen" item-responsive class="mb-3">
        <NGi span="2" m="1">
          <NCard title="隐患治理情况（旧链）" size="small">
            <template v-if="isReady(domains?.hazard)">
              <div class="flex flex-wrap gap-2">
                <NTag
                  v-for="[k, v] in breakdownEntries(domains?.hazard?.byLevel)"
                  :key="k"
                  size="small"
                >
                  {{ k }}: {{ v }}
                </NTag>
              </div>
              <NDivider style="margin: 8px 0" />
              <div class="text-xs">
                组织归属：
                已归属 {{ domains?.hazard?.cumulative?.orgAttributed ?? 0 }} 条 /
                未归属 {{ domains?.hazard?.cumulative?.orgUnattributed ?? 0 }} 条
                <span class="text-gray-400">（未归属记录不随意归入部门）</span>
              </div>
            </template>
            <NEmpty v-else :description="`隐患域${domainTag(domains?.hazard)?.text ?? notReadyText}`" />
          </NCard>
        </NGi>
        <NGi span="2" m="1">
          <NCard title="三违状态分布（真实分组）" size="small">
            <template v-if="isReady(domains?.violation)">
              <div class="flex flex-wrap gap-2">
                <NTag
                  v-for="[k, v] in breakdownEntries(domains?.violation?.statusBreakdown)"
                  :key="k"
                  size="small"
                  type="warning"
                >
                  {{ k }}: {{ v }}
                </NTag>
              </div>
            </template>
            <NEmpty v-else :description="`三违域${domainTag(domains?.violation)?.text ?? notReadyText}`" />
          </NCard>
        </NGi>
        <NGi span="2" m="1">
          <NCard title="事故情况（真实分组）" size="small">
            <template v-if="isReady(domains?.accident)">
              <div class="flex flex-wrap gap-2">
                <NTag
                  v-for="[k, v] in breakdownEntries(domains?.accident?.statusBreakdown)"
                  :key="k"
                  size="small"
                  type="error"
                >
                  {{ k }}: {{ v }}
                </NTag>
              </div>
            </template>
            <NEmpty v-else :description="`事故域${domainTag(domains?.accident)?.text ?? notReadyText}`" />
          </NCard>
        </NGi>
        <NGi span="2" m="1">
          <NCard title="培训情况" size="small">
            <template v-if="isReady(domains?.training)">
              <div class="flex flex-wrap gap-2">
                <NTag
                  v-for="[k, v] in breakdownEntries(domains?.training?.plansByStatus)"
                  :key="k"
                  size="small"
                  type="info"
                >
                  计划-{{ k }}: {{ v }}
                </NTag>
              </div>
            </template>
            <NEmpty v-else :description="`培训域${domainTag(domains?.training)?.text ?? notReadyText}`" />
          </NCard>
        </NGi>
        <NGi span="2">
          <NCard title="目标责任落实情况" size="small" data-testid="ov-targets">
            <template v-if="isReady(targetsDomain)">
              <NAlert
                v-if="targetsDomain?.targetStatus === 'unconfigured'"
                type="info"
                :bordered="false"
              >
                {{ data?.meta?.period?.year }} 年度尚未配置生效的目标责任书版本（未配置语义，不以默认值冒充目标）。
                可在「目标职责 → 目标责任书版本管理」中配置并生效。
                <NButton text type="primary" @click="go('/objectives/target-version')">
                  前往配置
                </NButton>
              </NAlert>
              <template v-else>
                <div class="mb-2 text-sm">
                  <NTag type="success" size="small">已配置</NTag>
                  <span class="ml-2">
                    {{ targetsDomain?.version?.title }}
                    （v{{ targetsDomain?.version?.version }}，生效中，{{
                      targetsDomain?.indicators?.length ?? 0
                    }}
                    项已确认目标）
                  </span>
                </div>
                <div class="flex flex-wrap gap-2">
                  <NTag
                    v-for="ind in targetsDomain?.indicators ?? []"
                    :key="ind.key"
                    size="small"
                    :bordered="false"
                  >
                    {{ ind.name }}: {{ ind.targetValue }}{{ ind.unit ?? '' }}
                  </NTag>
                </div>
                <div class="mt-1 text-xs text-gray-400">
                  目标完成率与实际值口径见「考核分析」页（本页不重复计算，不伪造完成率）。
                </div>
              </template>
            </template>
            <NEmpty v-else :description="`目标域${domainTag(targetsDomain)?.text ?? notReadyText}`" />
          </NCard>
        </NGi>
      </NGrid>

      <!-- D 区：组织情况（按 org_type 分层，不混层） -->
      <NCard title="组织情况" size="small" class="mb-3" data-testid="ov-org">
        <template v-if="isReady(domains?.org)">
          <div v-for="g in orgGroups" :key="g.type" class="mb-2">
            <div class="mb-1">
              <NTag size="small" type="info">{{ g.label }}</NTag>
              <span class="ml-2 text-sm">{{ g.count }} 个</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <NTag v-for="u in g.units" :key="u.id" size="small" :bordered="false">
                {{ u.name }}
              </NTag>
            </div>
          </div>
          <div class="text-xs text-gray-400">
            按系统真实组织层级展示；公司/部门/作业中心/乡镇作业中心分层列示，不混层、不含集团或区域口径。
          </div>
        </template>
        <NEmpty v-else :description="`组织域${domainTag(domains?.org)?.text ?? notReadyText}`" />
      </NCard>

      <!-- E 区：业务快捷入口（全部为真实已存在页面） -->
      <NCard title="业务快捷入口" size="small" data-testid="ov-entries">
        <NGrid :cols="4" :x-gap="12" :y-gap="12" responsive="screen" item-responsive>
          <NGi v-for="e in quickEntries" :key="e.path" span="4" s="2" m="1" l="1">
            <NButton class="entry-btn" secondary size="large" @click="go(e.path)">
              <template #icon>
                <IconifyIcon :icon="e.icon" />
              </template>
              <div class="text-left">
                <div>{{ e.title }}</div>
                <div class="entry-desc">{{ e.desc }}</div>
              </div>
            </NButton>
          </NGi>
        </NGrid>
      </NCard>
    </NSpin>
  </HsePageLayout>
</template>

<style scoped>
.stat-subs {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: right;
  font-size: 12px;
  color: var(--n-text-color-secondary, #888);
}

.stat-sub b {
  font-weight: 600;
  color: var(--n-text-color, #333);
}

.stat-tag {
  margin-top: 4px;
}

.entry-btn {
  width: 100%;
  justify-content: flex-start;
  height: auto;
  padding: 10px 14px;
}

.entry-desc {
  font-size: 12px;
  color: var(--n-text-color-secondary, #888);
}
</style>
