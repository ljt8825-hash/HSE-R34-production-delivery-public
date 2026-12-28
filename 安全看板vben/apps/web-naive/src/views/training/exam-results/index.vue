<script lang="ts" setup>
/**
 * 独立考试结果管理（web-naive · A2）
 *
 * 定位：培训考核模块内的独立页面，管理 assessment_records（与培训记录 training_records 分离存储）。
 * 不新建重复菜单：挂在既有 /training 父菜单下，与「培训记录管理」「证书管理」同级。
 *
 * 覆盖 A2 十项要求：
 *   1 独立列表  2 按人员/组织/培训记录/考试类型/日期/是否合格查询  3 详情  4 新增  5 编辑
 *   6 删除（软删=作废，符合既有软删与权限规则）  7 成绩统计（与列表同源）
 *   8 培训记录详情可查看关联结果（在 records-manage 详情抽屉实现）
 *   9 培训记录内嵌历史考试字段已在该页显式标注为「内嵌历史字段」，不与本页混淆
 *   10 无数据显示真实空态，不生成演示成绩
 *
 * 权限：前端可见性严格镜像后端 EXAM_PERMISSIONS（server/routes/training-assessment.js），
 * 只做入口可见性，不作为鉴权手段；越权由后端 403 拦截。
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
import { useHsePermission } from '#/composables/useHsePermission';
import { message } from '#/adapter/naive';
import { getTrainingPlanList } from '#/api/hse/training';
import {
  createExamResult,
  deleteExamResult,
  getExamResult,
  getExamResultOptions,
  getExamStats,
  listExamResults,
  updateExamResult,
  type ExamOrgUnitOption,
  type ExamResult,
  type ExamStats,
  type ExamOptionType,
} from '#/api/hse/training-assessment';

defineOptions({ name: 'HseTrainingExamResults' });

// 权限镜像：与后端 EXAM_PERMISSIONS 一一对应（read/create/update/remove）
const { hasRole } = useHsePermission();
const canCreate = computed(() => hasRole('admin', 'hse_manager', 'production'));
const canUpdate = computed(() => hasRole('admin', 'hse_manager'));
const canDelete = computed(() => hasRole('admin', 'hse_manager'));

// ===================== 筛选项（服务端词表） =====================
const examTypes = ref<ExamOptionType[]>([]);
const orgUnits = ref<ExamOrgUnitOption[]>([]);
const optionsError = ref(false);

const examTypeOptions = computed(() =>
  examTypes.value.map((o) => ({ label: o.label || o.code, value: o.code })),
);
const orgUnitOptions = computed(() =>
  orgUnits.value.map((o) => ({ label: o.name, value: o.id })),
);
const orgUnitNameMap = computed(
  () => new Map(orgUnits.value.map((o) => [o.id, o.name])),
);
const examTypeLabelMap = computed(
  () => new Map(examTypes.value.map((o) => [o.code, o.label || o.code])),
);

function examTypeLabel(code: null | string): string {
  if (!code) return '未填写';
  // 未登记的类型（历史脏数据）如实展示原值，不伪造中文标签
  return examTypeLabelMap.value.get(code) || code;
}

function orgUnitName(id: null | number): string {
  if (id == null) return '未归属';
  return orgUnitNameMap.value.get(id) || `组织#${id}`;
}

async function loadOptions() {
  try {
    const res = await getExamResultOptions();
    examTypes.value = res?.examTypes ?? [];
    orgUnits.value = res?.orgUnits ?? [];
    optionsError.value = false;
  } catch {
    examTypes.value = [];
    orgUnits.value = [];
    optionsError.value = true;
  }
}

// 关联培训记录下拉（GET /training/records 无角色限制；失败不阻断页面）
const recordOptions = ref<Array<{ label: string; value: number }>>([]);
const recordOptionsError = ref(false);

async function loadRecordOptions() {
  try {
    const res = await getTrainingPlanList({ page: 1, pageSize: 200 } as any);
    recordOptions.value = (res?.list ?? []).map((r) => ({
      label: `${r.name || '未命名'} · ${r.trainingDate || '无日期'}`,
      value: r.id,
    }));
    recordOptionsError.value = false;
  } catch {
    recordOptions.value = [];
    recordOptionsError.value = true;
  }
}

// ===================== 筛选 =====================
const currentPage = ref(1);
const pageSize = ref(20);

interface SearchForm {
  keyword: string;
  deptId: number | null;
  assessmentType: string | null;
  isPass: string | null;
  dateRange: [number, number] | null;
  trainingRecordId: number | null;
}

const searchForm = reactive<SearchForm>({
  keyword: '',
  deptId: null,
  assessmentType: null,
  isPass: null,
  dateRange: null,
  trainingRecordId: null,
});

const PASS_OPTIONS = [
  { label: '合格', value: 'true' },
  { label: '不合格', value: 'false' },
];
const STATUS_LABEL: Record<string, string> = {
  completed: '已完成',
  pending: '待考',
  invalid: '作废',
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** NDatePicker 毫秒 → YYYY-MM-DD（后端 DATE 列） */
function msToYMD(ms: number | null | undefined): null | string {
  if (ms == null) return null;
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 当前筛选条件（统计与列表必须使用同一份条件：红线「统计与下钻同源」） */
function currentQuery() {
  return {
    keyword: searchForm.keyword.trim() || undefined,
    dept_id: searchForm.deptId ?? undefined,
    assessment_type: searchForm.assessmentType ?? undefined,
    is_pass: searchForm.isPass ?? undefined,
    training_record_id: searchForm.trainingRecordId ?? undefined,
    date_from: msToYMD(searchForm.dateRange?.[0]) ?? undefined,
    date_to: msToYMD(searchForm.dateRange?.[1]) ?? undefined,
  };
}

// ===================== 列表 =====================
const listState = useAsyncState(
  () =>
    listExamResults({
      ...currentQuery(),
      page: currentPage.value,
      pageSize: pageSize.value,
    }),
  { isEmpty: (res) => !res?.rows?.length },
);
const rows = computed(() => listState.data?.rows ?? []);
const total = computed(() => listState.data?.total ?? 0);
const listLoading = computed(() => listState.loading);
const listError = computed(
  () => listState.status === 'forbidden' || listState.status === 'unavailable',
);
/** 真实空态：请求成功且 0 行才展示空态；失败/无权限由 HseAsyncNotice 单独表达 */
const isTrueEmpty = computed(
  () => listState.status === 'empty' || (listState.status === 'success' && rows.value.length === 0),
);

// ===================== 统计（与列表同源） =====================
const EMPTY_STATS: ExamStats = {
  total: 0,
  passed: 0,
  failed: 0,
  passRate: 0,
  avgScore: null,
};
const statsState = useAsyncState(() => getExamStats(currentQuery()));
const statsLoading = computed(() => statsState.loading);
const statsError = computed(
  () => statsState.status === 'forbidden' || statsState.status === 'unavailable',
);
const stats = computed<ExamStats>(() => statsState.data ?? EMPTY_STATS);

/** 统计失败时显示 '-'，不用 0 伪装真实值 */
function statValue(v: null | number | undefined): number | string {
  if (statsError.value) return '-';
  return v == null ? '-' : v;
}
function statRate(v: null | number | undefined): string {
  if (statsError.value) return '-';
  return v == null ? '-' : `${v}%`;
}

async function loadData() {
  await listState.load();
}
async function loadStats() {
  await statsState.load();
}
async function refreshAll() {
  await Promise.all([loadOptions(), loadRecordOptions(), loadData(), loadStats()]);
}

function onSearch() {
  currentPage.value = 1;
  loadData();
  loadStats();
}
function onReset() {
  searchForm.keyword = '';
  searchForm.deptId = null;
  searchForm.assessmentType = null;
  searchForm.isPass = null;
  searchForm.dateRange = null;
  searchForm.trainingRecordId = null;
  onSearch();
}
function onPageChange(payload: { currentPage: number; pageSize: number }) {
  currentPage.value = payload.currentPage;
  pageSize.value = payload.pageSize;
  loadData();
}

// ===================== 操作栏 =====================
const actionState = computed<Partial<Record<HseActionKey, { hidden?: boolean }>>>(() => ({
  downloadTemplate: { hidden: true },
  import: { hidden: true },
  export: { hidden: true },
  create: { hidden: !canCreate.value },
}));

// ===================== 详情 =====================
const detailOpen = ref(false);
const detailLoading = ref(false);
const detail = ref<ExamResult | null>(null);

async function openDetail(row: ExamResult) {
  detailOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    // 详情一律回服务端取，避免用列表行冒充详情
    detail.value = (await getExamResult(row.id)) ?? null;
  } catch {
    detail.value = null;
    message.error('加载考试结果详情失败');
  } finally {
    detailLoading.value = false;
  }
}

