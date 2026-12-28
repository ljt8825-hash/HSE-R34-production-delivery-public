<script lang="ts" setup>
/**
 * 检查任务列表（B线 · 检查管理业务建设）
 *
 * 后端契约：GET/POST /api/hse/employee/inspection-tasks（requireRole: admin/safety_manager）
 * 数据真源：inspection_task + inspection_plan + employee 联查（真实库数据，无 mock）。
 * 统计口径：后端 getInspectionTaskStats/getInspectionRecordStats（SQL FILTER WHERE，统计与下钻同源）。
 * 业务边界：发现问题数 = inspection_task.hazards_found_count（由检查记录不合格自动累计），
 *           隐患详情跳详情页查看（hazard_record 既有状态机，本页不写隐患）。
 * 未实现能力显式禁用（不伪造）：无导入/导出（后端无对应端点）。
 */
import { computed, h, onMounted, reactive, ref } from 'vue';

import { useRouter } from 'vue-router';

import {
  NAlert,
  NButton,
  NCard,
  NDataTable,
  NDatePicker,
  NForm,
  NFormItem,
  NGi,
  NInput,
  NModal,
  NSelect,
  NSpace,
  NTag,
} from 'naive-ui';

import {
  HseAsyncNotice,
  HsePageLayout,
  HseSearchPanel,
  HseStatCard,
  HseStatusTag,
} from '#/components/hse';
import { message } from '#/adapter/naive';
import {
  completeTask,
  createTask,
  getPlanList,
  getRecordStats,
  getTaskList,
  getTaskStats,
  startTask,
  type InspectionCenterApi,
} from '#/api/hse/inspectionCenter';
import { getEmployeeList } from '#/api/hse/employee';
import { useHsePermission } from '#/composables/useHsePermission';
import {
  displayMetric,
  useAsyncState,
} from '#/composables/useAsyncState';
import {
  formatDate,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUS_TYPES,
  tsToDate,
} from '../shared';

defineOptions({ name: 'InspectionTasks' });

const router = useRouter();

// 权限真源：GET /api/user/info（permissions + roles）。
// 后端：创建任务 requireRole(admin,hse_manager)+hse:personnel:create；
//       开始/完成 requireRole(admin,production)+hse:inspection:task:execute（生产执行，hse_manager 只监督复核）；
//       统计为 task(含 production) 与 record(仅 admin/hse_manager) 的并集，取交集 fail-closed。
const { can, hasRole } = useHsePermission();
const canCreateTask = computed(
  () => hasRole('admin', 'hse_manager') && can('hse:personnel:create'),
);
const canExecuteTask = computed(
  () =>
    hasRole('admin', 'production') &&
    can('hse:inspection:task:execute'),
);
const canViewStats = computed(() => hasRole('admin', 'hse_manager'));

// ===================== 统计 =====================
const taskStats = ref<Partial<InspectionCenterApi.TaskStats>>({});
const recordStats = ref<Partial<InspectionCenterApi.RecordStats>>({});

// 统计失败不得伪装为 0：失败时卡片显示“不可用”，仅成功返回的 0 才展示 0。
const statsState = useAsyncState(async () => {
  const [ts, rs] = await Promise.all([getTaskStats(), getRecordStats()]);
  return { ts, rs };
});
const statsLoading = computed(() => statsState.loading);

async function loadStats() {
  if (!canViewStats.value) return;
  const status = await statsState.load();
  if (status === 'success' || status === 'empty') {
    taskStats.value = statsState.data?.ts ?? {};
    recordStats.value = statsState.data?.rs ?? {};
  } else {
    taskStats.value = {};
    recordStats.value = {};
  }
}

// ===================== 列表 =====================
const data = ref<InspectionCenterApi.InspectionTaskRow[]>([]);
const total = ref(0);
const currentPage = ref(1);
const pageSize = ref(20);

const searchForm = reactive<InspectionCenterApi.TaskListParams>({
  status: undefined,
  priority: undefined,
  keyword: undefined,
  scheduled_date_from: undefined,
  scheduled_date_to: undefined,
});
const dateRange = ref<[number, number] | null>(null);

