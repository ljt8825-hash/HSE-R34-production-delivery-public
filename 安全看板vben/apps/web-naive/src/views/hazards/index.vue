<script lang="ts" setup>
/**
 * 隐患排查治理（web-naive）
 * 统计卡 + 主表模式；服务端分页 / 导入 / 导出 / 新增 / 编辑 / 删除
 */
import { computed, h, reactive, ref, onMounted, watch } from 'vue';
import {
  NAlert,
  NButton,
  NCard,
  NDataTable,
  NDatePicker,
  NDescriptions,
  NDescriptionsItem,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NForm,
  NFormItem,
  NGi,
  NInput,
  NInputNumber,
  NModal,
  NPopconfirm,
  NPagination,
  NSelect,
  NSpace,
  NSpin,
  NStatistic,
  NTabPane,
  NTabs,
  NTag,
  NUpload,
  type DataTableColumns,
} from 'naive-ui';
import { $t } from '#/locales';

import {
  HseActionBar,
  HseAsyncNotice,
  HseDataGrid,
  HseImportDialog,
  HsePageLayout,
  HseSearchPanel,
  HseStatusTag,
  type HseActionKey,
} from '#/components/hse';
import type { VxeTableGridColumns } from '#/adapter/vxe-table';
// FIX-09：复查写入与正式关闭 API 已恢复，前端仅按“状态 + 专用权限码”展示入口；
// 后端同路径另有 requirePermission('hse:hazard:review' / 'hse:hazard:close') 双保险。
import {
  assignHazard,
  createHazard,
  deleteHazard,
  deleteHazardAttachment,
  downloadHazardAttachment,
  exportHazards,
  getHazardAttachments,
  getHazardList,
  getHazardStats,
  getHazardVersions,
  getHighRiskReminders,
  getOverdueReminders,
  getRelatedRisk,
  getResponsibleOverdueAnalysis,
  rectifyHazard,
  reviewHazard,
  updateHazard,
  uploadHazardAttachment,
  type HazardApi,
  type HazardAttachment,
  type HazardVersionRecord,
  type ResponsibleOverdueItem,
} from '#/api/hse/hazard';
import { useAsyncState, displayMetric } from '#/composables/useAsyncState';
import { getHazardActionVisibility as getBaseHazardActionVisibility } from './actions';
import { useHsePermission } from '#/composables/useHsePermission';
import { lookupEmployees } from '#/api/hse/goals';
import { getEmployeeSelectorBatch } from '#/api/hse/employee';
import {
  getHseV1HazardDetail,
  getHseV1HazardList,
  type HseV1Api,
} from '#/api/hse/hseV1';
import { useGenericImport } from '#/views/hse/_shared/useGenericImport';
import { message } from '#/adapter/naive';
import { useRouter } from 'vue-router';
import { IconifyIcon } from '@vben/icons';

defineOptions({ name: 'HazardsList' });

// FIX-09：模板调用签名保持 getHazardActionVisibility(row.status) 不变（既有 UI 边界测试
// 依赖该单一真相源）；权限码取自 GET /api/user/info 的真实 permissions（权限码），
// 不再读取 /api/auth/codes 的角色码。
const { can, permissions } = useHsePermission();
const canCreateHazard = computed(() => can('hse:hazard:create'));
const canUpdateHazard = computed(() => can('hse:hazard:update'));
const canDeleteHazard = computed(() => can('hse:hazard:delete'));
const canImportHazard = computed(() => can('hse:hazard:import'));
const canExportHazard = computed(() => can('hse:hazard:export'));
const canViewHazardStats = computed(() => can('hse:hazard:statistics:view'));
function getHazardActionVisibility(status: string | null | undefined) {
  return getBaseHazardActionVisibility(status, permissions.value);
}

// ===================== 工具函数 =====================
function formatDate(date?: string | null): string {
  if (!date) return '-';
  try {
    const d = new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return date;
  }
}

function todayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

// ===================== 枚举映射 =====================
const HAZARD_TYPE_OPTIONS = [
  { label: '设施设备', value: '设施设备' },
  { label: '作业环境', value: '作业环境' },
  { label: '管理体系', value: '管理体系' },
  { label: '人员行为', value: '人员行为' },
  { label: '其他', value: '其他' },
];

const RISK_LEVEL_OPTIONS = [
  { label: '重大', value: '重大' },
  { label: '一级', value: '一级' },
  { label: '二级', value: '二级' },
  { label: '三级', value: '三级' },
];

const STATUS_OPTIONS = [
  { label: '发现', value: 'discovered' },
  { label: '整改中', value: 'processing' },
  { label: '待复查', value: 'pending_review' },
  { label: '关闭', value: 'closed' },
];

const STATUS_TAG: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  discovered: 'info',
  processing: 'warning',
  pending_review: 'warning',
  closed: 'success',
};
const STATUS_LABEL: Record<string, string> = {
  discovered: '发现',
  processing: '整改中',
  pending_review: '待复查',
  closed: '已关闭',
};

const RISK_TAG: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  '重大': 'danger',
  '一级': 'danger',
  '二级': 'warning',
  '三级': 'info',
};

const EXPIRY_TAG: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  normal: 'success',
  expiring: 'warning',
  expired: 'danger',
  resolved: 'neutral',
  unknown: 'neutral',
};
const EXPIRY_LABEL: Record<string, string> = {
  normal: '正常',
  expiring: '临期',
  expired: '过期',
  resolved: '已完成',
  unknown: '未知',
};

// ===================== 列表数据 =====================
const currentPage = ref(1);
const pageSize = ref(20);
const sortBy = ref<string | undefined>(undefined);
const sortOrder = ref<'asc' | 'desc' | undefined>(undefined);

const searchForm = reactive({
  keyword: '',
  hazardType: '' as string | null,
  riskLevel: '' as string | null,
  status: '' as string | null,
});

const listState = useAsyncState(
  () =>
    getHazardList({
      page: currentPage.value,
      pageSize: pageSize.value,
      keyword: searchForm.keyword || undefined,
      hazardType: searchForm.hazardType || undefined,
      riskLevel: searchForm.riskLevel || undefined,
      status: searchForm.status || undefined,
      sortField: sortBy.value,
      sortOrder: sortOrder.value,
    }),
  { isEmpty: (res) => !res?.list?.length },
);

// 浅拷贝为可写对象，避免 vxe-table 在 row-key/列映射时尝试给 readonly Proxy 写入导致 [Vue warn] target is readonly
const data = computed(() => (listState.data?.list ?? []).map((r) => ({ ...r })));
const total = computed(() => listState.data?.total ?? 0);
const loading = computed(() => listState.loading);
const isListFailure = computed(
  () => listState.status === 'forbidden' || listState.status === 'unavailable',
);

async function loadData() {
  await listState.load();
}

// ===================== 统计卡 =====================
const statsState = useAsyncState(getHazardStats);

const stats = computed(() => {
  const s = statsState.data;
  return {
    total: s?.total,
    discovered: s?.discovered ?? s?.unresolved,
    processing: s?.processing,
    pendingReview: s?.pendingReview,
    closed: s?.closed ?? s?.resolved,
    highRisk: s?.highRiskCount,
    overdue: s?.overdueCount,
    byDepartment: (s?.byDepartment ?? []).map((d, i) => ({ id: i + 1, ...d })),
    byPosition: (s?.byPosition ?? []).map((d, i) => ({ id: i + 1, ...d })),
    byRegion: (s?.byRegion ?? []).map((d, i) => ({ id: i + 1, ...d })),
    repeatedHazards: s?.repeatedHazards ?? [],
  };
});

function statValue(value: unknown) {
  return displayMetric(statsState.status, value);
}

async function loadStats() {
  // 缺少 hse:hazard:statistics:view 时不发起统计请求，卡片显示无权限占位
  if (!canViewHazardStats.value) return;
  await statsState.load();
}

function onStatCardClick(filter: { status?: string; riskLevel?: string }) {
  searchForm.keyword = '';
  searchForm.hazardType = null;
  searchForm.status = filter.status ?? null;
  searchForm.riskLevel = filter.riskLevel ?? null;
  onSearch();
}

