<script lang="ts" setup>
/**
 * 目标责任书版本管理（OBJECTIVES-TARGET-DATA-ENABLE-01 · WP-03/04/05/07）
 * 能力：版本列表 / 详情（含指标）/ 新建草稿 / 草稿编辑 / 指标目标值维护（未配置·待确认·已确认）/
 *      版本生效（同口径旧版自动归档保留）/ 归档 / 废止 / 草稿删除。
 * 业务规则（与后端 targetVersionService 一致，前端不做绕过）：
 *  - 新建即草稿，不自动生效；生效需全部指标已确认且填有目标值（显式 0 合法）；
 *  - 生效/归档版本只读（历史版本保护），仅可归档/废止；删除仅限草稿；
 *  - 未配置目标明确显示「未配置」，禁以兜底值/默认0伪装已确认目标。
 */
import { computed, onMounted, reactive, ref } from 'vue';

import {
  NAlert,
  NButton,
  NCard,
  NDescriptions,
  NDescriptionsItem,
  NEmpty,
  NForm,
  NFormItem,
  NGi,
  NGrid,
  NInput,
  NInputNumber,
  NModal,
  NPopconfirm,
  NSelect,
  NSpace,
  NStatistic,
  NSpin,
  NTag,
  NText,
} from 'naive-ui';

import {
  HseActionBar,
  HseDataGrid,
  HsePageLayout,
  HseSearchPanel,
  HseStatusTag,
  type HseActionKey,
} from '#/components/hse';
import type { VxeTableGridColumns } from '#/adapter/vxe-table';
import { message } from '#/adapter/naive';
import {
  activateTargetVersion,
  archiveTargetVersion,
  createTargetVersion,
  deleteTargetVersion,
  getTargetVersionCatalog,
  getTargetVersionDetail,
  getTargetVersionList,
  getTargetVersionOrgOptions,
  getTargetVersionStats,
  saveTargetVersionIndicators,
  updateTargetVersion,
  voidTargetVersion,
  type TargetVersionApi,
} from '#/api/hse/target-version';

defineOptions({ name: 'ObjectivesTargetVersion' });

const STATUS_TEXT: Record<string, string> = {
  draft: '草稿',
  pending: '待签订',
  signed: '生效中',
  archived: '已归档',
  void: '已废止',
};
const STATUS_TAG: Record<string, 'danger' | 'info' | 'neutral' | 'success' | 'warning'> = {
  draft: 'info',
  pending: 'warning',
  signed: 'success',
  archived: 'neutral',
  void: 'danger',
};
const TYPE_TEXT: Record<string, string> = {
  company_level: '公司级',
  department_level: '部门级',
  township_level: '乡镇级',
  team_level: '班组级',
};
const CONFIRM_TEXT: Record<string, string> = {
  unconfigured: '未配置',
  draft: '待确认',
  confirmed: '已确认',
};

function fmtDate(v: null | string | undefined): string {
  return v ? String(v).slice(0, 10) : '-';
}

// ===================== 统计 =====================
const statsData = ref({ total: 0, draft: 0, signed: 0, archived: 0 });
async function fetchStats() {
  try {
    statsData.value = await getTargetVersionStats();
  } catch {
    /* 拦截器已提示 */
  }
}

// ===================== 筛选 =====================
const yearOptions = Array.from({ length: 5 }, (_, i) => {
  const y = new Date().getFullYear() - 2 + i;
  return { label: `${y}年度`, value: y };
});
const searchForm = reactive({
  keyword: '',
  year: undefined as number | undefined,
  status: undefined as string | undefined,
  contractType: undefined as string | undefined,
});

// ===================== 列表 =====================
const loading = ref(false);
const data = ref<TargetVersionApi.VersionItem[]>([]);
const total = ref(0);
const currentPage = ref(1);
const pageSize = ref(10);