// 403 → 无权限（如 production 未关联员工，后端 fail-closed）；网络/5xx → 接口不可用。
// 失败不得伪装成“共 0 条”的正常空列表。
const listState = useAsyncState(() =>
  getTaskList({
    page: currentPage.value,
    pageSize: pageSize.value,
    status: searchForm.status || undefined,
    priority: searchForm.priority || undefined,
    keyword: searchForm.keyword || undefined,
    scheduled_date_from: dateRange.value ? tsToDate(dateRange.value[0]) : undefined,
    scheduled_date_to: dateRange.value ? tsToDate(dateRange.value[1]) : undefined,
  }),
);
const loading = computed(() => listState.loading);
const listFailure = computed(
  () => listState.isForbidden || listState.isUnavailable,
);

async function loadData() {
  const status = await listState.load();
  if (status === 'success' || status === 'empty') {
    data.value = listState.data?.list ?? [];
    total.value = listState.data?.total ?? 0;
  } else {
    data.value = [];
    total.value = 0;
  }
}

function onSearch() {
  currentPage.value = 1;
  loadData();
}
function onReset() {
  searchForm.status = undefined;
  searchForm.priority = undefined;
  searchForm.keyword = undefined;
  dateRange.value = null;
  onSearch();
}
const TASK_STATUS_OPTIONS = Object.entries(TASK_STATUS_LABELS).map(([v, l]) => ({ label: l, value: v }));
const PRIORITY_OPTIONS = Object.entries(TASK_PRIORITY_LABELS).map(([v, l]) => ({ label: l, value: v }));

const columns = [
  { title: '任务编号', key: 'taskCode', width: 200, ellipsis: { tooltip: true } },
  { title: '任务名称', key: 'taskName', minWidth: 180, ellipsis: { tooltip: true } },
  { title: '所属计划', key: 'planName', width: 160, ellipsis: { tooltip: true } },
  { title: '负责人', key: 'assigneeName', width: 100, render: (row: any) => row.assigneeName ?? '-' },
  {
    title: '计划日期',
    key: 'scheduledDate',
    width: 110,
    render: (row: any) => formatDate(row.scheduledDate),
  },
  {
    title: '截止日期',
    key: 'dueDate',
    width: 110,
    render: (row: any) => formatDate(row.dueDate),
  },
  {
    title: '优先级',
    key: 'priority',
    width: 80,
    render: (row: any) => TASK_PRIORITY_LABELS[row.priority] ?? row.priority,
  },
  {
    title: '状态',
    key: 'status',
    width: 90,
    render: (row: any) =>
      h(HseStatusTag, { type: TASK_STATUS_TYPES[row.status] ?? 'neutral', label: TASK_STATUS_LABELS[row.status] ?? row.status }),
  },
  {
    title: '发现问题',
    key: 'hazardsFoundCount',
    width: 90,
    render: (row: any) => {
      const c = row.hazardsFoundCount ?? 0;
      return c > 0
        ? h(NTag, { type: 'error', size: 'small', bordered: false }, { default: () => `${c}` })
        : h('span', {}, '0');
    },
  },
  {
    title: '操作',
    key: 'actions',
    width: 230,
    render: (row: any) =>
      h(NSpace, { size: 'small' }, {
        default: () => [
          h(NButton, { size: 'small', onClick: () => goDetail(row) }, { default: () => '详情' }),
          canExecuteTask.value && row.status === 'pending'
            ? h(NButton, { size: 'small', type: 'primary', secondary: true, onClick: () => onStart(row) }, { default: () => '开始' })
            : null,
          canExecuteTask.value && row.status === 'in_progress'
            ? h(NButton, { size: 'small', type: 'success', secondary: true, onClick: () => openComplete(row) }, { default: () => '完成' })
            : null,
        ],
      }),
  },
];

function goDetail(row: InspectionCenterApi.InspectionTaskRow) {
  router.push(`/inspection/tasks/detail/${row.id}`);
}

async function onStart(row: InspectionCenterApi.InspectionTaskRow) {
  try {
    await startTask(row.id);
    message.success('任务已开始');
    await loadData();
    await loadStats();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '开始任务失败');
  }
}

// 完成任务（填写结果摘要）
const completeModal = ref(false);
const completeSubmitting = ref(false);
const completeForm = reactive({ id: 0, taskName: '', resultSummary: '' });
function openComplete(row: InspectionCenterApi.InspectionTaskRow) {
  completeForm.id = row.id;
  completeForm.taskName = row.taskName;
  completeForm.resultSummary = '';
  completeModal.value = true;
}
async function submitComplete() {
  completeSubmitting.value = true;
  try {
    await completeTask(completeForm.id, completeForm.resultSummary || undefined);
    message.success('任务已完成');
    completeModal.value = false;
    await loadData();
    await loadStats();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '完成任务失败');
  } finally {
    completeSubmitting.value = false;
  }
}