// ===================== 搜索 =====================
function onSearch() {
  currentPage.value = 1;
  loadData();
}
function onReset() {
  searchForm.keyword = '';
  searchForm.hazardType = null;
  searchForm.riskLevel = null;
  searchForm.status = null;
  onSearch();
}
function onPageChange(payload: { currentPage: number; pageSize: number }) {
  currentPage.value = payload.currentPage;
  pageSize.value = payload.pageSize;
  loadData();
}

function onSortChange(payload: { sortBy?: string; sortOrder?: 'asc' | 'desc' }) {
  sortBy.value = payload.sortBy;
  sortOrder.value = payload.sortOrder;
  currentPage.value = 1;
  loadData();
}

// ===================== 操作栏 =====================
const actionState = computed<
  Partial<Record<HseActionKey, { hidden?: boolean }>>
>(() => ({
  downloadTemplate: { hidden: !canImportHazard.value },
  import: { hidden: !canImportHazard.value },
  export: { hidden: !canExportHazard.value },
  create: { hidden: !canCreateHazard.value },
}));

const {
  importOpen,
  importPreviewColumns,
  importPreviewData,
  importPreviewError,
  importConfirming,
  importResult,
  onDownloadTemplate: onImportTemplate,
  onUpload: onImportUpload,
  onConfirmImport: onImportConfirm,
  onImportClose: onImportDialogClose,
  bindRefresh: bindImportRefresh,
} = useGenericImport('hazards');
bindImportRefresh(onRefresh);

async function onRefresh() {
  await Promise.all([loadData(), loadStats()]);
}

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
    const blob = await exportHazards();
    triggerDownload(blob, `隐患清单_${todayStr()}.csv`);
    message.success('导出成功');
  } catch {
    message.error('导出失败');
  }
}

// ===================== 新增 / 编辑 / 查看 =====================
const formOpen = ref(false);
const formMode = ref<'create' | 'edit' | 'view'>('create');
const formLoading = ref(false);
const editingId = ref<number | null>(null);
const formModel = reactive<HazardApi.HazardFormData>({
  description: '',
  measure: '',
  hazardType: '',
  riskLevel: '',
  location: '',
  checkDate: '',
  fixDate: null,
  rectification: '',
  deadlineDays: 30,
  remark: '',
});

function resetForm() {
  formModel.description = '';
  formModel.measure = '';
  formModel.hazardType = '';
  formModel.riskLevel = '';
  formModel.location = '';
  formModel.checkDate = '';
  formModel.fixDate = null;
  formModel.rectification = '';
  formModel.deadlineDays = 30;
  formModel.remark = '';
}

function openCreate() {
  resetForm();
  formMode.value = 'create';
  editingId.value = null;
  formOpen.value = true;
}
function openEdit(row: HazardApi.HazardItem) {
  resetForm();
  formMode.value = 'edit';
  editingId.value = row.id;
  Object.assign(formModel, {
    description: row.description,
    measure: row.measure ?? '',
    hazardType: row.hazardType ?? '',
    riskLevel: row.riskLevel ?? '',
    location: row.location ?? '',
    checkDate: row.checkDate ?? '',
    fixDate: row.fixDate ?? null,
    rectification: row.rectification ?? '',
    deadlineDays: row.deadlineDays ?? 30,
    remark: row.remark ?? '',
  });
  formOpen.value = true;
}

async function onSubmit() {
  if (!formModel.description) {
    message.warning('隐患描述不能为空');
    return;
  }
  formLoading.value = true;
  try {
    if (formMode.value === 'edit' && editingId.value != null) {
      // 普通编辑不得夹带整改结果字段：整改字段只能由 discovered 状态的整改入口写入。
      // 从 payload 移除后，即使表单回填了历史整改内容也不会被静默重新提交。
      const payload: Partial<HazardApi.HazardFormData> = { ...formModel };
      delete payload.rectification;
      await updateHazard(editingId.value, payload);
      message.success('编辑成功');
    } else {
      await createHazard({ ...formModel });
      message.success('新增成功');
    }
    formOpen.value = false;
    onRefresh();
  } catch {
    // 拦截器已提示
  } finally {
    formLoading.value = false;
  }
}

async function onDelete(row: HazardApi.HazardItem) {
  try {
    await deleteHazard(row.id);
    message.success('删除成功');
    onRefresh();
  } catch {
    // 拦截器已提示
  }
}

