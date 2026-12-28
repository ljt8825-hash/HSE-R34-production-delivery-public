<script lang="ts" setup>
/**
 * 培训记录管理（web-naive）
 *
 * 对应后端 GET /api/training/records 全套 + /stats 扩展统计：
 * - 统计卡（总记录/合格/不合格/合格率/总学时）+ 单位分布（byDept）
 * - 培训记录平铺列表（姓名/类型/日期/组织/职位/内容/结果/分数/讲师/学时）
 * - 详情抽屉：基本信息 / 培训内容 / 考试结果 / 附件 / 版本历史
 * - 新增 / 编辑 / 删除（后端 requireRole('admin','safety_manager')）
 */
import { computed, onMounted, reactive, ref } from 'vue';

import {
  NAlert,
  NButton,
  NCard,
  NDatePicker,
  NDescriptions,
  NDescriptionsItem,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NGi,
  NInput,
  NInputNumber,
  NModal,
  NPopconfirm,
  NSelect,
  NSpace,
  NSpin,
  NStatistic,
  NTag,
  NUpload,
  NUploadDragger,
  type UploadCustomRequestOptions,
} from 'naive-ui';
import { $t } from '#/locales';

import {
  HseActionBar,
  HseAsyncNotice,
  HseDataGrid,
  HsePageLayout,
  HseSearchPanel,
  HseStatusTag,
  type HseActionKey,
} from '#/components/hse';
import type { VxeTableGridColumns } from '#/adapter/vxe-table';
import { useAsyncState } from '#/composables/useAsyncState';
import {
  createTrainingPlan,
  deleteTrainingAttachment,
  deleteTrainingPlan,
  exportTrainingRecords,
  getTrainingAttachments,
  getTrainingPlanDetail,
  getTrainingPlanItems,
  getTrainingPlanList,
  getTrainingStats,
  getTrainingTypeOptions,
  getTrainingVersions,
  updateTrainingPlan,
  uploadTrainingAttachment,
  type TrainingRecordApi,
} from '#/api/hse/training';
import {
  listExamResultsByTrainingRecord,
  type ExamResult,
} from '#/api/hse/training-assessment';
import { message } from '#/adapter/naive';
import { useHsePermission } from '#/composables/useHsePermission';

import {
  formatDurationText,
  statRate as displayStatRate,
  statValue as displayStatValue,
} from './statsDisplay';

defineOptions({ name: 'HseTrainingRecordsManage' });

// 权限真源：GET /api/user/info。
// 后端 /training/records：create/update = requireRole(admin,hse_manager,production)，
// delete/export = requireRole(admin,hse_manager)；再叠加 hse:training:* 权限码取交集。
const { can, hasRole } = useHsePermission();
const canCreateRecord = computed(
  () =>
    hasRole('admin', 'hse_manager', 'production') && can('hse:training:create'),
);
const canUpdateRecord = computed(
  () =>
    hasRole('admin', 'hse_manager', 'production') && can('hse:training:update'),
);
const canDeleteRecord = computed(
  () => hasRole('admin', 'hse_manager') && can('hse:training:delete'),
);
const canExportRecord = computed(
  () => hasRole('admin', 'hse_manager') && can('hse:training:export'),
);
const canViewStats = computed(() => can('hse:training:statistics:view'));

// ===================== 统计 =====================
const EMPTY_STATS: TrainingRecordApi.TrainingStats = {
  totalPlans: 0,
  ongoing: 0,
  completed: 0,
  totalAttendees: 0,
  passRate: 0,
  byType: {},
};
const statsState = useAsyncState(getTrainingStats);
const statsLoading = computed(() => statsState.loading);
const statsError = computed(
  () => statsState.status === 'forbidden' || statsState.status === 'unavailable',
);
const stats = computed<TrainingRecordApi.TrainingStats>(
  () => statsState.data ?? EMPTY_STATS,
);

async function loadStats() {
  if (!canViewStats.value) return;
  await statsState.load();
}

// B-FIX-03：真实 0 显示 0；字段缺失或统计加载失败显示 '-'（不再用 ?? 0 伪装）
function statValue(value: number | null | undefined): number | string {
  return displayStatValue(value, statsError.value);
}