async function loadData() {
  loading.value = true;
  try {
    const res = await getTargetVersionList({
      page: currentPage.value,
      pageSize: pageSize.value,
      keyword: searchForm.keyword || undefined,
      year: searchForm.year,
      status: searchForm.status || undefined,
      contractType: searchForm.contractType || undefined,
    });
    data.value = res.list || [];
    total.value = res.total || 0;
  } catch {
    data.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

function onRefresh() {
  return Promise.all([loadData(), fetchStats()]);
}
function onSearch() {
  currentPage.value = 1;
  onRefresh();
}
function onReset() {
  Object.assign(searchForm, { keyword: '', year: undefined, status: undefined, contractType: undefined });
  onSearch();
}
function onPageChange(payload: { currentPage: number; pageSize: number }) {
  currentPage.value = payload.currentPage;
  pageSize.value = payload.pageSize;
  loadData();
}

function scopeText(row: TargetVersionApi.VersionItem): string {
  if (row.contractType === 'company_level') return '全公司';
  return row.department || row.township || '-';
}

const columns: VxeTableGridColumns = [
  { title: '责任书编号', field: 'contractNo', width: 160, align: 'center' },
  { title: '标题', field: 'title', minWidth: 200, align: 'left', showOverflow: 'tooltip' },
  {
    title: '层级',
    field: 'contractType',
    width: 90,
    align: 'center',
    formatter: ({ cellValue }) => TYPE_TEXT[cellValue as string] || (cellValue as string),
  },
  { title: '适用范围', field: 'scope', width: 150, align: 'center', formatter: ({ row }) => scopeText(row as TargetVersionApi.VersionItem) },
  { title: '考核年度', field: 'periodYear', width: 90, align: 'center' },
  { title: '版本号', field: 'version', width: 80, align: 'center' },
  {
    title: '指标确认',
    field: 'indicators',
    width: 110,
    align: 'center',
    formatter: ({ row }) => `${(row as TargetVersionApi.VersionItem).indicatorConfirmed}/${(row as TargetVersionApi.VersionItem).indicatorTotal}`,
  },
  {
    title: '状态',
    field: 'status',
    width: 90,
    align: 'center',
    slots: { default: 'status' },
  },
  { title: '生效日期', field: 'effectiveDate', width: 110, align: 'center', formatter: ({ cellValue }) => fmtDate(cellValue as string) },
  {
    title: '操作',
    field: 'action',
    width: 260,
    align: 'center',
    fixed: 'right',
    slots: { default: 'action' },
  },
];

// ===================== 详情 =====================
const showDetailModal = ref(false);
const detailLoading = ref(false);
const detail = ref<TargetVersionApi.VersionDetail | null>(null);

async function handleView(row: TargetVersionApi.VersionItem) {
  showDetailModal.value = true;
  detailLoading.value = true;
  try {
    detail.value = await getTargetVersionDetail(row.id);
  } catch {
    detail.value = null;
  } finally {
    detailLoading.value = false;
  }
}

const detailColumns: VxeTableGridColumns = [
  { title: '指标', field: 'indicatorName', minWidth: 140 },
  { title: '分类', field: 'category', width: 90, align: 'center' },
  {
    title: '目标值',
    field: 'targetValue',
    width: 100,
    align: 'center',
    slots: { default: 'indTarget' },
  },
  { title: '单位', field: 'targetUnit', width: 70, align: 'center' },
  {
    title: '确认状态',
    field: 'confirmStatus',
    width: 100,
    align: 'center',
    slots: { default: 'indConfirm' },
  },
  { title: '说明', field: 'description', minWidth: 160, showOverflow: 'tooltip' },
];

// ===================== 新建 / 编辑版本 =====================
const showFormModal = ref(false);
const saving = ref(false);
const formMode = ref<'create' | 'edit'>('create');
const editingId = ref<number | null>(null);
const orgOptions = ref<TargetVersionApi.OrgOption[]>([]);
const form = reactive({
  title: '',
  periodYear: new Date().getFullYear() as number | null,
  contractType: 'company_level',
  orgUnitId: null as number | null,
  contentSummary: '',
});
const contractTypeOptions = Object.entries(TYPE_TEXT).map(([value, label]) => ({ value, label }));
const orgSelectOptions = computed(() =>
  orgOptions.value.map((o) => ({
    value: o.id,
    label: `${o.orgName}（${TYPE_TEXT[o.orgType === 'town_center' ? 'township_level' : 'department_level'] || o.orgType}）`,
  })),
);
const needOrg = computed(() => form.contractType === 'department_level' || form.contractType === 'township_level');

async function loadOrgOptions() {
  try {
    orgOptions.value = await getTargetVersionOrgOptions();
  } catch {
    orgOptions.value = [];
  }
}

function resetForm() {
  Object.assign(form, {
    title: '',
    periodYear: new Date().getFullYear(),
    contractType: 'company_level',
    orgUnitId: null,
    contentSummary: '',
  });
}

function openCreateModal() {
  formMode.value = 'create';
  editingId.value = null;
  resetForm();
  showFormModal.value = true;
}

async function openEditModal(row: TargetVersionApi.VersionItem) {
  formMode.value = 'edit';
  editingId.value = row.id;
  Object.assign(form, {
    title: row.title,
    periodYear: row.periodYear,
    contractType: row.contractType,
    orgUnitId: row.orgUnitId,
    contentSummary: row.contentSummary || '',
  });
  showFormModal.value = true;
}

async function handleSave() {
  if (!form.periodYear) {
    message.warning('请选择考核年度');
    return;
  }
  if (formMode.value === 'create' && needOrg.value && !form.orgUnitId) {
    message.warning('部门级/乡镇级责任书必须选择适用组织');
    return;
  }
  saving.value = true;
  try {
    if (formMode.value === 'edit' && editingId.value) {
      await updateTargetVersion(editingId.value, {
        title: form.title || undefined,
        periodYear: form.periodYear,
        contentSummary: form.contentSummary || undefined,
      });
      message.success('版本信息已更新');
    } else {
      await createTargetVersion({
        title: form.title || undefined,
        periodYear: form.periodYear,
        contractType: form.contractType,
        orgUnitId: needOrg.value ? form.orgUnitId : null,
        contentSummary: form.contentSummary || undefined,
      });
      message.success('版本已创建（草稿），请配置指标后生效');
    }
    showFormModal.value = false;
    resetForm();
    await onRefresh();
  } catch {
    /* 拦截器已提示 */
  } finally {
    saving.value = false;
  }
}

// ===================== 指标配置（仅草稿） =====================
const showIndicatorModal = ref(false);
const indicatorSaving = ref(false);
const indicatorVersionId = ref<number | null>(null);
const indicatorVersionTitle = ref('');
const catalog = ref<TargetVersionApi.CatalogItem[]>([]);
const indicatorEdits = ref<Record<string, { targetValue: null | number; confirmStatus: TargetVersionApi.ConfirmStatus }>>({});

async function openIndicatorModal(row: TargetVersionApi.VersionItem) {
  indicatorVersionId.value = row.id;
  indicatorVersionTitle.value = row.title;
  showIndicatorModal.value = true;
  try {
    const [detailRes, catalogRes] = await Promise.all([
      getTargetVersionDetail(row.id),
      catalog.value.length ? Promise.resolve(null) : getTargetVersionCatalog(),
    ]);
    if (catalogRes) catalog.value = catalogRes.catalog;
    const edits: Record<string, { targetValue: null | number; confirmStatus: TargetVersionApi.ConfirmStatus }> = {};
    for (const ind of detailRes.indicators) {
      edits[ind.indicatorKey] = {
        targetValue: ind.targetValue,
        confirmStatus: ind.confirmStatus,
      };
    }
    indicatorEdits.value = edits;
  } catch {
    showIndicatorModal.value = false;
  }
}

function catalogName(key: string): string {
  return catalog.value.find((c) => c.key === key)?.name || key;
}
function catalogUnit(key: string): string {
  return catalog.value.find((c) => c.key === key)?.unit || '';
}

async function handleSaveIndicators() {
  if (!indicatorVersionId.value) return;
  const indicators = Object.entries(indicatorEdits.value).map(([key, v]) => ({
    indicatorKey: key,
    targetValue: v.targetValue,
    confirmStatus: v.confirmStatus,
  }));
  indicatorSaving.value = true;
  try {
    await saveTargetVersionIndicators(indicatorVersionId.value, indicators);
    message.success('指标目标值已保存');
    showIndicatorModal.value = false;
    await onRefresh();
  } catch {
    /* 拦截器已提示 */
  } finally {
    indicatorSaving.value = false;
  }
}

// ===================== 状态流转 =====================
async function handleActivate(row: TargetVersionApi.VersionItem) {
  try {
    await activateTargetVersion(row.id);
    message.success('版本已生效，同口径旧生效版本已自动归档保留');
    await onRefresh();
  } catch {
    /* 拦截器已提示 */
  }
}
async function handleArchive(row: TargetVersionApi.VersionItem) {
  try {
    await archiveTargetVersion(row.id);
    message.success('版本已归档（历史保留）');
    await onRefresh();
  } catch {
    /* 拦截器已提示 */
  }
}
async function handleVoid(row: TargetVersionApi.VersionItem) {
  try {
    await voidTargetVersion(row.id);
    message.success('版本已废止');
    await onRefresh();
  } catch {
    /* 拦截器已提示 */
  }
}
async function handleDelete(row: TargetVersionApi.VersionItem) {
  try {
    await deleteTargetVersion(row.id);
    message.success('草稿版本已删除');
    await onRefresh();
  } catch {
    /* 拦截器已提示 */
  }
}

// ===================== 工具栏 =====================
const actionState = ref<Partial<Record<HseActionKey, { hidden?: boolean }>>>({
  export: {},
  import: {},
  downloadTemplate: {},
});

onMounted(async () => {
  await loadOrgOptions();
  await onRefresh();
});
</script>

<template>
  <HsePageLayout title="目标责任书版本管理">
    <!-- 统计卡 -->
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 mb-4">
      <NCard :bordered="false">
        <NStatistic label="版本总数" :value="statsData.total" />
      </NCard>
      <NCard :bordered="false">
        <NStatistic label="草稿（待确认）" :value="statsData.draft" />
      </NCard>
      <NCard :bordered="false">
        <NStatistic label="生效中" :value="statsData.signed" />
      </NCard>
      <NCard :bordered="false">
        <NStatistic label="已归档（历史保留）" :value="statsData.archived" />
      </NCard>
    </div>

    <template #extra>
      <HseActionBar :actions="actionState" @refresh="onRefresh" @create="openCreateModal" />
    </template>

    <!-- 筛选 -->
    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput
          v-model:value="searchForm.keyword"
          placeholder="编号 / 标题"
          clearable
          @keyup.enter="onSearch"
        />
      </NGi>
      <NGi>
        <NSelect v-model:value="searchForm.year" placeholder="考核年度" clearable :options="yearOptions" />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.status"
          placeholder="状态"
          clearable
          :options="Object.entries(STATUS_TEXT).map(([value, label]) => ({ value, label }))"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.contractType"
          placeholder="层级"
          clearable
          :options="contractTypeOptions"
        />
      </NGi>
    </HseSearchPanel>

    <HseDataGrid
      :columns="columns"
      :data="data"
      :loading="loading"
      :pager="true"
      :total="total"
      scroll-x="1300"
      @page-change="onPageChange"
    >
      <template #status="{ row }">
        <HseStatusTag :type="STATUS_TAG[row.status] || 'default'">
          {{ STATUS_TEXT[row.status] || row.status }}
        </HseStatusTag>
      </template>
      <template #action="{ row }">
        <NSpace justify="center" :size="4">
          <NButton size="tiny" quaternary type="primary" @click="handleView(row)">详情</NButton>
          <NButton
            v-if="row.status === 'draft'"
            size="tiny"
            quaternary
            type="primary"
            @click="openIndicatorModal(row)"
          >
            配置指标
          </NButton>
          <NButton
            v-if="row.status === 'draft'"
            size="tiny"
            quaternary
            type="primary"
            @click="openEditModal(row)"
          >
            编辑
          </NButton>
          <NPopconfirm v-if="row.status === 'draft'" @positive-click="handleActivate(row)">
            <template #trigger>
              <NButton size="tiny" quaternary type="success">生效</NButton>
            </template>
            确认将该版本生效？生效需全部指标已确认；同口径旧生效版本将自动归档保留。
          </NPopconfirm>
          <NPopconfirm v-if="row.status === 'signed'" @positive-click="handleArchive(row)">
            <template #trigger>
              <NButton size="tiny" quaternary type="warning">归档</NButton>
            </template>
            归档后该版本不再作为考核目标来源（历史保留可查）。
          </NPopconfirm>
          <NPopconfirm
            v-if="row.status === 'draft' || row.status === 'signed'"
            @positive-click="handleVoid(row)"
          >
            <template #trigger>
              <NButton size="tiny" quaternary type="error">废止</NButton>
            </template>
            确认废止该版本？废止后不可恢复。
          </NPopconfirm>
          <NPopconfirm v-if="row.status === 'draft'" @positive-click="handleDelete(row)">
            <template #trigger>
              <NButton size="tiny" quaternary type="error">删除</NButton>
            </template>
            仅草稿可删除；生效/归档版本受历史版本保护。
          </NPopconfirm>
        </NSpace>
      </template>
    </HseDataGrid>

    <!-- 新建 / 编辑版本 -->
    <NModal
      v-model:show="showFormModal"
      :title="formMode === 'edit' ? '编辑版本（草稿）' : '新建目标责任书版本'"
      preset="card"
      style="width: 560px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm label-placement="left" :label-width="110">
        <NFormItem label="考核年度" required>
          <NSelect v-model:value="form.periodYear" :options="yearOptions" placeholder="选择年度" />
        </NFormItem>
        <NFormItem label="责任书层级" required>
          <NSelect
            v-model:value="form.contractType"
            :options="contractTypeOptions"
            :disabled="formMode === 'edit'"
          />
        </NFormItem>
        <NFormItem v-if="needOrg" label="适用组织" required>
          <NSelect
            v-model:value="form.orgUnitId"
            :options="orgSelectOptions"
            filterable
            placeholder="选择部门 / 作业中心 / 乡镇"
          />
        </NFormItem>
        <NFormItem label="标题">
          <NInput v-model:value="form.title" placeholder="留空则自动生成：{年度}年度目标责任书" />
        </NFormItem>
        <NFormItem label="目标说明">
          <NInput
            v-model:value="form.contentSummary"
            type="textarea"
            :rows="3"
            placeholder="责任书目标总体说明（选填）"
          />
        </NFormItem>
        <NAlert type="info" show-icon>
          新建版本为草稿状态，不会自动生效；请配置指标目标值并确认后执行「生效」。历史版本不会被覆盖。
        </NAlert>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="showFormModal = false">取消</NButton>
          <NButton type="primary" :loading="saving" @click="handleSave">保存</NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 指标配置（仅草稿） -->
    <NModal
      v-model:show="showIndicatorModal"
      :title="`指标配置：${indicatorVersionTitle}`"
      preset="card"
      style="width: 860px; max-width: 94vw"
      :mask-closable="false"
    >
      <NAlert type="info" show-icon class="mb-3">
        指标目录与考核分析口径同源。标记「已确认」必须填写目标值（显式 0 为合法目标）；未配置的指标在考核分析中明确显示「未配置」，不以默认值伪装。
      </NAlert>
      <div v-if="Object.keys(indicatorEdits).length === 0" class="py-8">
        <NEmpty description="暂无指标" />
      </div>
      <div v-else class="indicator-edit-list">
        <NCard
          v-for="(edit, key) in indicatorEdits"
          :key="key"
          :bordered="true"
          size="small"
          class="mb-2"
        >
          <NGrid cols="1 s:2" responsive="screen" :x-gap="12">
            <NGi>
              <NText strong>{{ catalogName(key as string) }}</NText>
              <NText depth="3" class="ml-2 text-xs">单位：{{ catalogUnit(key as string) }}</NText>
            </NGi>
            <NGi>
              <NSpace>
                <NInputNumber
                  v-model:value="edit.targetValue"
                  size="small"
                  :min="0"
                  placeholder="目标值（0 为合法值）"
                  style="width: 200px"
                />
                <NSelect
                  v-model:value="edit.confirmStatus"
                  size="small"
                  style="width: 130px"
                  :options="[
                    { label: '未配置', value: 'unconfigured' },
                    { label: '待确认', value: 'draft' },
                    { label: '已确认', value: 'confirmed' },
                  ]"
                />
              </NSpace>
            </NGi>
          </NGrid>
        </NCard>
      </div>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="showIndicatorModal = false">取消</NButton>
          <NButton type="primary" :loading="indicatorSaving" @click="handleSaveIndicators">
            保存指标
          </NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 详情（含指标，只读） -->
    <NModal
      v-model:show="showDetailModal"
      title="目标责任书版本详情"
      preset="card"
      style="width: 860px; max-width: 94vw"
    >
      <NSpin v-if="detailLoading" class="py-10" />
      <template v-else-if="detail">
        <NDescriptions :column="2" bordered label-placement="left" size="small" class="mb-4">
          <NDescriptionsItem label="责任书编号">{{ detail.version.contractNo || '-' }}</NDescriptionsItem>
          <NDescriptionsItem label="状态">
            <HseStatusTag :type="STATUS_TAG[detail.version.status] || 'default'" size="small">
              {{ STATUS_TEXT[detail.version.status] || detail.version.status }}
            </HseStatusTag>
          </NDescriptionsItem>
          <NDescriptionsItem label="标题">{{ detail.version.title }}</NDescriptionsItem>
          <NDescriptionsItem label="层级">{{ TYPE_TEXT[detail.version.contractType] || detail.version.contractType }}</NDescriptionsItem>
          <NDescriptionsItem label="适用范围">
            {{ detail.version.contractType === 'company_level' ? '全公司' : scopeText(detail.version) }}
          </NDescriptionsItem>
          <NDescriptionsItem label="考核年度">{{ detail.version.periodYear ?? '-' }}</NDescriptionsItem>
          <NDescriptionsItem label="生效日期">{{ fmtDate(detail.version.effectiveDate) }}</NDescriptionsItem>
          <NDescriptionsItem label="目标说明">{{ detail.version.contentSummary || '-' }}</NDescriptionsItem>
        </NDescriptions>
        <HseDataGrid
          :columns="detailColumns"
          :data="detail.indicators"
          :loading="false"
          :pager="false"
          scroll-x="760"
        >
          <template #indTarget="{ row }">
            <span v-if="row.targetValue == null" class="text-gray-400">未配置</span>
            <span v-else class="font-medium">{{ row.targetValue }}</span>
          </template>
          <template #indConfirm="{ row }">
            <NTag
              :type="row.confirmStatus === 'confirmed' ? 'success' : row.confirmStatus === 'draft' ? 'warning' : 'default'"
              size="small"
            >
              {{ CONFIRM_TEXT[row.confirmStatus] || row.confirmStatus }}
            </NTag>
          </template>
        </HseDataGrid>
      </template>
      <NEmpty v-else description="加载失败" class="py-10" />
    </NModal>
  </HsePageLayout>
</template>

<style scoped>
.indicator-edit-list {
  max-height: 55vh;
  overflow-y: auto;
}
</style>
