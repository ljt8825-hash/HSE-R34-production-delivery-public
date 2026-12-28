<script lang="ts" setup>
/**
 * 专项检查（web-naive · G 线 SPECIAL-INSPECTION）
 *
 * ⭐业务边界：专项检查 = inspection_plan.plan_type='special' 的检查计划及其派生
 * 任务/记录。本页面只管理专项类型；普通检查管理由检查管理模块负责（B线），互不重复。
 * 统计卡 + 专项计划主表 + 新增计划 + 详情页跳转（任务/记录/隐患关联在详情页维护）。
 */
import type { VxeTableGridColumns } from '#/adapter/vxe-table';

import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  NButton,
  NCard,
  NDatePicker,
  NEmpty,
  NForm,
  NFormItem,
  NGi,
  NInput,
  NModal,
  NPopconfirm,
  NSelect,
  NSpace,
  NStatistic,
  NTag,
} from 'naive-ui';

import {
  HseActionBar,
  HseAsyncNotice,
  HseDataGrid,
  HsePageLayout,
  HseSearchPanel,
  HseStatusTag,
} from '#/components/hse';
import { message } from '#/adapter/naive';
import { requestClient } from '#/api/request';
import { useAsyncState, displayMetric } from '#/composables/useAsyncState';

import {
  createSpecialPlan,
  deleteSpecialPlan,
  generateSpecialTask,
  getSpecialOverview,
  type SpecialPlan,
} from '#/api/hse/special-inspection';
import { lookupEmployees } from '#/api/hse/goals';
import { useHsePermission } from '#/composables/useHsePermission';

defineOptions({ name: 'SpecialInspection' });

const router = useRouter();

// 权限真源：GET /api/user/info。后端专项检查读写均 requireRole('admin','hse_manager')，
// 写操作再叠加 hse:personnel:create/delete。
const { can, hasRole } = useHsePermission();
const canViewSpecial = computed(() => hasRole('admin', 'hse_manager'));
const canCreateSpecial = computed(
  () => canViewSpecial.value && can('hse:personnel:create'),
);
const canDeleteSpecial = computed(
  () => canViewSpecial.value && can('hse:personnel:delete'),
);

// ===================== 常量 =====================
const CATEGORY_OPTIONS = [
  { value: 'safety', label: '安全' },
  { value: 'health', label: '职业健康' },
  { value: 'environment', label: '环境' },
  { value: 'fire', label: '消防' },
  { value: 'equipment', label: '设备' },
  { value: 'quality', label: '质量' },
];
const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  CATEGORY_OPTIONS.map((o) => [o.value, o.label]),
);

// ===================== 统计 =====================
const overviewState = useAsyncState(getSpecialOverview);
const overview = computed(() => overviewState.data);
const statsLoading = computed(() => overviewState.loading);

function statValue(value: unknown) {
  return displayMetric(overviewState.status, value);
}

async function loadOverview() {
  if (!canViewSpecial.value) return;
  await overviewState.load();
}

// ===================== 列表 =====================
const page = ref(1);
const pageSize = ref(20);
const searchForm = reactive({ keyword: '' });

const listState = useAsyncState(
  () =>
    requestClient.get<{
      rows: SpecialPlan[];
      total: number;
    }>(`/hse/employee/inspection-plans`, {
      params: {
        plan_type: 'special',
        keyword: searchForm.keyword || undefined,
        page: page.value,
        pageSize: pageSize.value,
      },
    }),
  {
    isEmpty: (res: any) =>
      Array.isArray(res)
        ? res.length === 0
        : !(res?.list?.length || res?.rows?.length),
  },
);

const data = computed<SpecialPlan[]>(() => {
  const res: any = listState.data;
  if (Array.isArray(res)) return res;
  return res?.list || res?.rows || [];
});
const total = computed(() => (listState.data as any)?.total ?? data.value.length);
const loading = computed(() => listState.loading);
const isListFailure = computed(
  () => listState.status === 'forbidden' || listState.status === 'unavailable',
);

async function loadData() {
  if (!canViewSpecial.value) return;
  await listState.load();
}

const planColumns = [
  { title: '计划编号', field: 'planCode', width: 190, align: 'center' as const, showOverflow: 'tooltip' as const },
  { title: '专项名称', field: 'planName', minWidth: 200, showOverflow: 'tooltip' as const },
  {
    title: '类别',
    field: 'planCategory',
    width: 100,
    align: 'center' as const,
    slots: { default: 'category' },
  },
  {
    title: '状态',
    field: 'isActive',
    width: 90,
    align: 'center' as const,
    slots: { default: 'active' },
  },
  { title: '负责人', field: 'responsibleName', width: 110, align: 'center' as const },
  { title: '所属单位', field: 'departmentName', width: 130, showOverflow: 'tooltip' as const },
  { title: '开始日期', field: 'startDate', width: 110, align: 'center' as const },
  { title: '结束日期', field: 'endDate', width: 110, align: 'center' as const },
  {
    title: '操作',
    field: 'action',
    width: 210,
    align: 'center' as const,
    fixed: 'right' as const,
    slots: { default: 'action' },
  },
] as VxeTableGridColumns;