function statRate(value: number | null | undefined): string {
  return displayStatRate(value, statsError.value);
}

function statDuration(value: number | null | undefined): string {
  return formatDurationText(value, statsError.value);
}

// 单位分布（取前 8，按记录数倒序）
const deptBars = computed(() => {
  const entries = Object.entries(stats.value.byDept || {});
  return entries
    .map(([name, count]) => ({ name, count: count as number }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
});

const maxDeptCount = computed(() => {
  const counts = deptBars.value.map((d) => d.count);
  return counts.length > 0 ? Math.max(...counts) : 1;
});

function formatDuration(minutes: number | null | undefined): string {
  if (minutes == null) return '未填写';
  const m = Number(minutes);
  if (Number.isNaN(m)) return '未填写';
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest > 0 ? `${h}小时${rest}分钟` : `${h}小时`;
  }
  return `${m}分钟`;
}

// ===================== 列表 =====================
const currentPage = ref(1);
const pageSize = ref(20);

const searchForm = reactive<{ keyword: string; type: string | null }>({
  keyword: '',
  type: null,
});

// 培训类型动态选项（取自 training_records 已出现的类型）
const typeOptions = ref<string[]>([]);
const typeSelectOptions = computed(() =>
  typeOptions.value.map((t) => ({ label: t, value: t })),
);

async function loadTypeOptions() {
  try {
    const res = await getTrainingTypeOptions();
    typeOptions.value = res.list ?? [];
  } catch {
    typeOptions.value = [];
  }
}

// 关联培训计划下拉（新增/编辑培训记录时写入 training_plan_id）
const planOptions = ref<Array<{ label: string; value: number }>>([]);
// 培训计划列表仅 admin / hse_manager 可读；production 等角色请求会 403。
// 不能把 403 静默吞成空数组，否则用户只看到空下拉却不知道原因。
const planOptionsForbidden = ref(false);
const planTitleMap = computed(
  () => new Map(planOptions.value.map((p) => [p.value, p.label])),
);

async function loadPlanOptions() {
  // 培训计划读取权限仅 admin / hse_manager（后端已收敛）。
  // 无权限角色直接不发起请求，避免无意义的 403 控制台报错；只给出可解释提示。
  if (!hasRole('admin', 'hse_manager')) {
    planOptions.value = [];
    planOptionsForbidden.value = true;
    return;
  }
  try {
    const res = await getTrainingPlanItems({ page: 1, pageSize: 200 });
    planOptions.value = (res.list ?? []).map((p) => ({
      label: p.planNo ? `${p.planNo}. ${p.title}` : p.title,
      value: p.id,
    }));
    planOptionsForbidden.value = false;
  } catch (error: any) {
    planOptions.value = [];
    planOptionsForbidden.value =
      error?.response?.status === 403 || error?.code === 403;
  }
}

function planTitle(planId: number | null | undefined): string {
  if (planId == null) return '';
  return (
    planTitleMap.value.get(planId) ||
    (planOptionsForbidden.value ? '已关联（无计划查看权限）' : `培训计划#${planId}`)
  );
}

const listState = useAsyncState(
  () =>
    getTrainingPlanList({
      page: currentPage.value,
      pageSize: pageSize.value,
      keyword: searchForm.keyword || undefined,
      type: searchForm.type || undefined,
    }),
  { isEmpty: (res) => !res?.list?.length },
);
const data = computed(() => listState.data?.list ?? []);
const total = computed(() => listState.data?.total ?? 0);
const loading = computed(() => listState.loading);
const loadError = computed(
  () => listState.status === 'forbidden' || listState.status === 'unavailable',
);

async function loadData() {
  await listState.load();
}

function onSearch() {
  currentPage.value = 1;
  loadData();
}

function onReset() {
  searchForm.keyword = '';
  searchForm.type = null;
  onSearch();
}

function onPageChange(payload: { currentPage: number; pageSize: number }) {
  currentPage.value = payload.currentPage;
  pageSize.value = payload.pageSize;
  loadData();
}

// ===================== 操作栏 =====================
// FIX-05 事实纠正：requestClient.download 实际存在（request-client.ts L43 声明 / L89 绑定），
// 且经 client.request 走 axios 拦截器，Bearer token 正常携带；后端
// GET /api/training/records/export 由 requireRole('admin','safety_manager') 保护。
// 导出按钮恢复为真实导出，不再隐藏。downloadTemplate/import 无对应真实端点，保持隐藏。
const actionState = computed<
  Partial<Record<HseActionKey, { hidden?: boolean }>>
>(() => ({
  downloadTemplate: { hidden: true },
  import: { hidden: true },
  export: { hidden: !canExportRecord.value },
  create: { hidden: !canCreateRecord.value },
}));

function triggerDownload(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}

async function onExport() {
  try {
    // 导出与当前筛选条件保持一致（keyword/type），避免“看到筛选结果、导出全量”
    const blob = await exportTrainingRecords({
      keyword: searchForm.keyword || undefined,
      type: searchForm.type || undefined,
    });
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(blob as Blob, `training_records_${date}.csv`);
    message.success('导出成功');
  } catch {
    message.error('导出失败');
  }
}

async function onRefresh() {
  await Promise.all([loadStats(), loadTypeOptions(), loadPlanOptions(), loadData()]);
}

// ===================== 详情抽屉 =====================
const detailOpen = ref(false);
const detailLoading = ref(false);
const detail = ref<TrainingRecordApi.TrainingRecordItem | null>(null);
const attachments = ref<TrainingRecordApi.TrainingAttachment[]>([]);
const versions = ref<TrainingRecordApi.TrainingVersionRecord[]>([]);
const attachmentsLoading = ref(false);
// LINE B：独立考试结果（assessment_records），与培训记录内嵌结果分离展示
const examResults = ref<ExamResult[]>([]);
const examLoading = ref(false);

async function loadExamResults(trainingRecordId: number) {
  examLoading.value = true;
  examResults.value = [];
  try {
    examResults.value = (await listExamResultsByTrainingRecord(trainingRecordId)) || [];
  } catch {
    // 考试结果读取失败不阻断培训详情；由空态明确提示，不伪造结果
    examResults.value = [];
  } finally {
    examLoading.value = false;
  }
}

function toRelativeUrl(url: string | undefined): string {
  if (!url) return '#';
  // fileUrl 为绝对地址（req.protocol://host/uploads/...），转相对路径走前端代理
  return url.replace(/^https?:\/\/[^/]+/, '');
}

function formatFileSize(size: number | undefined): string {
  const s = Number(size) || 0;
  if (s >= 1024 * 1024) return `${(s / 1024 / 1024).toFixed(1)} MB`;
  if (s >= 1024) return `${(s / 1024).toFixed(1)} KB`;
  return `${s} B`;
}

const CHANGE_TYPE_LABEL: Record<string, string> = {
  create: '创建',
  update: '更新',
  import: '导入',
  revise: '修订',
  delete: '删除',
};

async function openDetail(row: TrainingRecordApi.TrainingRecordItem) {
  detailOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  attachments.value = [];
  versions.value = [];
  examResults.value = [];
  try {
    detail.value = await getTrainingPlanDetail(row.id);
  } catch {
    message.error('加载培训记录详情失败');
  } finally {
    detailLoading.value = false;
  }
  await loadAttachments(row.id);
  await loadVersions(row.id);
  await loadExamResults(row.id);
}

async function loadAttachments(recordId: number) {
  attachmentsLoading.value = true;
  try {
    attachments.value = await getTrainingAttachments(recordId);
  } catch {
    attachments.value = [];
  } finally {
    attachmentsLoading.value = false;
  }
}

async function loadVersions(recordId: number) {
  try {
    versions.value = await getTrainingVersions(recordId);
  } catch {
    versions.value = [];
  }
}

function customUploadAttachment({
  file,
  onFinish,
  onError,
}: UploadCustomRequestOptions) {
  if (!detail.value) return;
  uploadTrainingAttachment(detail.value.id, file.file as File)
    .then(() => {
      onFinish();
      message.success('附件上传成功');
      loadAttachments(detail.value!.id);
      loadVersions(detail.value!.id);
    })
    .catch(() => {
      onError();
    });
}

async function onDeleteAttachment(row: TrainingRecordApi.TrainingAttachment) {
  if (!detail.value) return;
  try {
    await deleteTrainingAttachment(detail.value.id, row.id);
    message.success('附件删除成功');
    loadAttachments(detail.value.id);
    loadVersions(detail.value.id);
  } catch {
    /* 拦截器已提示 */
  }
}

// ===================== 新增 / 编辑 =====================
const formOpen = ref(false);
const formMode = ref<'create' | 'edit'>('create');
const formSubmitting = ref(false);
const editingId = ref<number | null>(null);

const resultOptions = [
  { label: '合格', value: '合格' },
  { label: '不合格', value: '不合格' },
];

const formModel = reactive<{
  name: string;
  dept: string;
  position: string;
  trainingType: string;
  trainingDate: number | null;
  durationMinutes: number | null;
  content: string;
  result: string;
  score: number | null;
  trainer: string;
  remark: string;
  trainingPlanId: number | null;
}>({
  name: '',
  dept: '',
  position: '',
  trainingType: '',
  trainingDate: null,
  durationMinutes: null,
  content: '',
  result: '',
  score: null,
  trainer: '',
  remark: '',
  trainingPlanId: null,
});

function resetForm() {
  formModel.name = '';
  formModel.dept = '';
  formModel.position = '';
  formModel.trainingType = '';
  formModel.trainingDate = null;
  formModel.durationMinutes = null;
  formModel.content = '';
  formModel.result = '';
  formModel.score = null;
  formModel.trainer = '';
  formModel.remark = '';
  formModel.trainingPlanId = null;
}

/** NDatePicker 毫秒时间戳 → YYYY-MM-DD（后端 training_date 为 DATE 列） */
function formatMsToYMD(ms: number | null): string | null {
  if (ms == null) return null;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function openCreate() {
  resetForm();
  formMode.value = 'create';
  editingId.value = null;
  formOpen.value = true;
  if (planOptions.value.length === 0) loadPlanOptions();
}

function openEdit(row: TrainingRecordApi.TrainingRecordItem) {
  resetForm();
  formMode.value = 'edit';
  editingId.value = row.id;
  Object.assign(formModel, {
    name: row.name || '',
    dept: row.department || '',
    position: row.position || '',
    trainingType: row.trainingType || '',
    trainingDate: row.trainingDate ? new Date(row.trainingDate).getTime() : null,
    durationMinutes: row.durationMinutes ?? null,
    content: row.content || '',
    result: row.result || '',
    score: row.score ?? null,
    trainer: row.trainer || '',
    remark: row.remark || '',
    trainingPlanId: row.trainingPlanId ?? null,
  });
  formOpen.value = true;
  if (planOptions.value.length === 0) loadPlanOptions();
}

async function onSubmit() {
  if (!formModel.name.trim()) {
    message.warning('姓名不能为空');
    return;
  }
  formSubmitting.value = true;
  // 后端 createRecord/updateRecord 以 snake_case 解读 dept/position/training_type 等字段
  // 结果/学时未填写时保持 null，禁止由前端补「合格」「0 分钟」伪造已完成
  const payload: Record<string, unknown> = {
    name: formModel.name.trim(),
    dept: formModel.dept,
    position: formModel.position,
    training_type: formModel.trainingType,
    training_date: formatMsToYMD(formModel.trainingDate),
    duration_minutes: formModel.durationMinutes,
    content: formModel.content,
    result: formModel.result || null,
    score: formModel.score,
    trainer: formModel.trainer,
    remark: formModel.remark,
    training_plan_id: formModel.trainingPlanId,
  };
  try {
    if (formMode.value === 'edit' && editingId.value != null) {
      await updateTrainingPlan(editingId.value, payload as any);
      message.success('编辑成功');
      formOpen.value = false;
      // 保存成功后重新 GET 列表；若详情抽屉正展示该条，同时重新 GET 详情
      await onRefresh();
      if (detailOpen.value && detail.value?.id === editingId.value) {
        await openDetail({ id: editingId.value } as TrainingRecordApi.TrainingRecordItem);
      }
    } else {
      const saved = (await createTrainingPlan(
        payload as any,
      )) as unknown as TrainingRecordApi.TrainingRecordItem;
      message.success('新增成功');
      formOpen.value = false;
      await onRefresh();
      // 创建后按服务端返回 id 重新 GET 详情，证明数据已落库
      if (saved?.id) await openDetail(saved);
    }
  } catch {
    /* 拦截器已提示后端 message */
  } finally {
    formSubmitting.value = false;
  }
}

async function onDelete(row: TrainingRecordApi.TrainingRecordItem) {
  try {
    await deleteTrainingPlan(row.id);
    message.success('删除成功');
    onRefresh();
  } catch {
    /* 拦截器已提示 */
  }
}

// ===================== 表格列 =====================
const columns = ref<VxeTableGridColumns>([
  { title: '姓名', field: 'name', width: 100, align: 'center' },
  { title: '培训类型', field: 'trainingType', width: 150, align: 'center', showOverflow: 'tooltip', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '所属计划', field: 'trainingPlanId', minWidth: 160, align: 'center', showOverflow: 'tooltip', formatter: ({ cellValue }) => planTitle(cellValue) || '-' },
  { title: '培训日期', field: 'trainingDate', width: 110, align: 'center', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '组织', field: 'department', width: 140, align: 'center', showOverflow: 'tooltip', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '职位', field: 'position', width: 120, align: 'center', showOverflow: 'tooltip', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '培训内容', field: 'content', minWidth: 200, align: 'center', showOverflow: 'tooltip', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '培训结果', field: 'result', width: 90, align: 'center', slots: { default: 'result' } },
  { title: '分数', field: 'score', width: 80, align: 'center', formatter: ({ cellValue }) => (cellValue == null ? '无数据' : cellValue) },
  { title: '讲师', field: 'trainer', width: 100, align: 'center', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '学时', field: 'durationMinutes', width: 100, align: 'center', formatter: ({ cellValue }) => formatDuration(cellValue) },
  {
    title: '操作',
    field: 'action',
    width: 190,
    align: 'center',
    fixed: 'right',
    slots: { default: 'action' },
  },
]);

onMounted(async () => {
  await onRefresh();
});
</script>

<template>
  <HsePageLayout
    :description="$t('page.hse.trainingRecordManageDesc')"
    :title="$t('page.hse.trainingRecordManage')"
  >
    <template #extra>
      <HseActionBar
        :actions="actionState"
        @refresh="onRefresh"
        @export="onExport"
        @create="openCreate"
      />
    </template>

    <!-- 统计卡；无培训统计权限时不发起统计请求 -->
    <NAlert v-if="!canViewStats" type="info" :bordered="false" class="mb-4">
      当前角色无培训统计权限（hse:training:statistics:view），不发起统计请求、不展示统计数据。
    </NAlert>
    <!-- 统计失败/无权限时明确标识，不用 0 伪装 -->
    <HseAsyncNotice
      v-if="canViewStats && statsError"
      class="mb-3"
      :status="statsState.status"
      :error="statsState.error"
      :show-empty="false"
      @retry="loadStats"
    />
    <div v-if="canViewStats" class="mb-4 grid grid-cols-5 gap-3">
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="培训记录总数" :value="statValue(stats.totalAttendees)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="合格人次" :value="statValue(stats.qualifiedCount)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="不合格人次" :value="statValue(stats.unqualifiedCount)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="合格率" :value="statRate(stats.passRate)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="累计学时" :value="statDuration(stats.totalDurationMinutes)" />
        </NSpin>
      </NCard>
    </div>

    <!-- B05 计划/实施口径统计卡（与培训计划表同源，未实施计划不计入已完成） -->
    <div v-if="canViewStats" class="mb-4 grid grid-cols-4 gap-3">
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="培训计划总数" :value="statValue(stats.planTotal)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="已实施计划" :value="statValue(stats.planImplemented)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="未实施计划" :value="statValue(stats.planNotImplemented)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="参训人数（去重）" :value="statValue(stats.attendanceCount)" />
        </NSpin>
      </NCard>
    </div>

    <!-- 单位分布 -->
    <NCard v-if="canViewStats" :bordered="false" class="mb-4" title="单位分布（Top 8）">
      <NSpin :show="statsLoading">
        <div v-if="deptBars.length === 0" class="py-4 text-center text-gray-400">
          暂无培训记录数据
        </div>
        <div v-else class="flex flex-col gap-3">
          <div v-for="item in deptBars" :key="item.name" class="flex items-center gap-3">
            <div class="w-40 shrink-0 truncate text-right text-sm text-gray-600">
              {{ item.name }}
            </div>
            <div class="h-6 flex-1 overflow-hidden rounded-full bg-gray-100">
              <div
                class="h-full rounded-full bg-blue-500 transition-all duration-500"
                :style="{ width: `${Math.min((item.count / maxDeptCount) * 100, 100)}%` }"
              />
            </div>
            <div class="w-10 shrink-0 text-right text-sm font-semibold">
              {{ item.count }}
            </div>
          </div>
        </div>
      </NSpin>
    </NCard>

    <!-- 搜索 -->
    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput
          v-model:value="searchForm.keyword"
          placeholder="姓名 / 内容 / 讲师"
          clearable
          @keyup.enter="onSearch"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.type"
          placeholder="培训类型"
          clearable
          filterable
          :options="typeSelectOptions"
        />
      </NGi>
    </HseSearchPanel>

    <!-- 列表失败：明确区分无权限 / 接口不可用，不伪装为空列表 -->
    <HseAsyncNotice
      v-if="loadError"
      class="mb-3"
      :status="listState.status"
      :error="listState.error"
      :show-empty="false"
      @retry="loadData"
    />

    <!-- 表格 -->
    <HseDataGrid
      v-if="!loadError"
      :columns="columns"
      :data="data"
      :loading="loading"
      :pager="true"
      :total="total"
      @page-change="onPageChange"
    >
      <template #result="{ row }">
        <HseStatusTag :type="row.result === '合格' ? 'success' : row.result === '不合格' ? 'danger' : 'info'">
          {{ row.result || '未填写' }}
        </HseStatusTag>
      </template>
      <template #empty>
        <div class="py-8 text-center text-gray-400">
          {{ loadError ? '加载失败，请点击刷新重试' : '暂无培训记录' }}
        </div>
      </template>
      <template #action="{ row }">
        <NSpace justify="center">
          <NButton size="small" type="primary" quaternary @click="openDetail(row)">
            详情
          </NButton>
          <NButton v-if="canUpdateRecord" size="small" type="primary" quaternary @click="openEdit(row)">
            编辑
          </NButton>
          <NPopconfirm v-if="canDeleteRecord" @positive-click="onDelete(row)">
            <template #trigger>
              <NButton size="small" type="error" quaternary>删除</NButton>
            </template>
            确定删除该培训记录吗？
          </NPopconfirm>
        </NSpace>
      </template>
    </HseDataGrid>

    <!-- 详情抽屉 -->
    <NDrawer v-model:show="detailOpen" :width="640">
      <NDrawerContent title="培训记录详情" closable>
        <NSpin :show="detailLoading">
          <template v-if="detail">
            <NDescriptions bordered :column="2" size="small" class="mb-4">
              <NDescriptionsItem label="姓名">{{ detail.name || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="培训类型">{{ detail.trainingType || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="关联培训计划">
                {{ planTitle(detail.trainingPlanId) || '未关联' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="组织">{{ detail.department || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="职位">{{ detail.position || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="培训日期">{{ detail.trainingDate || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="学时">{{ formatDuration(detail.durationMinutes) }}</NDescriptionsItem>
              <NDescriptionsItem label="讲师">{{ detail.trainer || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="身份证号">{{ detail.idCard || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="内嵌考试结果（历史字段）">
                <NTag :type="detail.result === '合格' ? 'success' : detail.result === '不合格' ? 'error' : 'info'" size="small">
                  {{ detail.result || '未填写' }}
                </NTag>
              </NDescriptionsItem>
              <NDescriptionsItem label="内嵌分数（历史字段）">{{ detail.score ?? '无数据' }}</NDescriptionsItem>
              <NDescriptionsItem label="人员类型">{{ detail.personnelType || '未填写' }}</NDescriptionsItem>
              <NDescriptionsItem label="有效期">{{ detail.validity || '未填写' }}</NDescriptionsItem>
            </NDescriptions>

            <NCard :bordered="false" class="mb-4" title="培训内容" size="small">
              <div class="whitespace-pre-wrap text-sm">
                {{ detail.content || '暂无培训内容' }}
              </div>
            </NCard>

            <NCard :bordered="false" class="mb-4" title="独立考试结果" size="small">
              <div class="mb-2 text-xs text-gray-500">
                下列数据来自 assessment_records（按 training_record_id 关联）。
                上方「内嵌考试结果（历史字段）」是培训记录表自带的历史字段，两者互不影响、不互相回填。
              </div>
              <NSpin :show="examLoading">
                <div v-if="examResults.length === 0" class="py-4 text-center text-gray-400">
                  暂无独立考试结果（考试结果单独存放，不写入培训记录）
                </div>
                <div v-else class="flex flex-col gap-2">
                  <div
                    v-for="exam in examResults"
                    :key="exam.id"
                    class="rounded border border-gray-200 px-3 py-2"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="truncate text-sm font-medium">
                        {{ exam.assessment_title || '未命名考试' }}
                      </span>
                      <NTag :type="exam.is_pass ? 'success' : 'error'" size="small">
                        {{ exam.is_pass ? '合格' : '不合格' }}
                      </NTag>
                    </div>
                    <div class="mt-1 text-xs text-gray-500">
                      {{ exam.assessment_type || '未分类' }} · 得分
                      {{ exam.score ?? '无' }} / 及格 {{ exam.pass_score ?? '无' }} ·
                      {{ exam.assessment_date || '无日期' }}
                    </div>
                  </div>
                </div>
              </NSpin>
            </NCard>

            <NCard :bordered="false" class="mb-4" title="备注" size="small">
              <div class="whitespace-pre-wrap text-sm">
                {{ detail.remark || '暂无备注' }}
              </div>
            </NCard>

            <NCard :bordered="false" class="mb-4" title="附件" size="small">
              <NUpload
                :custom-request="customUploadAttachment"
                :show-file-list="false"
                :max="5"
                accept="*"
              >
                <NUploadDragger>
                  <div class="py-2 text-sm text-gray-500">点击或拖拽文件上传附件</div>
                </NUploadDragger>
              </NUpload>
              <NSpin :show="attachmentsLoading">
                <div v-if="attachments.length === 0" class="py-4 text-center text-gray-400">
                  暂无附件
                </div>
                <div v-else class="mt-3 flex flex-col gap-2">
                  <div
                    v-for="att in attachments"
                    :key="att.id"
                    class="flex items-center justify-between rounded border border-gray-200 px-3 py-2"
                  >
                    <div class="min-w-0">
                      <a
                        class="block truncate text-sm text-blue-600 hover:underline"
                        :href="toRelativeUrl(att.fileUrl)"
                        target="_blank"
                        rel="noopener"
                      >
                        {{ att.originalName || att.filename }}
                      </a>
                      <div class="mt-0.5 text-xs text-gray-400">
                        {{ formatFileSize(att.fileSize) }} · 版本 {{ att.version || '-' }}
                        <NTag v-if="att.isLatest" size="tiny" type="success" class="ml-1">最新</NTag>
                      </div>
                    </div>
                    <NPopconfirm @positive-click="onDeleteAttachment(att)">
                      <template #trigger>
                        <NButton size="tiny" type="error" quaternary>删除</NButton>
                      </template>
                      确定删除该附件吗？
                    </NPopconfirm>
                  </div>
                </div>
              </NSpin>
            </NCard>

            <NCard :bordered="false" title="版本历史" size="small">
              <div v-if="versions.length === 0" class="py-4 text-center text-gray-400">
                暂无版本记录
              </div>
              <div v-else class="flex flex-col gap-2">
                <div
                  v-for="ver in versions"
                  :key="ver.id"
                  class="flex items-start justify-between rounded border border-gray-200 px-3 py-2"
                >
                  <div>
                    <div class="text-sm">
                      <NTag size="tiny" type="info" class="mr-2">v{{ ver.version }}</NTag>
                      {{ CHANGE_TYPE_LABEL[ver.changeType] || ver.changeType }}
                      <span v-if="ver.changeSummary" class="ml-2 text-gray-500">{{ ver.changeSummary }}</span>
                    </div>
                    <div class="mt-0.5 text-xs text-gray-400">
                      {{ ver.createdAt || '' }}<template v-if="ver.changedBy"> · {{ ver.changedBy }}</template>
                    </div>
                  </div>
                </div>
              </div>
            </NCard>
          </template>
          <div v-else-if="!detailLoading" class="py-8 text-center text-gray-400">
            记录加载失败或不存在
          </div>
        </NSpin>
      </NDrawerContent>
    </NDrawer>

    <!-- 新增 / 编辑 弹窗 -->
    <NModal
      v-model:show="formOpen"
      :title="formMode === 'create' ? '新增培训记录' : '编辑培训记录'"
      preset="card"
      style="width: 640px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm label-placement="top">
        <div class="grid grid-cols-2 gap-x-4">
          <NFormItem label="姓名" required>
            <NInput v-model:value="formModel.name" placeholder="请输入受训人姓名" />
          </NFormItem>
          <NFormItem label="培训类型">
            <NSelect
              v-model:value="formModel.trainingType"
              placeholder="选择或输入培训类型"
              clearable
              filterable
              tag
              :options="typeSelectOptions"
            />
          </NFormItem>
          <NFormItem label="关联培训计划">
            <NSelect
              v-model:value="formModel.trainingPlanId"
              placeholder="选填；关联后计划详情可查看本条记录"
              clearable
              filterable
              :options="planOptions"
            />
            <div v-if="planOptionsForbidden" class="mt-1 text-xs text-gray-400">
              当前角色无培训计划查看权限，可不关联计划。
            </div>
          </NFormItem>
          <NFormItem label="组织">
            <NInput v-model:value="formModel.dept" placeholder="如：安环管理部" />
          </NFormItem>
          <NFormItem label="职位">
            <NInput v-model:value="formModel.position" placeholder="请输入职位" />
          </NFormItem>
          <NFormItem label="培训日期">
            <NDatePicker
              v-model:value="formModel.trainingDate"
              type="date"
              clearable
              style="width: 100%"
            />
          </NFormItem>
          <NFormItem label="学时（分钟）">
            <NInputNumber v-model:value="formModel.durationMinutes" :min="0" :step="30" style="width: 100%" />
          </NFormItem>
          <NFormItem label="讲师">
            <NInput v-model:value="formModel.trainer" placeholder="请输入讲师姓名" />
          </NFormItem>
          <NFormItem label="考试结果">
            <NSelect
              v-model:value="formModel.result"
              :options="resultOptions"
              filterable
              tag
              placeholder="选择或输入结果"
            />
          </NFormItem>
          <NFormItem label="分数">
            <NInputNumber v-model:value="formModel.score" :min="0" :max="100" style="width: 100%" />
          </NFormItem>
        </div>
        <NFormItem label="培训内容">
          <NInput
            v-model:value="formModel.content"
            type="textarea"
            :rows="3"
            placeholder="请输入培训内容"
          />
        </NFormItem>
        <NFormItem label="备注">
          <NInput v-model:value="formModel.remark" type="textarea" :rows="2" placeholder="其他说明" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="formOpen = false">关闭</NButton>
          <NButton
            v-if="formMode === 'create' ? canCreateRecord : canUpdateRecord"
            type="primary"
            :loading="formSubmitting"
            @click="onSubmit"
          >
            保存
          </NButton>
        </NSpace>
      </template>
    </NModal>
  </HsePageLayout>
</template>