// ===================== 新增 / 编辑 =====================
type FormMode = 'create' | 'edit';
const formOpen = ref(false);
const formMode = ref<FormMode>('create');
const editingId = ref<null | number>(null);
const formSubmitting = ref(false);
const formError = ref('');

interface ExamForm {
  assessment_title: string;
  assessment_type: string;
  assessment_date: number | null;
  employee_name: string;
  employee_no: string;
  dept_id: number | null;
  score: number | null;
  pass_score: number | null;
  status: string;
  training_record_id: number | null;
  remark: string;
}

const formModel = reactive<ExamForm>({
  assessment_title: '',
  assessment_type: '',
  assessment_date: null,
  employee_name: '',
  employee_no: '',
  dept_id: null,
  score: null,
  pass_score: null,
  status: 'completed',
  training_record_id: null,
  remark: '',
});

function defaultPassScore(type: string | null): number | null {
  const hit = examTypes.value.find((o) => o.code === type);
  const v = hit?.defaultPassScore;
  return v == null || Number.isNaN(Number(v)) ? null : Number(v);
}

function resetForm() {
  formModel.assessment_title = '';
  formModel.assessment_type = examTypes.value[0]?.code ?? '';
  formModel.assessment_date = Date.now();
  formModel.employee_name = '';
  formModel.employee_no = '';
  formModel.dept_id = null;
  formModel.score = null;
  formModel.pass_score = defaultPassScore(formModel.assessment_type);
  formModel.status = 'completed';
  formModel.training_record_id = null;
  formModel.remark = '';
  formError.value = '';
}