// ===================== 员工远程检索（复用 responsibility lookupEmployees 模式，保持员工 ID/编号/姓名关联语义） =====================
const employeeOptions = ref<Awaited<ReturnType<typeof lookupEmployees>>>([]);
const empLoading = ref(false);
const employeeSelectOptions = computed(() =>
  employeeOptions.value.map((o) => ({
    value: o.employeeId,
    label: `${o.employeeCode} - ${o.name}${o.department ? `（${o.department}）` : ''}`,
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

function todayDash(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ===================== 统一 PG 隐患闭环：discovered(上报) → processing(已指派) → pending_review(待复查) → closed =====================
const router = useRouter();

const assignModalVisible = ref(false);
const assignLoading = ref(false);
const assignTargetId = ref<number | null>(null);
const assignForm = reactive({
  assigneeEmployeeId: undefined as number | undefined,
  deadlineDays: undefined as number | undefined,
  comment: '',
});

function openAssign(row: HazardApi.HazardItem) {
  assignTargetId.value = row.id;
  assignForm.assigneeEmployeeId = row.responsibleId ?? undefined;
  assignForm.deadlineDays = row.deadlineDays ?? undefined;
  assignForm.comment = '';
  assignModalVisible.value = true;
}

async function onConfirmAssign() {
  if (!assignTargetId.value) return;
  if (!assignForm.assigneeEmployeeId) {
    message.warning('请选择整改责任人');
    return;
  }
  assignLoading.value = true;
  try {
    await assignHazard(assignTargetId.value, {
      assigneeEmployeeId: assignForm.assigneeEmployeeId,
      deadlineDays: assignForm.deadlineDays,
      comment: assignForm.comment || undefined,
    });
    message.success('指派成功');
    assignModalVisible.value = false;
    onRefresh();
  } catch {
    // 拦截器已提示，禁止前端成功提示掩盖 PG 写入失败
  } finally {
    assignLoading.value = false;
  }
}

const rectifyModalVisible = ref(false);
const rectifyLoading = ref(false);
const rectifyTargetId = ref<number | null>(null);
const rectifyForm = reactive({
  correctorId: undefined as number | undefined,
  rectification: '',
  rectifyDate: '',
});

function openRectify(row: HazardApi.HazardItem) {
  rectifyTargetId.value = row.id;
  rectifyForm.correctorId = row.correctorId ?? undefined;
  rectifyForm.rectification = '';
  rectifyForm.rectifyDate = todayDash();
  rectifyModalVisible.value = true;
}

async function onConfirmRectify() {
  if (!rectifyTargetId.value) return;
  if (!rectifyForm.rectification) {
    message.warning('请输入整改结果');
    return;
  }
  rectifyLoading.value = true;
  try {
    await rectifyHazard(rectifyTargetId.value, {
      correctorId: rectifyForm.correctorId,
      rectification: rectifyForm.rectification,
      rectifyDate: rectifyForm.rectifyDate || undefined,
    });
    message.success('整改提交成功');
    rectifyModalVisible.value = false;
    onRefresh();
  } catch {
    // 拦截器已提示
  } finally {
    rectifyLoading.value = false;
  }
}

// FIX-09：受权限控制的复查（pass/fail）入口。
// 仅 pending_review + 专用权限码时可见（单一真相源见 ./actions.ts）；后端 requirePermission 双保险。
async function onReview(row: HazardApi.HazardItem, reviewResult: 'pass' | 'fail') {
  try {
    await reviewHazard(row.id, { reviewResult });
    message.success(reviewResult === 'pass' ? '复查通过，隐患已关闭' : '复查不合格，已回退整改');
    onRefresh();
  } catch {
    // 拦截器已提示
  }
}

// ===================== 详情抽屉（基本信息 + 关联风险 + 附件 + 版本履历） =====================
const detailDrawerVisible = ref(false);
const currentHazard = ref<HazardApi.HazardItem | null>(null);
const detailActiveTab = ref('info');
const relatedRisk = ref<HazardApi.RelatedRisk | null>(null);
const relatedRiskLoading = ref(false);
const attachmentList = ref<HazardAttachment[]>([]);
const attachmentLoading = ref(false);
const versionList = ref<HazardVersionRecord[]>([]);
const versionLoading = ref(false);
const employeeNameMap = ref<Record<number, string>>({});

/** 员工 ID → 姓名批量回显（详情抽屉） */
async function resolveEmployeeNames(ids: (number | null | undefined)[]) {
  const uniq = Array.from(
    new Set(ids.filter((x): x is number => typeof x === 'number' && x > 0)),
  );
  if (!uniq.length) return;
  try {
    const res = await getEmployeeSelectorBatch(uniq);
    const map: Record<number, string> = {};
    (res || []).forEach((e) => {
      map[e.employee_id] = e.name;
    });
    employeeNameMap.value = { ...employeeNameMap.value, ...map };
  } catch {
    // 回显失败不阻断（兜底显示 fallback）
  }
}

function empName(id?: number | null, fallback?: string | null): string {
  if (id && employeeNameMap.value[id]) return employeeNameMap.value[id];
  return fallback || '-';
}

function openView(row: HazardApi.HazardItem) {
  currentHazard.value = row;
  detailActiveTab.value = 'info';
  relatedRisk.value = null;
  attachmentList.value = [];
  versionList.value = [];
  detailDrawerVisible.value = true;
  fetchAttachments(row.id);
  fetchVersions(row.id);
  fetchRelatedRisk(row.id);
  resolveEmployeeNames([
    row.finderId,
    row.responsibleId,
    row.correctorId,
    row.reviewerId,
    (row as unknown as { checkerId?: number }).checkerId,
    (row as unknown as { fixerId?: number }).fixerId,
  ]);
}

async function fetchRelatedRisk(id: number) {
  relatedRiskLoading.value = true;
  try {
    relatedRisk.value = (await getRelatedRisk(id)) || null;
  } catch {
    relatedRisk.value = null;
  } finally {
    relatedRiskLoading.value = false;
  }
}

function handleNavigateToRisk(riskId: number) {
  if (!riskId) return;
  detailDrawerVisible.value = false;
  router.push({ path: '/risk/list', query: { highlightRiskId: String(riskId) } });
}

async function fetchAttachments(id: number) {
  attachmentLoading.value = true;
  try {
    attachmentList.value = (await getHazardAttachments(id)) || [];
  } catch {
    attachmentList.value = [];
  } finally {
    attachmentLoading.value = false;
  }
}

/** NUpload 自定义上传（naive-ui custom-request），与后端 uploadDocument.single('file') 对齐 */
function handleUploadRequest({
  file,
  onFinish,
  onError,
}: {
  file: { file?: File | null };
  onFinish: () => void;
  onError: () => void;
}) {
  const raw = file.file;
  if (!raw || !currentHazard.value) {
    onError();
    return;
  }
  if (raw.size / 1024 / 1024 >= 5) {
    message.error('图片大小不能超过 5MB');
    onError();
    return;
  }
  uploadHazardAttachment(currentHazard.value.id, raw, { uploadedBy: 'admin' })
    .then(() => {
      message.success('上传成功');
      fetchAttachments(currentHazard.value!.id);
      onFinish();
    })
    .catch(() => {
      message.error('上传失败');
      onError();
    });
}

async function handleDownloadAttachment(record: HazardAttachment) {
  if (!currentHazard.value) return;
  try {
    const blob = await downloadHazardAttachment(currentHazard.value.id, record.id);
    const url = URL.createObjectURL(blob as Blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    message.error('附件下载失败或无权访问');
  }
}

async function handleDeleteAttachment(record: HazardAttachment) {
  if (!currentHazard.value) return;
  try {
    await deleteHazardAttachment(currentHazard.value.id, record.id);
    message.success('删除成功');
    fetchAttachments(currentHazard.value.id);
  } catch {
    // 拦截器已提示
  }
}

async function fetchVersions(id: number) {
  versionLoading.value = true;
  try {
    versionList.value = (await getHazardVersions(id)) || [];
  } catch {
    versionList.value = [];
  } finally {
    versionLoading.value = false;
  }
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatDateTime(date?: string | null): string {
  if (!date) return '-';
  const d = new Date(date);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const CHANGE_TYPE_TAG: Record<string, 'success' | 'info' | 'warning' | 'error' | 'default'> = {
  create: 'success',
  update: 'info',
  import: 'warning',
  revise: 'warning',
  delete: 'error',
};
const CHANGE_TYPE_LABEL: Record<string, string> = {
  create: '新增',
  update: '更新',
  import: '导入',
  revise: '修订',
  delete: '删除',
};

// ===================== 统计分析抽屉（getHazardStats 增强字段） =====================
const showStatistics = ref(false);
const statisticsActiveTab = ref('overview');

// ===================== 隐患提醒抽屉 =====================
const showReminders = ref(false);
const reminderActiveTab = ref('highRisk');
const highRiskList = ref<HazardApi.HazardItem[]>([]);
const overdueList = ref<
  (HazardApi.HazardItem & { responsibleName?: string; overdueDays?: number })[]
>([]);
const responsibleOverdueList = ref<ResponsibleOverdueItem[]>([]);

async function fetchReminders() {
  try {
    const [hr, od, rs] = await Promise.all([
      getHighRiskReminders(),
      getOverdueReminders(),
      getResponsibleOverdueAnalysis(),
    ]);
    highRiskList.value = hr.list || [];
    overdueList.value = od.list || [];
    responsibleOverdueList.value = (rs.list || []).map((r, i) => ({
      id: r.responsibleId ?? i + 1,
      ...r,
    }));
  } catch {
    // 拦截器已提示
  }
}

watch(showReminders, (val) => {
  if (val) fetchReminders();
});

// ===================== 抽屉/Modal 表格列定义 =====================
const attachmentColumns = ref<VxeTableGridColumns>([
  { title: '文件名', field: 'originalName', minWidth: 180, align: 'left', showOverflow: 'tooltip', slots: { default: 'originalName' } },
  { title: '版本', field: 'version', width: 130, align: 'center', slots: { default: 'version' } },
  { title: '大小', field: 'fileSize', width: 90, align: 'center', slots: { default: 'fileSize' } },
  { title: '上传人', field: 'uploadedBy', width: 100, align: 'center' },
  { title: '操作', field: 'action', width: 120, align: 'center', slots: { default: 'action' } },
]);

const versionColumns = ref<VxeTableGridColumns>([
  { title: '版本号', field: 'version', width: 90, align: 'center' },
  { title: '变更类型', field: 'changeType', width: 90, align: 'center', slots: { default: 'changeType' } },
  { title: '变更说明', field: 'changeSummary', minWidth: 160, align: 'left', showOverflow: 'tooltip' },
  { title: '操作人', field: 'changedBy', width: 100, align: 'center' },
  { title: '变更时间', field: 'createdAt', width: 150, align: 'center', slots: { default: 'createdAt' } },
]);

function rankColumns(name: string): VxeTableGridColumns {
  return [
    { title: '排名', type: 'seq', width: 60, align: 'center' },
    { title: name, field: name === '部门' ? 'departmentName' : name === '岗位' ? 'positionName' : 'region', minWidth: 120, align: 'left' },
    { title: '隐患数', field: 'total', width: 100, align: 'center' },
  ];
}

const repeatedColumns = ref<VxeTableGridColumns>([
  { title: '隐患描述', field: 'description', minWidth: 200, align: 'left', showOverflow: 'tooltip' },
  { title: '重复次数', field: 'repeatCount', width: 90, align: 'center' },
  { title: '首次发现', field: 'firstDiscovered', width: 120, align: 'center' },
  { title: '最近发现', field: 'lastDiscovered', width: 120, align: 'center' },
]);

const highRiskColumns = ref<VxeTableGridColumns>([
  { title: '隐患描述', field: 'description', minWidth: 200, align: 'left', showOverflow: 'tooltip' },
  { title: '风险等级', field: 'riskLevel', width: 90, align: 'center', slots: { default: 'riskLevel' } },
  { title: '位置', field: 'location', width: 130, align: 'left', showOverflow: 'tooltip' },
  { title: '状态', field: 'status', width: 90, align: 'center', slots: { default: 'status' } },
]);

const overdueColumns = ref<VxeTableGridColumns>([
  { title: '隐患描述', field: 'description', minWidth: 200, align: 'left', showOverflow: 'tooltip' },
  { title: '责任人', field: 'responsibleName', width: 120, align: 'center' },
  { title: '超期天数', field: 'overdueDays', width: 100, align: 'center', slots: { default: 'overdueDays' } },
  { title: '状态', field: 'status', width: 90, align: 'center', slots: { default: 'status' } },
]);

const responsibleColumns = ref<VxeTableGridColumns>([
  { title: '责任人', field: 'responsibleName', minWidth: 120, align: 'left' },
  { title: '部门', field: 'department', width: 120, align: 'left', showOverflow: 'tooltip' },
  { title: '岗位', field: 'position', width: 120, align: 'left', showOverflow: 'tooltip' },
  { title: '隐患总数', field: 'totalHazards', width: 90, align: 'center' },
  { title: '已关闭', field: 'closedHazards', width: 90, align: 'center' },
  { title: '超期数', field: 'overdueHazards', width: 90, align: 'center', slots: { default: 'overdueHazards' } },
]);

// ===================== 表格列 =====================
const hazardColumns = ref<VxeTableGridColumns>([
  { title: '序号', field: '_index', type: 'seq', width: 60, align: 'center' },
  { title: '隐患描述', field: 'description', minWidth: 260, align: 'center', showOverflow: 'tooltip' },
  { title: '整改措施', field: 'measure', minWidth: 220, align: 'center', showOverflow: 'tooltip' },
  // D 线：所属单位来自后端 hse_org_unit 组织归属（orgUnitName），空值显示 '-'，不做前端补位
  { title: '所属单位', field: 'orgUnitName', minWidth: 140, align: 'center', slots: { default: 'orgUnitName' } },
  { title: '隐患位置', field: 'location', minWidth: 110, align: 'center', showOverflow: 'tooltip' },
  { title: '检查时间', field: 'checkDate', minWidth: 110, align: 'center', sortable: true, slots: { default: 'checkDate' } },
  { title: '整改期限(天)', field: 'deadlineDays', minWidth: 100, align: 'center' },
  { title: '到期提醒', field: 'expiryStatus', minWidth: 90, align: 'center', slots: { default: 'expiry' } },
  { title: '状态', field: 'status', minWidth: 80, align: 'center', sortable: true, slots: { default: 'status' } },
  {
    title: '操作',
    field: 'action',
    width: 260,
    align: 'center',
    fixed: 'right',
    slots: { default: 'action' },
  },
]);

onMounted(() => {
  loadData();
  loadStats();
});

// ===================== P06 WP-C：统一底座隐患只读查询（v1） =====================
// 数据源：GET /api/hse/v1/hazard/list 与 GET /api/hse/v1/hazard/:id（server/routes/hseV1AdminRead.js）
// 仅 admin / hse_manager 有权限（后端 requireRole 把关）；本面板严格只读，无新增/编辑/删除按钮。
// legacy hazards 主表裁决未完成（BLOCKED_BUSINESS_DECISION）：显著提示 + 展示接口 source 字段。
const V1_HAZARD_STATUS_OPTIONS = [
  { label: '发现（discovered）', value: 'discovered' },
  { label: '整改中（processing）', value: 'processing' },
  { label: '待复查（pending_review）', value: 'pending_review' },
  { label: '已关闭（closed）', value: 'closed' },
];
const V1_HAZARD_STATUS_LABEL: Record<string, string> = {
  discovered: '发现',
  processing: '整改中',
  pending_review: '待复查',
  closed: '已关闭',
};

const v1HazardLoading = ref(false);
const v1HazardLoaded = ref(false);
const v1HazardRows = ref<HseV1Api.HazardRow[]>([]);
const v1HazardTotal = ref(0);
const v1HazardPage = ref(1);
const v1HazardPageSize = ref(20);
const v1HazardSource = ref('');
const v1HazardError = ref('');
const v1HazardForbidden = ref(false);
const v1HazardForm = reactive({
  status: null as string | null,
  from: null as string | null,
  to: null as string | null,
});

function readV1ErrStatus(err: any): number {
  const candidates = [
    err?.code,
    err?.status,
    err?.response?.status,
    err?.response?.data?.code,
  ];
  for (const c of candidates) {
    const n =
      typeof c === 'number' || (typeof c === 'string' && /^\d+$/.test(c))
        ? Number(c)
        : NaN;
    if (Number.isFinite(n) && n >= 100 && n < 600) return n;
  }
  return NaN;
}

function extractV1HazardError(err: any): { forbidden: boolean; message: string } {
  const status = readV1ErrStatus(err);
  const forbidden = status === 403;
  const rawMsg = err?.message || err?.response?.data?.message || '';
  const codePrefix = err?.errorCode ? `${err.errorCode}：` : '';
  return {
    forbidden,
    message: `${codePrefix}${rawMsg || (forbidden ? '权限不足（HTTP 403）' : '请求失败，请稍后重试')}`,
  };
}

function fmtV1HazardDate(v: unknown): string {
  if (!v) return '-';
  const m = String(v).match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : String(v);
}

function fmtV1HazardTime(v: unknown): string {
  if (!v) return '-';
  return String(v).replace('T', ' ').slice(0, 19);
}

async function loadV1Hazards() {
  v1HazardLoading.value = true;
  v1HazardError.value = '';
  v1HazardForbidden.value = false;
  try {
    const params: Record<string, any> = {
      page: v1HazardPage.value,
      pageSize: v1HazardPageSize.value,
    };
    if (v1HazardForm.status) params.status = v1HazardForm.status;
    if (v1HazardForm.from) params.from = v1HazardForm.from;
    if (v1HazardForm.to) params.to = v1HazardForm.to;
    const res = await getHseV1HazardList(params);
    v1HazardRows.value = res?.rows ?? [];
    v1HazardTotal.value = Number(res?.total ?? 0);
    v1HazardSource.value = res?.source || '';
    v1HazardLoaded.value = true;
  } catch (err: any) {
    v1HazardRows.value = [];
    v1HazardTotal.value = 0;
    v1HazardSource.value = '';
    v1HazardLoaded.value = true;
    const info = extractV1HazardError(err);
    v1HazardForbidden.value = info.forbidden;
    v1HazardError.value = info.forbidden ? '' : info.message;
  } finally {
    v1HazardLoading.value = false;
  }
}

function searchV1Hazards() {
  v1HazardPage.value = 1;
  loadV1Hazards();
}

function resetV1Hazards() {
  v1HazardForm.status = null;
  v1HazardForm.from = null;
  v1HazardForm.to = null;
  searchV1Hazards();
}

function onV1HazardPageChange(p: number) {
  v1HazardPage.value = p;
  loadV1Hazards();
}

function onV1HazardPageSizeChange(ps: number) {
  v1HazardPageSize.value = ps;
  v1HazardPage.value = 1;
  loadV1Hazards();
}

const v1HazardRowKey = (row: HseV1Api.HazardRow) => row.id;

const v1HazardDetailOpen = ref(false);
const v1HazardDetailLoading = ref(false);
const v1HazardDetailError = ref('');
const v1HazardDetail = ref<HseV1Api.HazardRow | null>(null);

async function openV1HazardDetail(id: number) {
  v1HazardDetailOpen.value = true;
  v1HazardDetailLoading.value = true;
  v1HazardDetailError.value = '';
  v1HazardDetail.value = null;
  try {
    v1HazardDetail.value = await getHseV1HazardDetail(id);
  } catch (err: any) {
    const info = extractV1HazardError(err);
    v1HazardDetailError.value = info.forbidden ? '403 无权限查看该隐患详情' : info.message;
  } finally {
    v1HazardDetailLoading.value = false;
  }
}

const v1HazardColumns: DataTableColumns<HseV1Api.HazardRow> = [
  { title: 'ID', key: 'id', width: 80 },
  { title: '隐患描述', key: 'description', minWidth: 200, ellipsis: { tooltip: true } },
  {
    title: '隐患日期',
    key: 'hazard_date',
    width: 115,
    render: (row) => fmtV1HazardDate(row.hazard_date),
  },
  { title: '类型', key: 'hazard_type', width: 110 },
  { title: '风险等级', key: 'risk_level', width: 100 },
  { title: '位置', key: 'location', minWidth: 130, ellipsis: { tooltip: true } },
  {
    title: '状态',
    key: 'status',
    width: 120,
    render: (row) => `${V1_HAZARD_STATUS_LABEL[row.status] || row.status}（${row.status}）`,
  },
  {
    title: '操作（只读）',
    key: 'v1Action',
    width: 100,
    fixed: 'right',
    render: (row) =>
      h(
        NButton,
        {
          size: 'small',
          type: 'primary',
          quaternary: true,
          onClick: () => openV1HazardDetail(row.id),
        },
        { default: () => '查看详情' },
      ),
  },
];

onMounted(() => {
  loadV1Hazards();
});
</script>

<template>
  <HsePageLayout
    :description="$t('page.hse.hazardsDesc')"
    :title="$t('page.hse.hazards')"
  >
    <template #extra>
      <HseActionBar
        :actions="actionState"
        @refresh="onRefresh"
        @download-template="onImportTemplate"
        @import="() => (importOpen = true)"
        @export="onExport"
        @create="openCreate"
      />
      <NButton
        v-if="canViewHazardStats"
        size="small"
        @click="showStatistics = true"
      >
        <template #icon>
          <IconifyIcon icon="lucide:bar-chart-3" :size="16" />
        </template>
        统计分析
      </NButton>
      <NButton
        v-if="can('hse:hazard:warning:view')"
        size="small"
        @click="showReminders = true"
      >
        <template #icon>
          <IconifyIcon icon="lucide:bell" :size="16" />
        </template>
        隐患提醒
      </NButton>
    </template>

    <!-- 统计卡（点击可快速筛选）；缺少统计权限时不展示真实统计值 -->
    <NAlert
      v-if="!canViewHazardStats"
      type="info"
      :bordered="false"
      class="mb-4"
    >
      当前角色无隐患统计权限（hse:hazard:statistics:view），统计卡片不展示真实统计结果。
    </NAlert>
    <!-- 统计失败时明确标识，不用 0 伪装 -->
    <HseAsyncNotice
      v-if="canViewHazardStats && (statsState.status === 'forbidden' || statsState.status === 'unavailable')"
      class="mb-3"
      :status="statsState.status"
      :error="statsState.error"
      :show-empty="false"
      @retry="loadStats"
    />
    <div v-if="canViewHazardStats" class="mb-4 grid grid-cols-3 gap-3 md:grid-cols-6">
      <NCard :bordered="false" class="cursor-pointer transition-shadow hover:shadow-md" @click="onStatCardClick({})">
        <NStatistic label="隐患总数" :value="statValue(stats.total)" />
      </NCard>
      <NCard :bordered="false" class="cursor-pointer transition-shadow hover:shadow-md" @click="onStatCardClick({ status: 'discovered' })">
        <NStatistic label="待整改" :value="statValue(stats.discovered)" />
      </NCard>
      <NCard :bordered="false" class="cursor-pointer transition-shadow hover:shadow-md" @click="onStatCardClick({ status: 'processing' })">
        <NStatistic label="整改中" :value="statValue(stats.processing)" />
      </NCard>
      <NCard :bordered="false" class="cursor-pointer transition-shadow hover:shadow-md" @click="onStatCardClick({ status: 'pending_review' })">
        <NStatistic label="待复查" :value="statValue(stats.pendingReview)" />
      </NCard>
      <NCard :bordered="false" class="cursor-pointer transition-shadow hover:shadow-md" @click="onStatCardClick({ status: 'closed' })">
        <NStatistic label="已关闭" :value="statValue(stats.closed)" />
      </NCard>
      <NCard :bordered="false" class="cursor-pointer transition-shadow hover:shadow-md" @click="onStatCardClick({ riskLevel: '重大' })">
        <NStatistic label="重大隐患" :value="statValue(stats.highRisk)" />
      </NCard>
    </div>

    <!-- 搜索 -->
    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput
          v-model:value="searchForm.keyword"
          placeholder="隐患描述 / 位置"
          clearable
          @keyup.enter="onSearch"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.hazardType"
          placeholder="隐患类型"
          clearable
          :options="HAZARD_TYPE_OPTIONS"
          @update:value="onSearch"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.riskLevel"
          placeholder="风险等级"
          clearable
          :options="RISK_LEVEL_OPTIONS"
          @update:value="onSearch"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.status"
          placeholder="状态"
          clearable
          :options="STATUS_OPTIONS"
          @update:value="onSearch"
        />
      </NGi>
    </HseSearchPanel>

    <!-- 列表失败：明确区分无权限 / 接口不可用，不伪装为空列表 -->
    <HseAsyncNotice
      v-if="isListFailure"
      class="mb-3"
      :status="listState.status"
      :error="listState.error"
      :show-empty="false"
      @retry="loadData"
    />

    <!-- 表格 -->
    <HseDataGrid
      v-else
      :columns="hazardColumns"
      :data="data"
      :loading="loading"
      :pager="true"
      :total="total"
      @page-change="onPageChange"
      @sort-change="onSortChange"
    >
      <template #checkDate="{ row }">
        {{ formatDate(row.checkDate) }}
      </template>
      <template #orgUnitName="{ row }">
        {{ row.orgUnitName || '-' }}
      </template>
      <template #expiry="{ row }">
        <HseStatusTag :type="EXPIRY_TAG[row.expiryStatus || 'unknown'] || 'neutral'">
          {{ EXPIRY_LABEL[row.expiryStatus || 'unknown'] || '未知' }}
        </HseStatusTag>
      </template>
      <template #status="{ row }">
        <HseStatusTag :type="STATUS_TAG[row.status || ''] || 'neutral'">
          {{ STATUS_LABEL[row.status || ''] || row.status || '-' }}
        </HseStatusTag>
      </template>
      <template #action="{ row }">
        <NSpace justify="center" :size="4" :wrap-item="false">
          <NButton size="small" type="primary" quaternary @click="openView(row)">
            查看
          </NButton>
          <NButton
            v-if="getHazardActionVisibility(row.status).canEdit && canUpdateHazard"
            size="small"
            type="primary"
            quaternary
            @click="openEdit(row)"
          >
            编辑
          </NButton>
          <NButton
            v-if="row.status === 'discovered' && canUpdateHazard"
            size="small"
            type="primary"
            quaternary
            @click="openAssign(row)"
          >
            指派
          </NButton>
          <NButton
            v-if="row.status === 'processing' && canUpdateHazard"
            size="small"
            type="primary"
            quaternary
            @click="openRectify(row)"
          >
            整改
          </NButton>
          <!-- R28：统一 PG 状态机中整改提交即进入待复查，复查通过由统一 review 接口直接关闭 -->
          <NPopconfirm
            v-if="getHazardActionVisibility(row.status).canReviewWrite"
            @positive-click="onReview(row, 'pass')"
          >
            <template #trigger>
              <NButton size="small" type="warning" quaternary>复查通过</NButton>
            </template>
            确认复查通过？通过后隐患将直接关闭并写入审计。
          </NPopconfirm>
          <NPopconfirm
            v-if="getHazardActionVisibility(row.status).canReviewWrite"
            @positive-click="onReview(row, 'fail')"
          >
            <template #trigger>
              <NButton size="small" type="warning" quaternary>复查不合格</NButton>
            </template>
            确认复查不合格？将回退“整改中”重新整改。
          </NPopconfirm>
          <NButton
            v-if="(!canUpdateHazard || row.status === 'closed') && !getHazardActionVisibility(row.status).canReviewWrite"
            size="small"
            quaternary
            disabled
            title="该状态只读：待复查 / 已关闭 / 异常状态不允许普通编辑"
          >
            只读
          </NButton>
          <NPopconfirm
            v-if="getHazardActionVisibility(row.status).canDelete && canDeleteHazard"
            @positive-click="onDelete(row)"
          >
            <template #trigger>
              <NButton size="small" type="error" quaternary>删除</NButton>
            </template>
            确定删除该隐患记录吗？（仅未整改状态可删除）
          </NPopconfirm>
        </NSpace>
      </template>
    </HseDataGrid>

    <!-- 新增 / 编辑 / 查看 弹窗 -->
    <NModal
      v-model:show="formOpen"
      :title="
        formMode === 'create'
          ? '新增隐患'
          : formMode === 'edit'
            ? '编辑隐患'
            : '隐患详情'
      "
      preset="card"
      style="width: 720px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm :disabled="formMode === 'view'" label-placement="top">
        <div class="grid grid-cols-2 gap-x-4">
          <NFormItem label="隐患类型">
            <NSelect
              v-model:value="formModel.hazardType"
              placeholder="请选择"
              :options="HAZARD_TYPE_OPTIONS"
            />
          </NFormItem>
          <NFormItem label="风险等级">
            <NSelect
              v-model:value="formModel.riskLevel"
              placeholder="请选择"
              :options="RISK_LEVEL_OPTIONS"
            />
          </NFormItem>
          <NFormItem label="隐患位置">
            <NInput v-model:value="formModel.location" placeholder="选填" />
          </NFormItem>
          <NFormItem label="整改期限(天)">
            <NInput
              :value="String(formModel.deadlineDays ?? 30)"
              placeholder="默认30天"
              @update:value="(v: string) => (formModel.deadlineDays = Number(v) || 30)"
            />
          </NFormItem>
          <NFormItem label="检查时间">
            <NInput v-model:value="formModel.checkDate" placeholder="YYYY-MM-DD" />
          </NFormItem>
          <NFormItem label="整改时间">
            <NInput v-model:value="formModel.fixDate" placeholder="YYYY-MM-DD（选填）" />
          </NFormItem>
        </div>
        <NFormItem label="隐患描述" required>
          <NInput
            v-model:value="formModel.description"
            type="textarea"
            :rows="3"
            placeholder="请输入隐患描述"
          />
        </NFormItem>
        <NFormItem label="整改措施">
          <NInput
            v-model:value="formModel.measure"
            type="textarea"
            :rows="2"
            placeholder="请输入整改措施"
          />
        </NFormItem>
        <NFormItem label="整改结果">
          <NInput
            v-model:value="formModel.rectification"
            type="textarea"
            :rows="2"
            placeholder="选填"
          />
        </NFormItem>
        <NFormItem label="备注">
          <NInput
            v-model:value="formModel.remark"
            type="textarea"
            :rows="2"
            placeholder="选填"
          />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="formOpen = false">关闭</NButton>
          <NButton
            v-if="
              formMode !== 'view' &&
              (formMode === 'edit' ? canUpdateHazard : canCreateHazard)
            "
            type="primary"
            :loading="formLoading"
            @click="onSubmit"
          >
            保存
          </NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 通用导入（hazard 模块） -->
    <HseImportDialog
      v-model:open="importOpen"
      title="导入隐患数据"
      :preview-columns="importPreviewColumns"
      :preview-data="importPreviewData"
      :preview-error="importPreviewError"
      :confirming="importConfirming"
      :result="importResult"
      @download-template="onImportTemplate"
      @upload="onImportUpload"
      @confirm="onImportConfirm"
      @close="onImportDialogClose"
    />

    <!-- 指派整改 Modal（统一 PG 写服务） -->
    <NModal
      v-model:show="assignModalVisible"
      title="指派整改责任人"
      preset="card"
      style="width: 600px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm label-placement="top">
        <NFormItem label="整改责任人" required>
          <NSelect
            v-model:value="assignForm.assigneeEmployeeId"
            placeholder="搜索并选择整改责任人"
            clearable
            filterable
            remote
            :options="employeeSelectOptions"
            :loading="empLoading"
            @search="handleEmpSearch"
          />
        </NFormItem>
        <NFormItem label="整改期限（天）">
          <NInputNumber v-model:value="assignForm.deadlineDays" :min="1" :max="365" placeholder="可选" />
        </NFormItem>
        <NFormItem label="指派说明">
          <NInput v-model:value="assignForm.comment" type="textarea" :rows="2" placeholder="可选" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="assignModalVisible = false">取消</NButton>
          <NButton type="primary" :loading="assignLoading" @click="onConfirmAssign">
            确认指派
          </NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 整改提交 Modal -->
    <NModal
      v-model:show="rectifyModalVisible"
      title="整改提交"
      preset="card"
      style="width: 640px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm label-placement="top">
        <NFormItem label="整改人">
          <NSelect
            v-model:value="rectifyForm.correctorId"
            placeholder="选择整改人"
            clearable
            filterable
            remote
            :options="employeeSelectOptions"
            :loading="empLoading"
            @search="handleEmpSearch"
          />
        </NFormItem>
        <NFormItem label="整改结果" required>
          <NInput
            v-model:value="rectifyForm.rectification"
            type="textarea"
            :rows="3"
            placeholder="请输入整改结果描述"
          />
        </NFormItem>
        <NFormItem label="整改日期">
          <NInput v-model:value="rectifyForm.rectifyDate" placeholder="YYYY-MM-DD" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="rectifyModalVisible = false">取消</NButton>
          <NButton type="primary" :loading="rectifyLoading" @click="onConfirmRectify">
            提交
          </NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- HSE-DESKTOP-HAZARD-WORKFLOW-UI-BOUNDARY-01：复查确认与关闭隐患 Modal 已整体移除——
         正式复查授权确认前页面不提供真实复查写入 / 直接关闭入口（后端同步 fail-closed）。 -->


    <!-- 隐患详情抽屉（基本信息 + 关联风险 + 附件 + 版本履历） -->
    <NDrawer v-model:show="detailDrawerVisible" :width="760">
      <NDrawerContent v-if="currentHazard" title="隐患详情" closable>
        <NTabs v-model:value="detailActiveTab" type="line">
          <NTabPane name="info" tab="基本信息">
            <NDescriptions :column="1" bordered label-placement="left" size="small">
              <NDescriptionsItem label="隐患类型">
                {{ currentHazard.hazardType || '-' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="风险等级">
                <HseStatusTag
                  v-if="currentHazard.riskLevel"
                  :type="RISK_TAG[currentHazard.riskLevel] || 'neutral'"
                >
                  {{ currentHazard.riskLevel }}
                </HseStatusTag>
                <span v-else>-</span>
              </NDescriptionsItem>
              <NDescriptionsItem label="隐患状态">
                <HseStatusTag :type="STATUS_TAG[currentHazard.status || ''] || 'neutral'">
                  {{ STATUS_LABEL[currentHazard.status || ''] || currentHazard.status || '-' }}
                </HseStatusTag>
              </NDescriptionsItem>
              <NDescriptionsItem label="隐患描述">
                {{ currentHazard.description }}
              </NDescriptionsItem>
              <NDescriptionsItem label="整改措施">
                {{ currentHazard.measure || '-' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="隐患位置">
                {{ currentHazard.location || '-' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="检查时间">
                {{ formatDate(currentHazard.checkDate) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="整改期限">
                {{ currentHazard.deadlineDays || 30 }}天
              </NDescriptionsItem>
              <NDescriptionsItem label="发现人">
                {{ empName(currentHazard.finderId) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="责任人">
                {{ empName(currentHazard.responsibleId) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="整改人">
                {{ empName(currentHazard.correctorId) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="复查人">
                {{ empName(currentHazard.reviewerId) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="检查人员">
                {{ empName(currentHazard.checkerId, currentHazard.checker) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="整改人员">
                {{ empName(currentHazard.fixerId, currentHazard.fixer) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="整改时间">
                {{ formatDate(currentHazard.fixDate) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="整改结果">
                {{ currentHazard.rectification || '-' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="复查时间">
                {{ formatDate(currentHazard.reviewDate) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="复查结果">
                <NTag v-if="currentHazard.reviewResult" :type="currentHazard.reviewResult === 'pass' ? 'success' : 'error'">
                  {{ currentHazard.reviewResult === 'pass' ? '合格' : '不合格' }}
                </NTag>
                <span v-else>-</span>
              </NDescriptionsItem>
              <NDescriptionsItem label="到期提醒">
                <HseStatusTag :type="EXPIRY_TAG[currentHazard.expiryStatus || 'unknown'] || 'neutral'">
                  {{ EXPIRY_LABEL[currentHazard.expiryStatus || 'unknown'] || '未知' }}
                </HseStatusTag>
              </NDescriptionsItem>
              <NDescriptionsItem v-if="currentHazard.remark" label="备注">
                {{ currentHazard.remark }}
              </NDescriptionsItem>
            </NDescriptions>

            <!-- 关联风险联动 -->
            <div class="mt-4 rounded border border-dashed border-gray-300 p-3">
              <div class="mb-2 flex items-center gap-1 text-sm font-medium">
                <IconifyIcon icon="lucide:link" :size="14" />
                <span>关联风险点</span>
              </div>
              <template v-if="relatedRiskLoading">
                <span class="text-xs text-gray-400">加载中...</span>
              </template>
              <template v-else-if="relatedRisk">
                <div class="space-y-1 text-sm">
                  <div class="flex items-center gap-2">
                    <span class="text-gray-500">风险名称：</span>
                    <NButton size="tiny" type="primary" quaternary @click="handleNavigateToRisk(relatedRisk!.id)">
                      {{ relatedRisk.name }}
                    </NButton>
                    <HseStatusTag :type="RISK_TAG[relatedRisk.level] || 'neutral'">
                      {{ relatedRisk.level }}
                    </HseStatusTag>
                  </div>
                  <div>
                    <span class="text-gray-500">风险位置：</span>{{ relatedRisk.location || '-' }}
                  </div>
                  <div>
                    <span class="text-gray-500">管控措施：</span>{{ relatedRisk.measures || '-' }}
                  </div>
                  <div>
                    <span class="text-gray-500">最近排查：</span>{{ formatDate(relatedRisk.lastHazardCheckDate) }}
                  </div>
                  <div>
                    <span class="text-gray-500">隐患数：</span>
                    <NTag size="small" type="warning">{{ relatedRisk.hazardCount || 0 }}</NTag>
                  </div>
                </div>
              </template>
              <template v-else>
                <span class="text-xs text-gray-400">暂无关联风险点</span>
              </template>
            </div>
          </NTabPane>

          <NTabPane name="attachments" tab="附件列表">
            <div class="mb-3 flex items-center gap-2">
              <NUpload
                v-if="canCreateHazard"
                :show-file-list="false"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                :custom-request="handleUploadRequest"
              >
                <NButton size="small" type="primary">
                  <template #icon>
                    <IconifyIcon icon="lucide:upload" :size="14" />
                  </template>
                  上传附件
                </NButton>
              </NUpload>
              <span class="text-xs text-gray-400">支持 PDF/Word/Excel/图片，单文件不超过 10MB</span>
            </div>
            <HseDataGrid
              v-if="attachmentList.length"
              :columns="attachmentColumns"
              :data="attachmentList"
              :loading="attachmentLoading"
            >
              <template #originalName="{ row }">
                <NButton size="tiny" type="primary" quaternary @click="handleDownloadAttachment(row)">
                  {{ row.originalName }}
                </NButton>
              </template>
              <template #fileSize="{ row }">
                {{ formatFileSize(row.fileSize) }}
              </template>
              <template #version="{ row }">
                <NTag v-if="row.isLatest" size="small" type="info">
                  v{{ row.version }}（最新）
                </NTag>
                <NTag v-else size="small">v{{ row.version }}</NTag>
              </template>
              <template #action="{ row }">
                <NSpace>
                  <NButton size="tiny" type="primary" quaternary @click="handleDownloadAttachment(row)">
                    下载
                  </NButton>
                  <NPopconfirm
                    v-if="canDeleteHazard && row.canDelete !== false && row.id > 0"
                    @positive-click="handleDeleteAttachment(row)"
                  >
                    <template #trigger>
                      <NButton size="tiny" type="error" quaternary>删除</NButton>
                    </template>
                    确定删除该附件吗？
                  </NPopconfirm>
                </NSpace>
              </template>
            </HseDataGrid>
            <NEmpty v-else description="暂无附件" />
          </NTabPane>

          <NTabPane name="versions" tab="历史版本">
            <HseDataGrid
              v-if="versionList.length"
              :columns="versionColumns"
              :data="versionList"
              :loading="versionLoading"
            >
              <template #changeType="{ row }">
                <NTag size="small" :type="CHANGE_TYPE_TAG[row.changeType] || 'default'">
                  {{ CHANGE_TYPE_LABEL[row.changeType] || row.changeType }}
                </NTag>
              </template>
              <template #createdAt="{ row }">
                {{ formatDateTime(row.createdAt) }}
              </template>
            </HseDataGrid>
            <NEmpty v-else description="暂无版本记录" />
          </NTabPane>
        </NTabs>
      </NDrawerContent>
    </NDrawer>

    <!-- 隐患统计分析抽屉 -->
    <NDrawer v-model:show="showStatistics" :width="820">
      <NDrawerContent title="隐患统计分析" closable>
        <HseAsyncNotice
          v-if="statsState.status === 'forbidden' || statsState.status === 'unavailable'"
          class="mb-3"
          :status="statsState.status"
          :error="statsState.error"
          :show-empty="false"
          @retry="loadStats"
        />
        <NTabs v-model:value="statisticsActiveTab" type="line">
          <NTabPane name="overview" tab="总体概览">
            <div class="grid grid-cols-3 gap-3">
              <NCard :bordered="false" class="text-center">
                <div class="text-2xl font-semibold">{{ statValue(stats.total) }}</div>
                <div class="text-xs text-gray-500">隐患总数</div>
              </NCard>
              <NCard :bordered="false" class="text-center">
                <div class="text-2xl font-semibold text-blue-500">{{ statValue(stats.discovered) }}</div>
                <div class="text-xs text-gray-500">待整改</div>
              </NCard>
              <NCard :bordered="false" class="text-center">
                <div class="text-2xl font-semibold text-orange-500">{{ statValue(stats.processing) }}</div>
                <div class="text-xs text-gray-500">整改中</div>
              </NCard>
              <NCard :bordered="false" class="text-center">
                <div class="text-2xl font-semibold text-cyan-500">{{ statValue(stats.pendingReview) }}</div>
                <div class="text-xs text-gray-500">待复查</div>
              </NCard>
              <NCard :bordered="false" class="text-center">
                <div class="text-2xl font-semibold text-green-500">{{ statValue(stats.closed) }}</div>
                <div class="text-xs text-gray-500">已关闭</div>
              </NCard>
              <NCard :bordered="false" class="text-center">
                <div class="text-2xl font-semibold text-red-500">{{ statValue(stats.highRisk) }}</div>
                <div class="text-xs text-gray-500">重大隐患</div>
              </NCard>
            </div>
          </NTabPane>
          <NTabPane name="department" tab="部门排行">
            <HseDataGrid
              v-if="stats.byDepartment.length"
              :columns="rankColumns('部门')"
              :data="stats.byDepartment"
            />
            <NEmpty v-else description="暂无数据" />
          </NTabPane>
          <NTabPane name="position" tab="岗位排行">
            <HseDataGrid
              v-if="stats.byPosition.length"
              :columns="rankColumns('岗位')"
              :data="stats.byPosition"
            />
            <NEmpty v-else description="暂无数据" />
          </NTabPane>
          <NTabPane name="region" tab="区域排行">
            <HseDataGrid
              v-if="stats.byRegion.length"
              :columns="rankColumns('区域')"
              :data="stats.byRegion"
            />
            <NEmpty v-else description="暂无数据" />
          </NTabPane>
          <NTabPane name="repeated" tab="重复隐患">
            <HseDataGrid
              v-if="stats.repeatedHazards.length"
              :columns="repeatedColumns"
              :data="stats.repeatedHazards"
            />
            <NEmpty v-else description="暂无数据" />
          </NTabPane>
        </NTabs>
      </NDrawerContent>
    </NDrawer>

    <!-- 隐患提醒抽屉 -->
    <NDrawer v-model:show="showReminders" :width="760">
      <NDrawerContent title="隐患提醒" closable>
        <NTabs v-model:value="reminderActiveTab" type="line">
          <NTabPane name="highRisk" tab="重大隐患">
            <HseDataGrid
              v-if="highRiskList.length"
              :columns="highRiskColumns"
              :data="highRiskList"
            >
              <template #riskLevel="{ row }">
                <HseStatusTag :type="RISK_TAG[row.riskLevel] || 'neutral'">
                  {{ row.riskLevel }}
                </HseStatusTag>
              </template>
              <template #status="{ row }">
                <HseStatusTag :type="STATUS_TAG[row.status || ''] || 'neutral'">
                  {{ STATUS_LABEL[row.status || ''] || row.status || '-' }}
                </HseStatusTag>
              </template>
            </HseDataGrid>
            <NEmpty v-else description="暂无重大隐患" />
          </NTabPane>
          <NTabPane name="overdue" tab="超期隐患">
            <HseDataGrid
              v-if="overdueList.length"
              :columns="overdueColumns"
              :data="overdueList"
            >
              <template #overdueDays="{ row }">
                <span class="text-red-500">{{ row.overdueDays }}天</span>
              </template>
              <template #status="{ row }">
                <HseStatusTag :type="STATUS_TAG[row.status || ''] || 'neutral'">
                  {{ STATUS_LABEL[row.status || ''] || row.status || '-' }}
                </HseStatusTag>
              </template>
            </HseDataGrid>
            <NEmpty v-else description="暂无超期隐患" />
          </NTabPane>
          <NTabPane name="responsible" tab="责任人超期统计">
            <HseDataGrid
              v-if="responsibleOverdueList.length"
              :columns="responsibleColumns"
              :data="responsibleOverdueList"
            >
              <template #overdueHazards="{ row }">
                <span class="text-red-500">{{ row.overdueHazards }}</span>
              </template>
            </HseDataGrid>
            <NEmpty v-else description="暂无数据" />
          </NTabPane>
        </NTabs>
      </NDrawerContent>
    </NDrawer>

    <!-- P06 WP-C：统一底座隐患只读查询（v1 · /api/hse/v1/hazard/list）——严格只读，无新增/编辑/删除 -->
    <section class="hse-v1-hazard-panel" data-testid="hse-v1-hazard-panel">
      <div class="hse-v1-panel-head">
        <div class="flex items-center flex-wrap gap-2">
          <span class="hse-v1-panel-title">统一底座隐患只读查询（v1 · /api/hse/v1/hazard/list）</span>
          <NTag size="small" type="warning" :bordered="false">只读 · 仅 admin / hse_manager</NTag>
          <NTag v-if="v1HazardSource" size="small" type="info" :bordered="false">
            source: {{ v1HazardSource }}
          </NTag>
        </div>
        <NSpace>
          <NButton size="small" :loading="v1HazardLoading" @click="loadV1Hazards">刷新</NButton>
        </NSpace>
      </div>

      <NAlert type="warning" :bordered="false" class="mb-3" data-testid="hse-v1-hazard-source-warning">
        <strong>HSE-R30 已锁定 public.hazards 为唯一正式隐患业务主表，本面板数据直接来自统一 PostgreSQL 隐患底座</strong>
        <div class="mt-1 text-xs">
          接口返回 source：<code>{{ v1HazardSource || 'hazards_unified_master（待加载返回）' }}</code>；本面板仅提供统一隐患业务读写入口，不提供物理删除或飞书写入回退。
        </div>
      </NAlert>

      <NSpace class="mb-3" wrap align="center">
        <NSelect
          v-model:value="v1HazardForm.status"
          :options="V1_HAZARD_STATUS_OPTIONS"
          placeholder="状态筛选（四态状态机）"
          clearable
          style="width: 220px"
        />
        <NDatePicker
          v-model:formatted-value="v1HazardForm.from"
          type="date"
          value-format="yyyy-MM-dd"
          clearable
          placeholder="开始日期（hazard_date ≥）"
          style="width: 210px"
        />
        <NDatePicker
          v-model:formatted-value="v1HazardForm.to"
          type="date"
          value-format="yyyy-MM-dd"
          clearable
          placeholder="结束日期（hazard_date ≤）"
          style="width: 210px"
        />
        <NButton type="primary" size="small" :loading="v1HazardLoading" @click="searchV1Hazards">
          查询
        </NButton>
        <NButton size="small" @click="resetV1Hazards">重置</NButton>
      </NSpace>

      <NSpin :show="v1HazardLoading">
        <NAlert
          v-if="v1HazardForbidden"
          type="error"
          title="403 无权限访问统一底座（v1）接口"
          :bordered="false"
        >
          统一底座管理端只读接口仅限 admin / hse_manager 角色访问（服务端 requireRole 拦截，HTTP 403）。当前账号无权限，上方原有业务页面功能不受本面板影响。
        </NAlert>
        <NAlert
          v-else-if="v1HazardError"
          type="error"
          title="统一底座数据加载失败（fail-closed，不以空列表冒充真实空数据）"
          :bordered="false"
        >
          <div>{{ v1HazardError }}</div>
          <NButton size="small" class="mt-2" @click="loadV1Hazards">重试</NButton>
        </NAlert>
        <template v-else>
          <NDataTable
            v-if="v1HazardRows.length"
            :columns="v1HazardColumns"
            :data="v1HazardRows"
            :row-key="v1HazardRowKey"
            :pagination="false"
            size="small"
            :scroll-x="1150"
          />
          <NEmpty
            v-else-if="v1HazardLoaded && !v1HazardLoading"
            description="暂无符合条件的 v1 隐患记录（真实查询空结果）"
            class="py-6"
          />
          <div v-else class="py-6 text-center text-sm text-gray-400">正在加载统一底座只读数据…</div>
        </template>
      </NSpin>

      <div
        v-if="!v1HazardForbidden && !v1HazardError"
        class="mt-3 flex items-center justify-between flex-wrap gap-2"
      >
        <span class="text-xs text-gray-500">
          服务端真实 total：{{ v1HazardTotal }} 条（已过滤软删 is_deleted=false，数据源：legacy hazards）
        </span>
        <NPagination
          :page="v1HazardPage"
          :page-size="v1HazardPageSize"
          :item-count="v1HazardTotal"
          :page-sizes="[10, 20, 50]"
          show-size-picker
          @update:page="onV1HazardPageChange"
          @update:page-size="onV1HazardPageSizeChange"
        />
      </div>
    </section>

    <NModal
      v-model:show="v1HazardDetailOpen"
      preset="card"
      title="统一底座隐患详情（v1 · 只读）"
      style="width: 720px; max-width: 94vw"
    >
      <NSpin :show="v1HazardDetailLoading">
        <NAlert v-if="v1HazardDetailError" type="error" :bordered="false">
          {{ v1HazardDetailError }}
        </NAlert>
        <template v-else-if="v1HazardDetail">
          <NAlert type="warning" :bordered="false" class="mb-3">
            当前数据来自 legacy hazards 表，正式主表尚未裁决，不代表数据迁移已完成（source：{{
              v1HazardDetail.source || v1HazardSource
            }}）
          </NAlert>
          <NDescriptions :column="2" bordered size="small">
            <NDescriptionsItem label="ID">{{ v1HazardDetail.id }}</NDescriptionsItem>
            <NDescriptionsItem label="状态">
              {{ V1_HAZARD_STATUS_LABEL[v1HazardDetail.status] || v1HazardDetail.status }}（{{
                v1HazardDetail.status
              }}）
            </NDescriptionsItem>
            <NDescriptionsItem label="隐患日期">{{ fmtV1HazardDate(v1HazardDetail.hazard_date) }}</NDescriptionsItem>
            <NDescriptionsItem label="隐患类型">{{ v1HazardDetail.hazard_type || '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="风险等级">{{ v1HazardDetail.risk_level || '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="位置">{{ v1HazardDetail.location || '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="责任人ID">{{ v1HazardDetail.responsible_id ?? '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="检查人ID">{{ v1HazardDetail.checker_id ?? '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="整改人ID">{{ v1HazardDetail.fixer_id ?? '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="期限(天)">{{ v1HazardDetail.deadline_days ?? '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="隐患描述" :span="2">{{ v1HazardDetail.description || '-' }}</NDescriptionsItem>
            <NDescriptionsItem label="创建时间" :span="2">{{ fmtV1HazardTime(v1HazardDetail.created_at) }}</NDescriptionsItem>
          </NDescriptions>
        </template>
      </NSpin>
    </NModal>
  </HsePageLayout>
</template>

<style scoped>
.hse-v1-hazard-panel {
  margin-top: 16px;
  padding: 14px 16px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
}
.hse-v1-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.hse-v1-panel-title {
  font-size: 14px;
  font-weight: 600;
  color: #374151;
}
</style>