function onSearch() {
  page.value = 1;
  loadData();
}

function onReset() {
  searchForm.keyword = '';
  onSearch();
}

function onPageChange({ currentPage, pageSize: ps }: { currentPage: number; pageSize: number }) {
  page.value = currentPage;
  pageSize.value = ps;
  loadData();
}

// ===================== 详情跳转 =====================
function openDetail(row: SpecialPlan) {
  router.push(`/hazards/special-inspection/${row.id}`);
}

// ===================== 新增专项计划 =====================
const createOpen = ref(false);
const createLoading = ref(false);
const createForm = reactive({
  planName: '',
  planCode: '',
  planCategory: null as null | string,
  description: '',
  dateRange: null as null | [number, number],
  responsibleId: null as null | number,
  inspectionItems: '',
});

const employeeOptions = ref<Awaited<ReturnType<typeof lookupEmployees>>>([]);
const empLoading = ref(false);
const employeeSelectOptions = computed(() =>
  employeeOptions.value.map((o) => ({
    label: `${o.employeeCode} - ${o.name}${o.department ? `（${o.department}）` : ''}`,
    value: o.employeeId,
  })),
);

async function handleEmpSearch(keyword: string) {
  if (!keyword) {
    employeeOptions.value = [];
    return;
  }
  empLoading.value = true;
  try {
    employeeOptions.value = await lookupEmployees(keyword);
  } catch {
    employeeOptions.value = [];
  } finally {
    empLoading.value = false;
  }
}