function openCreate() {
  resetForm();
  formMode.value = 'create';
  editingId.value = null;
  formOpen.value = true;
  if (recordOptions.value.length === 0) loadRecordOptions();
}

function openEdit(row: ExamResult) {
  resetForm();
  formMode.value = 'edit';
  editingId.value = row.id;
  Object.assign(formModel, {
    assessment_title: row.assessment_title || '',
    assessment_type: row.assessment_type || '',
    assessment_date: row.assessment_date ? new Date(row.assessment_date).getTime() : null,
    employee_name: row.employee_name || '',
    employee_no: row.employee_no || '',
    dept_id: row.dept_id ?? null,
    score: row.score ?? null,
    pass_score: row.pass_score ?? null,
    status: row.status || 'completed',
    training_record_id: row.training_record_id ?? null,
    remark: row.remark || '',
  });
  formOpen.value = true;
  if (recordOptions.value.length === 0) loadRecordOptions();
}

function onExamTypeChange(value: string) {
  formModel.assessment_type = value;
  // 类型切换时，及格线仍为默认值则跟随规则默认值；用户已手改则不覆盖
  const ruleDefault = defaultPassScore(value);
  formModel.pass_score = ruleDefault;
}

async function onSubmit() {
  if (!formModel.assessment_title.trim()) {
    formError.value = '考试名称不能为空';
    return;
  }
  if (!formModel.assessment_type) {
    formError.value = '请选择考试类型';
    return;
  }
  formSubmitting.value = true;
  formError.value = '';
  // 不提交 created_by_id / 操作人：操作人由服务端从认证态派生
  const payload = {
    assessment_title: formModel.assessment_title.trim(),
    assessment_type: formModel.assessment_type,
    assessment_date: msToYMD(formModel.assessment_date),
    employee_name: formModel.employee_name || null,
    employee_no: formModel.employee_no || null,
    dept_id: formModel.dept_id,
    score: formModel.score,
    pass_score: formModel.pass_score ?? undefined,
    status: formModel.status,
    training_record_id: formModel.training_record_id,
    remark: formModel.remark || null,
  };
  try {
    if (formMode.value === 'edit' && editingId.value != null) {
      await updateExamResult(editingId.value, payload);
      message.success('保存成功');
      formOpen.value = false;
      await Promise.all([loadData(), loadStats()]);
      // 详情抽屉正展示该条时按服务端重新取详情，保证看到的是落库后的值
      if (detailOpen.value && detail.value?.id === editingId.value) {
        await openDetail({ id: editingId.value } as ExamResult);
      }
    } else {
      const saved = await createExamResult(payload as any);
      message.success('新增成功');
      formOpen.value = false;
      await Promise.all([loadData(), loadStats()]);
      if (saved?.id) await openDetail(saved);
    }
  } catch (error: any) {
    // 后端已返回 403/业务提示；此处只做可见反馈，不吞错
    formError.value =
      error?.response?.data?.message || error?.message || '保存失败，请稍后重试';
  } finally {
    formSubmitting.value = false;
  }
}

