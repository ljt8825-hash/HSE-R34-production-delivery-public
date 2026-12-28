<script lang="ts" setup>
/**
 * 三违台账（web-naive · 阶段06B-1）
 * route：/site/violation/ledger（三级菜单，父级 /site/violation — 三违管理）
 * 数据源：网格长巡查台账（grid_inspection_records），按以下条件筛选后展示：
 *   1) 三违行为 ≠ 「无三违行为」（且非空）
 *   2) 在 1) 基础上，整改后照片列有内容（排除 -- / - / 无 等占位符）
 * 通过 GET /grid-records?hasViolation=1&hasRectifiedPhoto=1 服务端筛选。
 * 本页为派生态台账（只读展示 + 筛选 + 分页），不提供新增/删除/单元格编辑（避免误改底层巡查台账）。
 * 图片字段以逗号分隔存放 webpath，拆分成数组供预览；排除占位文本（"--" / "-" / "无" 等），
 * 仅保留真正像图片路径的值，避免把占位符当 src 渲染裂图。
 */
import { h, onMounted, reactive, ref } from 'vue';

import {
  NAlert,
  NButton,
  NCard,
  NDataTable,
  NDatePicker,
  NDescriptions,
  NDescriptionsItem,
  NEmpty,
  NGi,
  NImage,
  NImageGroup,
  NInput,
  NInputNumber,
  NModal,
  NPagination,
  NSelect,
  NSkeleton,
  NSpace,
  NSpin,
  NTag,
  type DataTableColumns,
} from 'naive-ui';
import { $t } from '#/locales';

import { HseDataGrid, HsePageLayout, HseSearchPanel, useLedgerSearch } from '#/components/hse';
import type { VxeTableGridColumns } from '#/adapter/vxe-table';
import { getGridInspectionFilterOptions, getGridInspectionList, type SiteApi } from '#/api/hse/site';
import {
  getHseV1ThreeViolationDetail,
  getHseV1ThreeViolationList,
  type HseV1Api,
} from '#/api/hse/hseV1';

defineOptions({ name: 'SiteViolationLedger' });