// ===================== 新建任务 =====================
const createModal = ref(false);
const createSubmitting = ref(false);
const createForm = reactive({
  planId: undefined as number | undefined,
  taskName: '',
  taskCode: '',
  assigneeId: undefined as number | undefined,
  scheduledDate: null as number | null,
  dueDate: null as number | null,
  priority: 'normal',
});

const planOptions = ref<Array<{ label: string; value: number }>>([]);
const employeeOptions = ref<Array<{ label: string; value: number }>>([]);
const optionsLoading = ref(false);

async function openCreate() {
  createModal.value = true;
  if (planOptions.value.length === 0 || employeeOptions.value.length === 0) {
    optionsLoading.value = true;
    try {
      const [plans, emps] = await Promise.all([
        getPlanList({ page: 1, pageSize: 200, is_active: 'true' }),
        getEmployeeList({ page: 1, pageSize: 500 }),
      ]);
      planOptions.value = (plans.list ?? []).map((p) => ({ label: `${p.planName}（${p.planCode}）`, value: p.id }));
      employeeOptions.value = (emps.list ?? []).map((e: any) => ({
        label: `${e.name}${e.employee_code ? `（${e.employee_code}）` : ''}`,
        value: e.id,
      }));
    } catch {
      message.error('加载计划/人员选项失败');
    } finally {
      optionsLoading.value = false;
    }
  }
}

function onPlanSelected(planId: number) {
  createForm.planId = planId;
  const plan = planOptions.value.find((p) => p.value === planId);
  if (plan) {
    createForm.taskName = `${plan.label.split('（')[0]} - 检查任务`;
    const now = new Date();
    const stamp = `${now.getFullYear()}${`${now.getMonth() + 1}`.padStart(2, '0')}${`${now.getDate()}`.padStart(2, '0')}`;
    createForm.taskCode = `TASK-${stamp}-${Date.now()}`;
  }
}

async function submitCreate() {
  if (!createForm.planId || !createForm.taskName || !createForm.taskCode || !createForm.assigneeId || !createForm.scheduledDate) {
    message.warning('请填写完整必填项（计划/任务名称/任务编号/负责人/计划日期）');
    return;
  }
  createSubmitting.value = true;
  try {
    await createTask({
      plan_id: createForm.planId,
      task_name: createForm.taskName,
      task_code: createForm.taskCode,
      assignee_id: createForm.assigneeId,
      scheduled_date: tsToDate(createForm.scheduledDate)!,
      due_date: tsToDate(createForm.dueDate),
      priority: createForm.priority,
    });
    message.success('检查任务已创建');
    createModal.value = false;
    await loadData();
    await loadStats();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '创建任务失败');
  } finally {
    createSubmitting.value = false;
  }
}

onMounted(async () => {
  await Promise.all([loadData(), loadStats()]);
});
</script>