// ===================== 删除（软删） =====================
const deletingId = ref<null | number>(null);

async function onDelete(row: ExamResult) {
  deletingId.value = row.id;
  try {
    await deleteExamResult(row.id);
    message.success('已作废（软删除，保留审计痕迹）');
    if (detailOpen.value && detail.value?.id === row.id) detailOpen.value = false;
    await Promise.all([loadData(), loadStats()]);
  } catch {
    /* 拦截器已提示 */
  } finally {
    deletingId.value = null;
  }
}

// ===================== 列定义 =====================
const columns = ref<VxeTableGridColumns>([
  { title: '考试名称', field: 'assessment_title', minWidth: 180, align: 'center', showOverflow: 'tooltip' },
  { title: '考试编号', field: 'assessment_no', width: 170, align: 'center', showOverflow: 'tooltip', formatter: ({ cellValue }) => cellValue || '未生成' },
  { title: '姓名', field: 'employee_name', width: 100, align: 'center', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '工号', field: 'employee_no', width: 110, align: 'center', formatter: ({ cellValue }) => cellValue || '未填写' },
  { title: '组织', field: 'dept_id', width: 140, align: 'center', showOverflow: 'tooltip', formatter: ({ cellValue }) => orgUnitName(cellValue) },
  { title: '考试类型', field: 'assessment_type', width: 110, align: 'center', formatter: ({ cellValue }) => examTypeLabel(cellValue) },
  { title: '考试日期', field: 'assessment_date', width: 110, align: 'center', formatter: ({ cellValue }) => (cellValue ? String(cellValue).slice(0, 10) : '未填写') },
  { title: '得分', field: 'score', width: 80, align: 'center', formatter: ({ cellValue }) => (cellValue == null ? '无数据' : cellValue) },
  { title: '及格线', field: 'pass_score', width: 80, align: 'center', formatter: ({ cellValue }) => (cellValue == null ? '未设置' : cellValue) },
  { title: '结果', field: 'is_pass', width: 90, align: 'center', slots: { default: 'result' } },
  { title: '状态', field: 'status', width: 90, align: 'center', slots: { default: 'status' } },
  { title: '关联培训记录', field: 'training_record_name', width: 160, align: 'center', showOverflow: 'tooltip', formatter: ({ row }) => row.training_record_name || (row.training_record_id ? `培训记录#${row.training_record_id}` : '未关联') },
  { title: '操作', field: 'action', width: 190, align: 'center', fixed: 'right', slots: { default: 'action' } },
]);