function tsToDate(ts: null | number): null | string {
  if (!ts) return null;
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function todayDash(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function openCreate() {
  createForm.planName = '';
  createForm.planCode = `SI-${todayDash().replace(/-/g, '')}-${Math.floor(Math.random() * 9000 + 1000)}`;
  createForm.planCategory = 'safety';
  createForm.description = '';
  createForm.dateRange = [Date.now(), Date.now() + 30 * 24 * 3600 * 1000];
  createForm.responsibleId = null;
  createForm.inspectionItems = '';
  createOpen.value = true;
}

async function onConfirmCreate() {
  const startDate = tsToDate(createForm.dateRange?.[0] ?? null);
  if (!createForm.planName || !createForm.planCode || !startDate || !createForm.responsibleId) {
    message.error('请填写专项名称、计划编号、开始日期与负责人');
    return;
  }
  const items = createForm.inspectionItems
    .split(/[;；\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => ({ name, category: createForm.planCategory }));
  createLoading.value = true;
  try {
    await createSpecialPlan({
      plan_name: createForm.planName,
      plan_code: createForm.planCode,
      plan_category: createForm.planCategory,
      description: createForm.description || null,
      start_date: startDate,
      end_date: tsToDate(createForm.dateRange?.[1] ?? null),
      responsible_id: createForm.responsibleId,
      inspection_items: items,
    });
    message.success('专项检查计划创建成功');
    createOpen.value = false;
    await Promise.all([loadData(), loadOverview()]);
  } catch (e: any) {
    message.error(e?.message || '创建失败');
  } finally {
    createLoading.value = false;
  }
}

// ===================== 生成任务 / 删除 =====================
const genLoadingId = ref<null | number>(null);

async function onGenerate(row: SpecialPlan) {
  genLoadingId.value = row.id;
  try {
    await generateSpecialTask(row.id);
    message.success('已生成专项检查任务');
    openDetail(row);
  } catch (e: any) {
    message.error(e?.message || '生成任务失败');
  } finally {
    genLoadingId.value = null;
  }
}

async function onDelete(row: SpecialPlan) {
  try {
    await deleteSpecialPlan(row.id);
    message.success('已删除');
    await Promise.all([loadData(), loadOverview()]);
  } catch (e: any) {
    message.error(e?.message || '删除失败');
  }
}

function onRefresh() {
  Promise.all([loadData(), loadOverview()]);
}

onMounted(() => {
  Promise.all([loadData(), loadOverview()]);
});
</script>

<template>
  <HsePageLayout description="针对特定主题、重点任务与特定对象组织的专项检查" title="专项检查">
    <template #extra>
      <!-- 未实现操作明确标记禁用（导入/导出/下载模板待后续版本） -->
      <HseActionBar
        :actions="{
          downloadTemplate: { disabled: true },
          import: { disabled: true },
          export: { disabled: true },
          create: { hidden: !canCreateSpecial },
        }"
        @create="openCreate"
        @refresh="onRefresh"
      />
    </template>

    <!-- 统计卡；无专项检查查看权限时不发起统计请求 -->
    <NAlert v-if="!canViewSpecial" type="info" :bordered="false" class="mb-4">
      当前角色无专项检查查看权限（admin / hse_manager），不发起统计/列表请求、不展示统计数据。
    </NAlert>
    <!-- 统计失败/无权限时明确标识，不用 0 伪装 -->
    <HseAsyncNotice
      v-if="canViewSpecial && (overviewState.status === 'forbidden' || overviewState.status === 'unavailable')"
      class="mb-3"
      :status="overviewState.status"
      :error="overviewState.error"
      :show-empty="false"
      @retry="loadOverview"
    />
    <div v-if="canViewSpecial" class="mb-4 grid grid-cols-3 gap-3 md:grid-cols-8">
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="专项计划" :value="statValue(overview?.plans.total)" />
      </NCard>
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="激活中" :value="statValue(overview?.plans.active)" />
      </NCard>
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="检查任务" :value="statValue(overview?.tasks.total)" />
      </NCard>
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="已完成任务" :value="statValue(overview?.tasks.completed)" />
      </NCard>
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="检查记录" :value="statValue(overview?.records.total)" />
      </NCard>
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="关联隐患" :value="statValue(overview?.hazards.linked)" />
      </NCard>
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="整改中" :value="statValue(overview?.hazards.rectifying)" />
      </NCard>
      <NCard :bordered="false" :loading="statsLoading">
        <NStatistic label="已整改" :value="statValue(overview?.hazards.rectified)" />
      </NCard>
    </div>

    <!-- 搜索 -->
    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput
          v-model:value="searchForm.keyword"
          placeholder="专项名称 / 计划编号"
          clearable
          @keyup.enter="onSearch"
        />
      </NGi>
    </HseSearchPanel>

    <!-- 列表错误 / 空态 -->
    <HseAsyncNotice
      v-if="isListFailure"
      class="mb-3"
      :status="listState.status"
      :error="listState.error"
      :show-empty="false"
      @retry="loadData"
    />
    <NEmpty
      v-if="listState.status === 'empty'"
      class="my-12"
      description="暂无专项检查计划，点击右上角「新增」创建"
    />

    <!-- 专项计划表格 -->
    <HseDataGrid
      v-else-if="!isListFailure"
      :columns="planColumns"
      :data="data"
      :loading="loading"
      :pager="true"
      :total="total"
      :current-page="page"
      :page-size="pageSize"
      @page-change="onPageChange"
    >
      <template #category="{ row }">
        {{ CATEGORY_LABEL[row.planCategory] || row.planCategory || '-' }}
      </template>
      <template #active="{ row }">
        <HseStatusTag :type="row.isActive ? 'success' : 'neutral'">
          {{ row.isActive ? '激活' : '停用' }}
        </HseStatusTag>
      </template>
      <template #action="{ row }">
        <NSpace justify="center" :size="4" :wrap-item="false">
          <NButton size="small" type="primary" quaternary @click="openDetail(row)">
            详情
          </NButton>
          <NButton
            v-if="canCreateSpecial"
            size="small"
            type="primary"
            quaternary
            :loading="genLoadingId === row.id"
            @click="onGenerate(row)"
          >
            生成任务
          </NButton>
          <NPopconfirm v-if="canDeleteSpecial" @positive-click="onDelete(row)">
            <template #trigger>
              <NButton size="small" type="error" quaternary>删除</NButton>
            </template>
            确定删除该专项检查计划吗？
          </NPopconfirm>
        </NSpace>
      </template>
    </HseDataGrid>

    <!-- 新增专项计划 -->
    <NModal
      v-model:show="createOpen"
      title="新增专项检查计划"
      preset="card"
      style="width: 640px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm label-placement="top">
        <NFormItem label="专项名称" required>
          <NInput v-model:value="createForm.planName" placeholder="如：冬季消防安全专项检查" />
        </NFormItem>
        <NFormItem label="计划编号" required>
          <NInput v-model:value="createForm.planCode" placeholder="唯一编号" />
        </NFormItem>
        <NFormItem label="专项类别">
          <NSelect v-model:value="createForm.planCategory" :options="CATEGORY_OPTIONS" />
        </NFormItem>
        <NFormItem label="负责人" required>
          <NSelect
            v-model:value="createForm.responsibleId"
            placeholder="输入姓名/工号检索"
            clearable
            filterable
            remote
            :options="employeeSelectOptions"
            :loading="empLoading"
            @search="handleEmpSearch"
          />
        </NFormItem>
        <NFormItem label="检查时间">
          <NDatePicker
            v-model:value="createForm.dateRange"
            type="daterange"
            clearable
            style="width: 100%"
          />
        </NFormItem>
        <NFormItem label="专项说明">
          <NInput v-model:value="createForm.description" type="textarea" :rows="2" />
        </NFormItem>
        <NFormItem label="检查项（分号或换行分隔）">
          <NInput
            v-model:value="createForm.inspectionItems"
            type="textarea"
            :rows="3"
            placeholder="如：灭火器压力检查；疏散通道畅通"
          />
        </NFormItem>
        <NFormItem>
          <NTag type="info" size="small">计划类型固定为「专项检查」</NTag>
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="createOpen = false">取消</NButton>
          <NButton v-if="canCreateSpecial" type="primary" :loading="createLoading" @click="onConfirmCreate">
            创建
          </NButton>
        </NSpace>
      </template>
    </NModal>
  </HsePageLayout>
</template>