// ===================== 图片解析 =====================
const IMG_PATH_RE = /(\/uploads\/|^https?:\/\/|\.(?:jpe?g|png|gif|webp|bmp)(?:[?#].*)?$)/i;
function toImageList(value?: string | null): string[] {
  if (!value) return [];
  return String(value)
    .split(',')
    .map((p) => p.trim())
    .filter((p) => IMG_PATH_RE.test(p));
}

// ===================== 列表数据 =====================
/**
 * 使用通用搜索 composable。
 * fixedParams 固定 hasViolation 和 hasRectifiedPhoto 为 true，
 * 这是三违台账的核心筛选逻辑，不能被 searchForm 覆盖。
 */
const {
  loading,
  data,
  total,
  page,
  pageSize,
  searchForm,
  loadData,
  onSearch,
  onReset,
  onPageChange,
  onRefresh,
} = useLedgerSearch<SiteApi.GridInspectionRecord>({
  api: { list: getGridInspectionList },
  defaultPageSize: 100,
  defaultSearchForm: {
    keyword: '',
    areaTeam: undefined,
    gridLevel: undefined,
    reportStatus: undefined,
  },
  fixedParams: {
    hasViolation: true,
    hasRectifiedPhoto: true,
  },
});

const filterOptions = ref<SiteApi.GridInspectionFilterOptions>({
  areaTeams: [],
  gridLevels: [],
  reportStatuses: [],
  attDepartments: [],
});

async function loadFilterOptions() {
  try {
    filterOptions.value = await getGridInspectionFilterOptions();
  } catch (e) {
    console.error('加载筛选选项失败', e);
  }
}

onMounted(async () => {
  await Promise.all([loadData(), loadFilterOptions()]);
});

// ===================== 表格列 =====================
/** 日期展示：统一为 yyyy-MM-dd；优先截取原字符串首 10 位，避免时区偏移 */
function formatDateShort(v: any): string {
  if (v == null || v === '') return '';
  const s = String(v).trim();
  const m = s.match(/^\d{4}-\d{2}-\d{2}/);
  if (m) return m[0];
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${mo}-${day}`;
  }
  return s;
}

const columns = ref<VxeTableGridColumns>([
  {
    title: '序号',
    field: 'index',
    width: 70,
    align: 'center',
    fixed: 'left',
    formatter: (params: any) => (params?.rowIndex ?? 0) + (page.value - 1) * pageSize.value + 1,
  },
  { title: '昵称', field: 'nickname', minWidth: 110, align: 'center' },
  { title: '分组名称', field: 'areaTeam', minWidth: 120, align: 'center' },
  { title: '姓名', field: 'personnelName', minWidth: 100, align: 'center' },
  { title: '所属岗位', field: 'position', minWidth: 130, align: 'center' },
  { title: '网格等级', field: 'gridLevel', minWidth: 115, align: 'center' },
  {
    title: '日期',
    field: 'inspectionDate',
    minWidth: 110,
    align: 'center',
    formatter: ({ cellValue }: any) => formatDateShort(cellValue),
  },
  { title: '三违照片', field: 'imageContent', minWidth: 120, align: 'center', slots: { default: 'imageContent' } },
  {
    title: '三违行为',
    field: 'violationBehavior',
    minWidth: 220,
    align: 'left',
    showOverflow: 'tooltip',
  },
  { title: '违章人姓名', field: 'violatorName', minWidth: 110, align: 'center' },
  { title: '违章人性别', field: 'violatorGender', minWidth: 105, align: 'center' },
  { title: '违章人年龄', field: 'violatorAge', minWidth: 105, align: 'center' },
  { title: '整改后照片', field: 'rectifiedPhoto', minWidth: 120, align: 'center', slots: { default: 'rectifiedPhoto' } },
  { title: '当日是否报名', field: 'signupToday', minWidth: 125, align: 'center' },
  { title: '标记', field: 'marker', minWidth: 90, align: 'center' },
  { title: '是否补交', field: 'isResubmit', minWidth: 100, align: 'center' },
  { title: '提交时间', field: 'uploadTime', minWidth: 165, align: 'center' },
  { title: '编号', field: 'serialNo', minWidth: 110, align: 'center' },
]);

// ===================== P06 WP-C：统一底座三违台账只读查询（v1） =====================
// 数据源：GET /api/hse/v1/three-violations 与 GET /api/hse/v1/three-violations/:id
//   → public.r04_three_violation_records LEFT JOIN employee（driver_id / violator_employee_id 外键关联，非姓名推断）
// 仅 admin / hse_manager 有权限（服务端 requireRole）；严格只读，审核/处罚/写入（C-03/C-06/C-07）一律未开放。
const V1_TV_REVIEW_OPTIONS = [
  { label: '待审核（pending）', value: 'pending' },
  { label: '已通过（approved）', value: 'approved' },
  { label: '已驳回（rejected）', value: 'rejected' },
];
const V1_TV_REVIEW_LABEL: Record<string, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已驳回',
};

const v1TvLoading = ref(false);
const v1TvLoaded = ref(false);
const v1TvRows = ref<HseV1Api.ThreeViolationRow[]>([]);
const v1TvTotal = ref(0);
const v1TvPage = ref(1);
const v1TvPageSize = ref(20);
const v1TvSource = ref('');
const v1TvError = ref('');
const v1TvForbidden = ref(false);
const v1TvForm = reactive({
  reviewStatus: null as string | null,
  townshipCode: '',
  from: null as string | null,
  to: null as string | null,
  driverId: null as number | null,
});

function fmtV1TvTime(v: unknown): string {
  if (!v) return '-';
  return String(v).replace('T', ' ').slice(0, 19);
}

function readV1TvErrStatus(err: any): number {
  for (const c of [
    err?.code,
    err?.status,
    err?.response?.status,
    err?.response?.data?.code,
  ]) {
    const n =
      typeof c === 'number' || (typeof c === 'string' && /^\d+$/.test(c))
        ? Number(c)
        : NaN;
    if (Number.isFinite(n) && n >= 100 && n < 600) return n;
  }
  return NaN;
}

async function loadV1ThreeViolations() {
  v1TvLoading.value = true;
  v1TvError.value = '';
  v1TvForbidden.value = false;
  try {
    const params: {
      page: number;
      pageSize: number;
      reviewStatus?: string;
      townshipCode?: string;
      from?: string;
      to?: string;
      driverId?: number;
    } = {
      page: v1TvPage.value,
      pageSize: v1TvPageSize.value,
    };
    if (v1TvForm.reviewStatus) params.reviewStatus = v1TvForm.reviewStatus;
    const tc = v1TvForm.townshipCode.trim();
    if (tc) params.townshipCode = tc;
    if (v1TvForm.from) params.from = v1TvForm.from;
    if (v1TvForm.to) params.to = v1TvForm.to;
    if (v1TvForm.driverId != null && v1TvForm.driverId > 0) params.driverId = v1TvForm.driverId;
    const res = await getHseV1ThreeViolationList(params);
    v1TvRows.value = res?.rows ?? [];
    v1TvTotal.value = Number(res?.total ?? 0);
    v1TvSource.value = res?.source || '';
    v1TvLoaded.value = true;
  } catch (err: any) {
    v1TvRows.value = [];
    v1TvTotal.value = 0;
    v1TvSource.value = '';
    v1TvLoaded.value = true;
    const status = readV1TvErrStatus(err);
    if (status === 403) {
      v1TvForbidden.value = true;
    } else {
      const codePrefix = err?.errorCode ? `${err.errorCode}：` : '';
      const rawMsg = err?.message || err?.response?.data?.message || '请求失败，请稍后重试';
      v1TvError.value = `${codePrefix}${rawMsg}`;
    }
  } finally {
    v1TvLoading.value = false;
  }
}

function searchV1ThreeViolations() {
  v1TvPage.value = 1;
  loadV1ThreeViolations();
}

function resetV1ThreeViolations() {
  v1TvForm.reviewStatus = null;
  v1TvForm.townshipCode = '';
  v1TvForm.from = null;
  v1TvForm.to = null;
  v1TvForm.driverId = null;
  searchV1ThreeViolations();
}

function onV1TvPageChange(p: number) {
  v1TvPage.value = p;
  loadV1ThreeViolations();
}

function onV1TvPageSizeChange(ps: number) {
  v1TvPageSize.value = ps;
  v1TvPage.value = 1;
  loadV1ThreeViolations();
}

const v1TvRowKey = (row: HseV1Api.ThreeViolationRow) => row.id;

const v1TvDetailOpen = ref(false);
const v1TvDetailLoading = ref(false);
const v1TvDetailError = ref('');
const v1TvDetail = ref<HseV1Api.ThreeViolationRow | null>(null);

async function openV1ThreeViolationDetail(id: number) {
  v1TvDetailOpen.value = true;
  v1TvDetailLoading.value = true;
  v1TvDetailError.value = '';
  v1TvDetail.value = null;
  try {
    v1TvDetail.value = await getHseV1ThreeViolationDetail(id);
  } catch (err: any) {
    const status = readV1TvErrStatus(err);
    const rawMsg = err?.message || err?.response?.data?.message || '';
    v1TvDetailError.value =
      status === 403
        ? '403 无权限查看该三违详情'
        : status === 404 || err?.errorCode === 'NOT_FOUND'
          ? `404 记录不存在（${rawMsg || err?.errorCode || 'NOT_FOUND'}）`
          : `${err?.errorCode ? `${err.errorCode}：` : ''}${rawMsg || '加载详情失败'}`;
  } finally {
    v1TvDetailLoading.value = false;
  }
}

const v1TvColumns: DataTableColumns<HseV1Api.ThreeViolationRow> = [
  { title: 'ID', key: 'id', width: 80 },
  { title: '乡镇编码', key: 'township_code', width: 100 },
  {
    title: '发生时间',
    key: 'occurred_at',
    width: 170,
    render: (row) => fmtV1TvTime(row.occurred_at),
  },
  {
    title: '驾驶员',
    key: 'driver_name',
    minWidth: 140,
    render: (row) =>
      row.driver_name
        ? `${row.driver_name}（${row.driver_employee_code || row.driver_id}）`
        : row.driver_id != null
          ? `ID:${row.driver_id}`
          : '-',
  },
  {
    title: '违章人',
    key: 'violator_name',
    minWidth: 140,
    render: (row) =>
      row.violator_name
        ? `${row.violator_name}（${row.violator_employee_code || row.violator_employee_id}）`
        : row.violator_employee_id != null
          ? `ID:${row.violator_employee_id}`
          : '-',
  },
  {
    title: '车辆ID（原值）',
    key: 'vehicle_id',
    width: 120,
    render: (row) => (row.vehicle_id != null ? String(row.vehicle_id) : '-'),
  },
  {
    title: '审核状态',
    key: 'review_status',
    width: 140,
    render: (row) =>
      `${V1_TV_REVIEW_LABEL[row.review_status || ''] || row.review_status || '-'}（${row.review_status || '-'}）`,
  },
  {
    title: '操作（只读）',
    key: 'v1TvAction',
    width: 100,
    fixed: 'right',
    render: (row) =>
      h(
        NButton,
        {
          size: 'small',
          type: 'primary',
          quaternary: true,
          onClick: () => openV1ThreeViolationDetail(row.id),
        },
        { default: () => '查看详情' },
      ),
  },
];

onMounted(() => {
  loadV1ThreeViolations();
});
</script>

<template>
  <HsePageLayout
    :description="$t('page.hse.siteViolationLedgerDesc')"
    :title="$t('page.hse.siteViolationLedger')"
  >
    <!-- 搜索 -->
    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput
          v-model:value="searchForm.keyword"
          placeholder="网格长 / 片区 / 违章人 / 违章行为"
          clearable
          @keyup.enter="onSearch"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.areaTeam"
          placeholder="片区/班组"
          clearable
          filterable
          :options="filterOptions.areaTeams.map((v) => ({ label: v, value: v }))"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.gridLevel"
          placeholder="网格级别"
          clearable
          :options="filterOptions.gridLevels.map((v) => ({ label: v, value: v }))"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.reportStatus"
          placeholder="上报状态"
          clearable
          :options="filterOptions.reportStatuses.map((v) => ({ label: v, value: v }))"
        />
      </NGi>
    </HseSearchPanel>

    <!-- 筛选说明 & 统计 -->
    <NCard :bordered="false" class="mb-4" size="small" title="筛选说明">
      <div class="flex items-center justify-between gap-4 text-sm text-gray-600">
        <span>
          本台账从「网格长巡查台账」中筛选：三违行为非「无三违行为」，且整改后照片有内容；共
          {{ total }} 条，每页 {{ pageSize }} 条分页浏览。
        </span>
        <NSpace>
          <NButton size="small" secondary @click="onRefresh">刷新</NButton>
        </NSpace>
      </div>
    </NCard>

    <!-- 表格 -->
    <NSkeleton :loading="loading" :size="'large'" :sharp="false" style="width: 100%">
      <HseDataGrid
        :columns="columns"
        :data="data"
        :loading="loading"
        :total="total"
        :current-page="page"
        :page-size="pageSize"
        :pager="true"
        @page-change="onPageChange"
      >
        <template #imageContent="{ row }">
          <NImageGroup v-if="toImageList(row.imageContent).length">
            <NImage
              v-for="src in toImageList(row.imageContent)"
              :key="src"
              :src="src"
              :preview-src="src"
              width="56"
              height="56"
              object-fit="cover"
              class="mr-1"
            />
          </NImageGroup>
          <span v-else class="text-gray-400">-</span>
        </template>

        <template #rectifiedPhoto="{ row }">
          <NImageGroup v-if="toImageList(row.rectifiedPhoto).length">
            <NImage
              v-for="src in toImageList(row.rectifiedPhoto)"
              :key="src"
              :src="src"
              :preview-src="src"
              width="56"
              height="56"
              object-fit="cover"
              class="mr-1"
            />
          </NImageGroup>
          <span v-else class="text-gray-400">-</span>
        </template>
      </HseDataGrid>
    </NSkeleton>

    <!-- P06 WP-C：统一底座三违台账只读查询（v1 · /api/hse/v1/three-violations）——严格只读，无审核/编辑/删除 -->
    <section class="hse-v1-tv-panel" data-testid="hse-v1-three-violation-panel">
      <div class="hse-v1-tv-head">
        <div class="flex items-center flex-wrap gap-2">
          <span class="hse-v1-tv-title">统一底座三违台账只读查询（v1 · /api/hse/v1/three-violations）</span>
          <NTag size="small" type="warning" :bordered="false">只读 · 仅 admin / hse_manager</NTag>
          <NTag v-if="v1TvSource" size="small" type="info" :bordered="false">
            source: {{ v1TvSource }}
          </NTag>
        </div>
        <NButton size="small" :loading="v1TvLoading" @click="loadV1ThreeViolations">刷新</NButton>
      </div>

      <NAlert type="info" :bordered="false" class="mb-3">
        数据来自 R04 三违台账表 <code>r04_three_violation_records</code>（区别于上方从旧巡查台账派生的三违筛选视图）；
        驾驶员/违章人姓名由后端通过 <code>driver_id</code> / <code>violator_employee_id</code> 关联 <code>employee</code> 取得（非姓名推断），车辆无主表仅展示原值。
        审核与写入（C-03/C-06/C-07）未批准，本面板不提供任何审核、新增、编辑、删除按钮。
      </NAlert>

      <NSpace class="mb-3" wrap align="center">
        <NSelect
          v-model:value="v1TvForm.reviewStatus"
          :options="V1_TV_REVIEW_OPTIONS"
          placeholder="审核状态（reviewStatus）"
          clearable
          style="width: 200px"
        />
        <NInput
          v-model:value="v1TvForm.townshipCode"
          placeholder="乡镇编码 township_code"
          clearable
          style="width: 190px"
          @keyup.enter="searchV1ThreeViolations"
        />
        <NInputNumber
          v-model:value="v1TvForm.driverId"
          :min="1"
          :precision="0"
          placeholder="驾驶员ID（可选）"
          clearable
          style="width: 170px"
        />
        <NDatePicker
          v-model:formatted-value="v1TvForm.from"
          type="date"
          value-format="yyyy-MM-dd"
          clearable
          placeholder="开始日期（occurred_at ≥）"
          style="width: 200px"
        />
        <NDatePicker
          v-model:formatted-value="v1TvForm.to"
          type="date"
          value-format="yyyy-MM-dd"
          clearable
          placeholder="结束日期（occurred_at ≤）"
          style="width: 200px"
        />
        <NButton type="primary" size="small" :loading="v1TvLoading" @click="searchV1ThreeViolations">
          查询
        </NButton>
        <NButton size="small" @click="resetV1ThreeViolations">重置</NButton>
      </NSpace>

      <NSpin :show="v1TvLoading">
        <NAlert
          v-if="v1TvForbidden"
          type="error"
          title="403 无权限访问统一底座（v1）三违接口"
          :bordered="false"
        >
          统一底座管理端只读接口仅限 admin / hse_manager 角色访问（服务端 requireRole 拦截，HTTP 403）。上方原有台账功能不受本面板影响。
        </NAlert>
        <NAlert
          v-else-if="v1TvError"
          type="error"
          title="统一底座三违数据加载失败（fail-closed，不以空列表冒充真实空数据）"
          :bordered="false"
        >
          <div>{{ v1TvError }}</div>
          <NButton size="small" class="mt-2" @click="loadV1ThreeViolations">重试</NButton>
        </NAlert>
        <template v-else>
          <NDataTable
            v-if="v1TvRows.length"
            :columns="v1TvColumns"
            :data="v1TvRows"
            :row-key="v1TvRowKey"
            :pagination="false"
            size="small"
            :scroll-x="1150"
          />
          <NEmpty
            v-else-if="v1TvLoaded && !v1TvLoading"
            description="暂无符合条件的 R04 三违记录（真实查询空结果）"
            class="py-6"
          />
          <div v-else class="py-6 text-center text-sm text-gray-400">正在加载统一底座三违数据…</div>
        </template>
      </NSpin>

      <div
        v-if="!v1TvForbidden && !v1TvError"
        class="mt-3 flex items-center justify-between flex-wrap gap-2"
      >
        <span class="text-xs text-gray-500">服务端真实 total：{{ v1TvTotal }} 条 · 只读视图</span>
        <NPagination
          :page="v1TvPage"
          :page-size="v1TvPageSize"
          :item-count="v1TvTotal"
          :page-sizes="[10, 20, 50]"
          show-size-picker
          @update:page="onV1TvPageChange"
          @update:page-size="onV1TvPageSizeChange"
        />
      </div>
    </section>

    <NModal
      v-model:show="v1TvDetailOpen"
      preset="card"
      title="统一底座三违详情（v1 · 只读）"
      style="width: 720px; max-width: 94vw"
    >
      <NSpin :show="v1TvDetailLoading">
        <NAlert v-if="v1TvDetailError" type="error" :bordered="false">
          {{ v1TvDetailError }}
        </NAlert>
        <NDescriptions v-else-if="v1TvDetail" :column="2" bordered size="small">
          <NDescriptionsItem label="ID">{{ v1TvDetail.id }}</NDescriptionsItem>
          <NDescriptionsItem label="审核状态">
            {{ V1_TV_REVIEW_LABEL[v1TvDetail.review_status || ''] || v1TvDetail.review_status }}（{{
              v1TvDetail.review_status
            }}）
          </NDescriptionsItem>
          <NDescriptionsItem label="乡镇编码">{{ v1TvDetail.township_code || '-' }}</NDescriptionsItem>
          <NDescriptionsItem label="发生时间">{{ fmtV1TvTime(v1TvDetail.occurred_at) }}</NDescriptionsItem>
          <NDescriptionsItem label="驾驶员">
            {{ v1TvDetail.driver_name || '-' }}（工号：{{ v1TvDetail.driver_employee_code || '-' }}，ID：{{ v1TvDetail.driver_id ?? '-' }}）
          </NDescriptionsItem>
          <NDescriptionsItem label="违章人">
            {{ v1TvDetail.violator_name || '-' }}（工号：{{ v1TvDetail.violator_employee_code || '-' }}，ID：{{ v1TvDetail.violator_employee_id ?? '-' }}）
          </NDescriptionsItem>
          <NDescriptionsItem label="车辆ID（原值）">{{ v1TvDetail.vehicle_id ?? '-' }}</NDescriptionsItem>
          <NDescriptionsItem label="创建时间">{{ fmtV1TvTime(v1TvDetail.created_at) }}</NDescriptionsItem>
          <NDescriptionsItem label="客户端请求ID" :span="2">{{ v1TvDetail.client_request_id || '-' }}</NDescriptionsItem>
          <NDescriptionsItem label="source" :span="2">{{ v1TvDetail.source || v1TvSource }}</NDescriptionsItem>
        </NDescriptions>
      </NSpin>
    </NModal>
  </HsePageLayout>
</template>

<style scoped>
.hse-v1-tv-panel {
  margin-top: 16px;
  padding: 14px 16px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
}
.hse-v1-tv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.hse-v1-tv-title {
  font-size: 14px;
  font-weight: 600;
  color: #374151;
}
</style>