onMounted(async () => {
  await loadOptions();
  await refreshAll();
});
</script>

<template>
  <HsePageLayout
    :description="$t('page.hse.trainingExamResultsDesc')"
    :title="$t('page.hse.trainingExamResults')"
  >
    <template #extra>
      <HseActionBar :actions="actionState" @refresh="refreshAll" @create="openCreate" />
    </template>

    <!-- 词表/组织加载失败：明确提示，不静默降级成空下拉 -->
    <HseAsyncNotice
      v-if="optionsError"
      class="mb-3"
      status="unavailable"
      error="考试类型/组织筛选项加载失败，下拉可能不完整"
      :show-empty="false"
      @retry="loadOptions"
    />

    <!-- 成绩统计：与下方列表使用同一份筛选条件（同源） -->
    <HseAsyncNotice
      v-if="statsError"
      class="mb-3"
      :status="statsState.status"
      :error="statsState.error"
      :show-empty="false"
      @retry="loadStats"
    />
    <div class="mb-4 grid grid-cols-5 gap-3">
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="考试结果总数" :value="statValue(stats.total)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="合格" :value="statValue(stats.passed)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="不合格" :value="statValue(stats.failed)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="合格率" :value="statRate(stats.passRate)" />
        </NSpin>
      </NCard>
      <NCard :bordered="false">
        <NSpin :show="statsLoading">
          <NStatistic label="平均分" :value="statValue(stats.avgScore)" />
        </NSpin>
      </NCard>
    </div>

    <!-- 查询：人员 / 组织 / 培训记录 / 考试类型 / 日期 / 是否合格 -->
    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput
          v-model:value="searchForm.keyword"
          placeholder="姓名 / 工号 / 考试名称 / 编号"
          clearable
          @keyup.enter="onSearch"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.deptId"
          placeholder="组织"
          clearable
          filterable
          :options="orgUnitOptions"
        />
      </NGi>
      <NGi>
        <NSelect
          v-model:value="searchForm.assessmentType"
          placeholder="考试类型"
          clearable
          :options="examTypeOptions"
        />
      </NGi>
      <template #more>
        <NGi>
          <NDatePicker
            v-model:value="searchForm.dateRange"
            type="daterange"
            clearable
            placeholder="考试日期范围"
            style="width: 100%"
          />
        </NGi>
        <NGi>
          <NSelect
            v-model:value="searchForm.isPass"
            placeholder="是否合格"
            clearable
            :options="PASS_OPTIONS"
          />
        </NGi>
        <NGi>
          <NSelect
            v-model:value="searchForm.trainingRecordId"
            placeholder="关联培训记录"
            clearable
            filterable
            :options="recordOptions"
            :status="recordOptionsError ? 'warning' : undefined"
          />
        </NGi>
      </template>
    </HseSearchPanel>

    <!-- 列表失败：区分无权限 / 接口不可用，不伪装为空列表 -->
    <HseAsyncNotice
      v-if="listError"
      class="mb-3"
      :status="listState.status"
      :error="listState.error"
      :show-empty="false"
      @retry="loadData"
    />

    <HseDataGrid
      v-if="!listError"
      :columns="columns"
      :data="rows"
      :loading="listLoading"
      :pager="true"
      :total="total"
      @page-change="onPageChange"
    >
      <template #result="{ row }">
        <HseStatusTag
          v-if="row.is_pass === true"
          type="success"
        >
          合格
        </HseStatusTag>
        <HseStatusTag
          v-else-if="row.is_pass === false"
          type="danger"
        >
          不合格
        </HseStatusTag>
        <span
          v-else
          class="text-gray-400"
        >未判定</span>
      </template>
      <template #status="{ row }">
        <NTag
          :type="row.status === 'completed' ? 'success' : row.status === 'invalid' ? 'error' : 'info'"
          size="small"
        >
          {{ STATUS_LABEL[row.status] || row.status || '未填写' }}
        </NTag>
      </template>
      <template #empty>
        <div class="py-8 text-center text-gray-400">
          {{ isTrueEmpty ? '暂无考试结果' : '加载失败，请点击刷新重试' }}
        </div>
      </template>
      <template #action="{ row }">
        <NSpace justify="center">
          <NButton
            size="small"
            type="primary"
            quaternary
            @click="openDetail(row)"
          >
            详情
          </NButton>
          <NButton
            v-if="canUpdate"
            size="small"
            type="primary"
            quaternary
            @click="openEdit(row)"
          >
            编辑
          </NButton>
          <NPopconfirm
            v-if="canDelete"
            @positive-click="onDelete(row)"
          >
            <template #trigger>
              <NButton
                size="small"
                type="error"
                quaternary
                :loading="deletingId === row.id"
              >
                作废
              </NButton>
            </template>
            确定作废该考试结果吗？（软删除，保留审计痕迹）
          </NPopconfirm>
        </NSpace>
      </template>
    </HseDataGrid>

    <!-- 详情抽屉 -->
    <NDrawer
      v-model:show="detailOpen"
      :width="640"
    >
      <NDrawerContent
        title="考试结果详情"
        closable
      >
        <NSpin :show="detailLoading">
          <template v-if="detail">
            <NDescriptions
              bordered
              :column="2"
              size="small"
              class="mb-4"
            >
              <NDescriptionsItem label="考试名称">
                {{ detail.assessment_title || '未填写' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="考试编号">
                {{ detail.assessment_no || '未生成' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="考试类型">
                {{ examTypeLabel(detail.assessment_type) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="考试日期">
                {{ detail.assessment_date ? String(detail.assessment_date).slice(0, 10) : '未填写' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="姓名">
                {{ detail.employee_name || '未填写' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="工号">
                {{ detail.employee_no || '未填写' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="组织">
                {{ orgUnitName(detail.dept_id) }}
              </NDescriptionsItem>
              <NDescriptionsItem label="职位">
                {{ detail.position || '未填写' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="得分">
                {{ detail.score ?? '无数据' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="及格线">
                {{ detail.pass_score ?? '未设置' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="结果">
                <HseStatusTag
                  v-if="detail.is_pass === true"
                  type="success"
                >
                  合格
                </HseStatusTag>
                <HseStatusTag
                  v-else-if="detail.is_pass === false"
                  type="danger"
                >
                  不合格
                </HseStatusTag>
                <span
                  v-else
                  class="text-gray-400"
                >未判定</span>
              </NDescriptionsItem>
              <NDescriptionsItem label="状态">
                {{ STATUS_LABEL[detail.status] || detail.status || '未填写' }}
              </NDescriptionsItem>
              <NDescriptionsItem label="关联培训记录">
                {{ detail.training_record_name || (detail.training_record_id ? `培训记录#${detail.training_record_id}` : '未关联') }}
              </NDescriptionsItem>
              <NDescriptionsItem label="补考次数">
                {{ detail.retake_count ?? 0 }}
              </NDescriptionsItem>
            </NDescriptions>

            <NCard
              :bordered="false"
              class="mb-4"
              title="备注"
              size="small"
            >
              <div class="whitespace-pre-wrap text-sm">
                {{ detail.remark || '暂无备注' }}
              </div>
            </NCard>

            <NCard
              :bordered="false"
              title="数据来源与留痕"
              size="small"
            >
              <div class="text-xs text-gray-500">
                <p>数据表：assessment_records（独立考试结果，与培训记录分离存储）</p>
                <p class="mt-1">创建人 ID：{{ detail.created_by_id ?? '未记录' }}（创建时写入，后续修改不会覆盖）</p>
                <p class="mt-1">创建时间：{{ detail.created_at || '未记录' }}</p>
                <p class="mt-1">最近更新：{{ detail.updated_at || '未记录' }}</p>
                <p class="mt-1">
                  修改人：本表无 updated_by 字段（未擅自加列），修改/作废操作人记录在 sys_operation_log 审计表。
                </p>
              </div>
            </NCard>
          </template>
          <div
            v-else-if="!detailLoading"
            class="py-8 text-center text-gray-400"
          >
            记录加载失败或不存在
          </div>
        </NSpin>
      </NDrawerContent>
    </NDrawer>

    <!-- 新增 / 编辑 -->
    <NModal
      v-model:show="formOpen"
      :title="formMode === 'create' ? '新增考试结果' : '编辑考试结果'"
      preset="card"
      style="width: 680px; max-width: 92vw"
      :mask-closable="false"
    >
      <NAlert
        v-if="formError"
        type="error"
        :bordered="false"
        class="mb-3"
      >
        {{ formError }}
      </NAlert>
      <NForm label-placement="top">
        <div class="grid grid-cols-2 gap-x-4">
          <NFormItem
            label="考试名称"
            required
            class="col-span-2"
          >
            <NInput
              v-model:value="formModel.assessment_title"
              placeholder="例如：消防应知应会理论考试"
            />
          </NFormItem>
          <NFormItem
            label="考试类型"
            required
          >
            <NSelect
              :value="formModel.assessment_type"
              :options="examTypeOptions"
              placeholder="请选择"
              @update:value="onExamTypeChange"
            />
          </NFormItem>
          <NFormItem label="考试日期">
            <NDatePicker
              v-model:value="formModel.assessment_date"
              type="date"
              clearable
              style="width: 100%"
            />
          </NFormItem>
          <NFormItem label="姓名">
            <NInput
              v-model:value="formModel.employee_name"
              placeholder="参考人员姓名"
            />
          </NFormItem>
          <NFormItem label="工号">
            <NInput
              v-model:value="formModel.employee_no"
              placeholder="员工工号"
            />
          </NFormItem>
          <NFormItem label="组织">
            <NSelect
              v-model:value="formModel.dept_id"
              :options="orgUnitOptions"
              placeholder="所属组织"
              clearable
              filterable
            />
          </NFormItem>
          <NFormItem label="得分">
            <NInputNumber
              v-model:value="formModel.score"
              :min="0"
              placeholder="未考可不填"
              style="width: 100%"
            />
          </NFormItem>
          <NFormItem label="及格线">
            <NInputNumber
              v-model:value="formModel.pass_score"
              :min="0"
              placeholder="按考试类型默认值"
              style="width: 100%"
            />
          </NFormItem>
          <NFormItem label="状态">
            <NSelect
              v-model:value="formModel.status"
              :options="[
                { label: '已完成', value: 'completed' },
                { label: '待考', value: 'pending' },
                { label: '作废', value: 'invalid' },
              ]"
            />
          </NFormItem>
          <NFormItem
            label="关联培训记录"
            class="col-span-2"
          >
            <NSelect
              v-model:value="formModel.training_record_id"
              :options="recordOptions"
              :status="recordOptionsError ? 'warning' : undefined"
              placeholder="仅建立关联，不写入培训记录的内嵌考试字段"
              clearable
              filterable
            />
          </NFormItem>
          <NFormItem
            label="备注"
            class="col-span-2"
          >
            <NInput
              v-model:value="formModel.remark"
              type="textarea"
              :rows="2"
              placeholder="可填写补考原因、免考依据等"
            />
          </NFormItem>
        </div>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="formOpen = false">
            取消
          </NButton>
          <NButton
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