<template>
  <HsePageLayout title="检查任务" description="检查任务的创建、执行与发现问题统计（数据源：检查管理中心真实库）">
    <NAlert v-if="!canViewStats" type="info" :bordered="false" class="mb-4">
      当前角色无检查统计权限，不发起统计请求、不展示统计数据。
    </NAlert>
    <div v-else class="mb-4 flex flex-wrap gap-4">
      <HseStatCard title="任务总数" :value="displayMetric(statsState.status, taskStats.total)" icon="lucide:list-todo" color="blue" :loading="statsLoading" />
      <HseStatCard title="待开始" :value="displayMetric(statsState.status, taskStats.pending)" icon="lucide:clock" color="cyan" :loading="statsLoading" />
      <HseStatCard title="进行中" :value="displayMetric(statsState.status, taskStats.inProgress)" icon="lucide:loader" color="orange" :loading="statsLoading" />
      <HseStatCard title="已完成" :value="displayMetric(statsState.status, taskStats.completed)" icon="lucide:check-circle" color="green" :loading="statsLoading" />
      <HseStatCard title="已逾期" :value="displayMetric(statsState.status, taskStats.overdue)" icon="lucide:alarm-clock" color="red" :loading="statsLoading" />
      <HseStatCard title="检查记录" :value="displayMetric(statsState.status, recordStats.total)" icon="lucide:file-check" color="purple" :loading="statsLoading" />
      <HseStatCard title="发现问题" :value="displayMetric(statsState.status, recordStats.hazardsFound)" icon="lucide:shield-alert" color="red" :loading="statsLoading" />
    </div>

    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput v-model:value="searchForm.keyword" placeholder="任务名称 / 任务编号" clearable @keyup.enter="onSearch" />
      </NGi>
      <NGi>
        <NSelect v-model:value="searchForm.status" :options="TASK_STATUS_OPTIONS" placeholder="状态" clearable />
      </NGi>
      <NGi>
        <NSelect v-model:value="searchForm.priority" :options="PRIORITY_OPTIONS" placeholder="优先级" clearable />
      </NGi>
      <NGi>
        <NDatePicker v-model:value="dateRange" type="daterange" clearable style="width: 100%" />
      </NGi>
    </HseSearchPanel>

    <NCard :bordered="false">
      <div class="mb-3 flex items-center justify-between">
        <NSpace>
          <NButton v-if="canCreateTask" type="primary" @click="openCreate">新建检查任务</NButton>
          <NButton secondary @click="() => { onSearch(); loadStats(); }">刷新</NButton>
        </NSpace>
        <NTag v-if="!listFailure" :bordered="false" size="small">共 {{ total }} 条</NTag>
      </div>
      <HseAsyncNotice
        v-if="listFailure"
        :status="listState.status"
        :error="listState.error"
        :show-empty="false"
        @retry="loadData"
      />
      <NDataTable
        v-else
        :columns="columns"
        :data="data"
        :loading="loading"
        :row-key="(row: any) => row.id"
        :bordered="false"
        size="small"
        :scroll-x="1200"
        remote
        :pagination="{
          page: currentPage,
          pageSize,
          itemCount: total,
          showSizePicker: true,
          pageSizes: [10, 20, 50],
          onChange: (p: number) => { currentPage = p; loadData(); },
          onUpdatePageSize: (s: number) => { pageSize = s; currentPage = 1; loadData(); },
        }"
      />
    </NCard>

    <!-- 新建检查任务 -->
    <NModal
      v-model:show="createModal"
      preset="card"
      title="新建检查任务"
      :style="{ width: '560px' }"
      :mask-closable="false"
    >
      <NForm label-placement="left" label-width="90">
        <NFormItem label="所属计划" required>
          <NSelect
            v-model:value="createForm.planId"
            :options="planOptions"
            :loading="optionsLoading"
            filterable
            placeholder="选择检查计划"
            @update:value="onPlanSelected"
          />
        </NFormItem>
        <NFormItem label="任务名称" required>
          <NInput v-model:value="createForm.taskName" placeholder="任务名称" />
        </NFormItem>
        <NFormItem label="任务编号" required>
          <NInput v-model:value="createForm.taskCode" placeholder="任务编号（唯一）" />
        </NFormItem>
        <NFormItem label="负责人" required>
          <NSelect
            v-model:value="createForm.assigneeId"
            :options="employeeOptions"
            :loading="optionsLoading"
            filterable
            placeholder="选择负责人"
          />
        </NFormItem>
        <NFormItem label="计划日期" required>
          <NDatePicker v-model:value="createForm.scheduledDate" type="date" style="width: 100%" />
        </NFormItem>
        <NFormItem label="截止日期">
          <NDatePicker v-model:value="createForm.dueDate" type="date" clearable style="width: 100%" />
        </NFormItem>
        <NFormItem label="优先级">
          <NSelect v-model:value="createForm.priority" :options="PRIORITY_OPTIONS" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="createModal = false">取消</NButton>
          <NButton type="primary" :loading="createSubmitting" @click="submitCreate">创建</NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 完成任务 -->
    <NModal
      v-model:show="completeModal"
      preset="card"
      title="完成任务"
      :style="{ width: '480px' }"
      :mask-closable="false"
    >
      <NForm label-placement="left" label-width="90">
        <NFormItem label="任务">{{ completeForm.taskName }}</NFormItem>
        <NFormItem label="结果摘要">
          <NInput v-model:value="completeForm.resultSummary" type="textarea" :rows="3" placeholder="检查结果摘要（可选）" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="completeModal = false">取消</NButton>
          <NButton type="primary" :loading="completeSubmitting" @click="submitComplete">确认完成</NButton>
        </NSpace>
      </template>
    </NModal>
  </HsePageLayout>
</template>
