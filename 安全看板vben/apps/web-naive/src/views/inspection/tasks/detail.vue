<script lang="ts" setup>
/**
 * 检查任务详情（B线 · 检查管理业务建设）
 *
 * 内容：任务基本信息 / 检查记录列表 / 发现问题（hazard_record，既有状态机，只读展示）/ 录入检查记录。
 * 后端契约：
 *   GET /api/hse/employee/inspection-tasks/:id
 *   GET /api/hse/employee/inspection-records/task/:taskId（数组）
 *   GET /api/hse/employee/hazard-records/task/:taskId（数组）
 *   POST /api/hse/employee/inspection-records（事务内自动生成隐患：result=fail 且 isHazardDetected）
 * 边界：本页不提供隐患整改/复核入口（属隐患治理线职责），只展示状态与跳转关联。
 */
import { computed, h, onMounted, reactive, ref } from 'vue';

import { useRoute } from 'vue-router';

import {
  NAlert,
  NButton,
  NCard,
  NCheckbox,
  NDescriptions,
  NDescriptionsItem,
  NDataTable,
  NDatePicker,
  NForm,
  NFormItem,
  NInput,
  NModal,
  NSelect,
  NSpace,
  NTag,
} from 'naive-ui';

import {
  HsePageLayout,
  HseStatusTag,
} from '#/components/hse';
import { message } from '#/adapter/naive';
import {
  closeHazardRecord,
  completeHazardRecord,
  completeTask,
  createRecord,
  getFormalHazardForRecord,
  getHazardsByTask,
  getRecordsByTask,
  getTaskDetail,
  linkFormalHazardFromRecord,
  linkHazardFromRecord,
  reviewHazardRecord,
  startTask,
  type InspectionCenterApi,
} from '#/api/hse/inspectionCenter';
import { getEmployeeList } from '#/api/hse/employee';
import { useHsePermission } from '#/composables/useHsePermission';
import {
  formatDate,
  formatDateTime,
  HAZARD_LEVEL_LABELS,
  HAZARD_LEVEL_TYPES,
  HAZARD_REVIEW_LABELS,
  HAZARD_REVIEW_TYPES,
  HAZARD_STATUS_LABELS,
  HAZARD_STATUS_TYPES,
  RECORD_RESULT_LABELS,
  RECORD_RESULT_TYPES,
  TASK_STATUS_LABELS,
  TASK_STATUS_TYPES,
  TASK_PRIORITY_LABELS,
  tsToDate,
  tsToIso,
} from '../shared';

defineOptions({ name: 'InspectionTaskDetail' });

const route = useRoute();
const taskId = computed(() => String(route.params.id ?? ''));

// 权限真源：GET /api/user/info（permissions + roles）。
// 整改提交按现有权限码 hse:hazard:update（production 已持有），复核按后端现有 hse:personnel:update 守卫；
// 按钮可见性不等价于授权，后端仍逐次校验，403 时展示真实原因。
const { can, hasRole } = useHsePermission();
// 生产执行边界：现场记录录入与整改提交仅 production（本人范围）或 admin；hse_manager 只复核。
const canCreateRecord = computed(
  () => hasRole('admin', 'production') && can('hse:inspection:record:create'),
);
const canExecuteTask = computed(
  () => hasRole('admin', 'production') && can('hse:inspection:task:execute'),
);
const canRectifyHazard = computed(
  () => hasRole('admin', 'production') && can('hse:hazard:update'),
);
const canReviewHazard = computed(
  () => hasRole('admin', 'hse_manager') && can('hse:personnel:update'),
);

// ===================== 任务详情 =====================
const task = ref<InspectionCenterApi.InspectionTaskRow | null>(null);
const taskLoading = ref(false);
const taskError = ref('');

async function loadTask() {
  taskLoading.value = true;
  taskError.value = '';
  try {
    task.value = await getTaskDetail(taskId.value);
  } catch (e: any) {
    // 后端 code!==0 时拦截器抛出 Object.assign({}, response, {response})，message 同时在 e.data 与 e.response.data
    taskError.value = e?.response?.data?.message ?? e?.data?.message ?? '加载任务详情失败';
    task.value = null;
  } finally {
    taskLoading.value = false;
  }
}

// ===================== 检查记录 =====================
const records = ref<InspectionCenterApi.InspectionRecordRow[]>([]);
const recordsLoading = ref(false);

async function loadRecords() {
  recordsLoading.value = true;
  try {
    records.value = (await getRecordsByTask(taskId.value)) ?? [];
  } catch {
    records.value = [];
  } finally {
    recordsLoading.value = false;
  }
}

// ===================== 发现问题（隐患） =====================
const hazards = ref<InspectionCenterApi.HazardRecordRow[]>([]);
const hazardsLoading = ref(false);
// 查询失败不得静默伪装成“没有隐患”：保留真实错误并提供重试入口
const hazardsError = ref('');

// W4：每条检查隐患是否已同步为正式隐患（只读展示，不改变 hazard_record 状态机）
const formalLinks = ref<Record<string, any>>({});
const canSyncFormal = computed(() => hasRole('admin', 'hse_manager'));

async function loadFormalLinks() {
  const rows = hazards.value;
  const pairs = await Promise.all(
    rows.map(async (row: any): Promise<[string, any]> => {
      try {
        return [String(row.id), await getFormalHazardForRecord(row.id)];
      } catch {
        return [String(row.id), null];
      }
    }),
  );
  formalLinks.value = Object.fromEntries(pairs);
}

async function syncFormal(row: any) {
  try {
    await linkFormalHazardFromRecord(row.id);
    message.success('已同步为正式隐患，后续整改/复核/关闭请走隐患治理流程');
    await loadFormalLinks();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? e?.data?.message ?? '同步正式隐患失败');
  }
}

async function loadHazards() {
  hazardsLoading.value = true;
  hazardsError.value = '';
  try {
    hazards.value = (await getHazardsByTask(taskId.value)) ?? [];
    await loadFormalLinks();
  } catch (e: any) {
    hazardsError.value =
      e?.response?.data?.message ?? e?.data?.message ?? '加载隐患记录失败，请稍后重试';
    hazards.value = [];
    formalLinks.value = {};
  } finally {
    hazardsLoading.value = false;
  }
}

// ===================== 检查项（任务真实 inspection_items） =====================
const inspectionItems = computed(() => {
  const raw = task.value?.inspectionItems as any;
  let arr: any[] = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      arr = Array.isArray(parsed) ? parsed : [];
    } catch {
      arr = [];
    }
  }
  return arr.map((it: any, i: number) => {
    if (typeof it === 'string') return { name: it, required: false, standard: '' };
    return {
      name: it?.item_name ?? it?.name ?? it?.title ?? `检查项 ${i + 1}`,
      required: Boolean(it?.required),
      standard: it?.standard ?? it?.criteria ?? it?.description ?? '',
    };
  });
});

// 历史脏数据：记录声称已关联隐患，但 hazard_record 已被删除 → 明确提示，不自动重建
const dirtyLinkRecords = computed(() =>
  records.value.filter((r) => r.hazardRecordId && r.linkedHazardMissing),
);

async function reloadAll() {
  await Promise.all([loadTask(), loadRecords(), loadHazards()]);
}

// ===================== 录入检查记录 =====================
const recordModal = ref(false);
const recordSubmitting = ref(false);
const recordForm = reactive({
  itemName: '',
  itemCategory: 'safety',
  employeeId: undefined as number | undefined,
  inspectionTime: Date.now() as number | null,
  inspectionLocation: '',
  result: 'pass',
  comment: '',
  isHazardDetected: false,
  hazardLevel: 'medium',
  hazardResponsibleId: undefined as number | undefined,
  hazardDeadline: null as number | null,
});

const employeeOptions = ref<Array<{ label: string; value: number }>>([]);
const employeeLoading = ref(false);

const ITEM_CATEGORY_OPTIONS = [
  { label: '安全', value: 'safety' },
  { label: '职业健康', value: 'health' },
  { label: '环保', value: 'environment' },
  { label: '消防', value: 'fire' },
  { label: '设备', value: 'equipment' },
];
const RESULT_OPTIONS = Object.entries(RECORD_RESULT_LABELS).map(([v, l]) => ({ label: l, value: v }));

async function ensureEmployeeOptions() {
  if (employeeOptions.value.length > 0) return;
  employeeLoading.value = true;
  try {
    const emps = await getEmployeeList({ page: 1, pageSize: 500 });
    employeeOptions.value = (emps.list ?? []).map((e: any) => ({
      label: `${e.name}${e.employee_code ? `（${e.employee_code}）` : ''}`,
      value: e.id,
    }));
  } catch {
    message.error('加载人员选项失败');
  } finally {
    employeeLoading.value = false;
  }
}

async function openRecordModal() {
  recordModal.value = true;
  recordForm.employeeId = task.value?.assigneeId ?? undefined;
  recordForm.inspectionTime = Date.now();
  recordForm.hazardLevel = 'medium';
  recordForm.hazardResponsibleId = undefined;
  recordForm.hazardDeadline = Date.now() + 7 * 24 * 60 * 60 * 1000;
  await ensureEmployeeOptions();
}

async function submitRecord() {
  if (!recordForm.itemName || !recordForm.employeeId || !recordForm.inspectionTime) {
    message.warning('请填写完整必填项（检查项/检查对象/检查时间）');
    return;
  }
  if (recordForm.isHazardDetected && recordForm.result !== 'fail') {
    message.warning('发现问题的记录结果必须为「不合格」');
    return;
  }
  if (recordForm.isHazardDetected && (!recordForm.hazardResponsibleId || !recordForm.hazardDeadline)) {
    message.warning('生成隐患时必须指定整改责任人与整改期限，否则无法完成整改闭环');
    return;
  }
  recordSubmitting.value = true;
  try {
    await createRecord({
      task_id: Number(taskId.value),
      plan_id: task.value?.planId,
      employee_id: recordForm.employeeId,
      inspection_time: tsToIso(recordForm.inspectionTime)!,
      inspection_location: recordForm.inspectionLocation || undefined,
      item_name: recordForm.itemName,
      item_category: recordForm.itemCategory || undefined,
      result: recordForm.result,
      comment: recordForm.comment || undefined,
      is_hazard_detected: recordForm.isHazardDetected,
      hazard_level: recordForm.isHazardDetected ? recordForm.hazardLevel : undefined,
      hazard_responsible_id: recordForm.isHazardDetected ? recordForm.hazardResponsibleId : undefined,
      hazard_deadline: recordForm.isHazardDetected ? tsToDate(recordForm.hazardDeadline) : undefined,
    });
    message.success(
      recordForm.isHazardDetected && recordForm.result === 'fail'
        ? '检查记录已保存，并已自动生成隐患记录'
        : '检查记录已保存',
    );
    recordModal.value = false;
    await reloadAll();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '保存检查记录失败');
  } finally {
    recordSubmitting.value = false;
  }
}

// ===================== 关联隐患（检查记录 → hazard_record 正式路径） =====================
const linkModal = ref(false);
const linkSubmitting = ref(false);
const linkForm = reactive({
  recordId: 0,
  recordItemName: '',
  hazardLevel: 'medium',
  description: '',
  location: '',
  responsibleId: undefined as number | undefined,
  deadline: null as number | null,
});

const HAZARD_LEVEL_OPTIONS = Object.entries(HAZARD_LEVEL_LABELS).map(([v, l]) => ({ label: l, value: v }));

async function openLinkHazard(record: InspectionCenterApi.InspectionRecordRow) {
  linkForm.recordId = record.id;
  linkForm.recordItemName = record.itemName;
  linkForm.hazardLevel = 'medium';
  linkForm.description = record.comment || `${record.itemName}不合格`;
  linkForm.location = record.inspectionLocation ?? '';
  linkForm.responsibleId = undefined;
  linkForm.deadline = Date.now() + 7 * 24 * 60 * 60 * 1000;
  linkModal.value = true;
  await ensureEmployeeOptions();
}

async function submitLinkHazard() {
  if (!linkForm.responsibleId || !linkForm.deadline || !linkForm.description) {
    message.warning('请填写完整必填项（隐患描述 / 整改责任人 / 整改期限）');
    return;
  }
  linkSubmitting.value = true;
  try {
    // 后端同一检查记录已关联隐患时返回 code=-4 与明确编号，绝不创建第二条隐患
    await linkHazardFromRecord({
      record_id: linkForm.recordId,
      hazard_level: linkForm.hazardLevel,
      description: linkForm.description,
      location: linkForm.location || undefined,
      responsible_id: linkForm.responsibleId,
      deadline_date: tsToDate(linkForm.deadline)!,
    });
    message.success('隐患已创建并回填检查记录关联');
    linkModal.value = false;
    await reloadAll();
  } catch (e: any) {
    // 重复关联等业务失败：展示后端真实业务原因，并刷新以呈现已有隐患
    message.error(e?.response?.data?.message ?? e?.data?.message ?? '关联隐患失败');
    await Promise.all([loadRecords(), loadHazards()]);
  } finally {
    linkSubmitting.value = false;
  }
}

// ===================== 整改提交 / 复核 =====================
const rectifyModal = ref(false);
const rectifySubmitting = ref(false);
const rectifyForm = reactive({
  id: 0,
  hazardCode: '',
  correctiveActions: '',
  actualDate: Date.now() as number | null,
});

function openRectify(row: InspectionCenterApi.HazardRecordRow) {
  rectifyForm.id = row.id;
  rectifyForm.hazardCode = row.hazardCode;
  rectifyForm.correctiveActions = '';
  rectifyForm.actualDate = Date.now();
  rectifyModal.value = true;
}

async function submitRectify() {
  if (!rectifyForm.correctiveActions.trim()) {
    message.warning('请填写整改措施');
    return;
  }
  rectifySubmitting.value = true;
  try {
    await completeHazardRecord(rectifyForm.id, {
      corrective_actions: [rectifyForm.correctiveActions.trim()],
      actual_completion_date: tsToDate(rectifyForm.actualDate),
    });
    message.success('整改已提交，等待复核');
    rectifyModal.value = false;
    await reloadAll();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? e?.data?.message ?? '提交整改失败');
    await reloadAll();
  } finally {
    rectifySubmitting.value = false;
  }
}

const reviewModal = ref(false);
const reviewSubmitting = ref(false);
const reviewForm = reactive({
  id: 0,
  hazardCode: '',
  reviewStatus: 'passed' as 'failed' | 'passed',
  reviewComment: '',
});
const REVIEW_OPTIONS = [
  { label: '复核通过（关闭隐患）', value: 'passed' },
  { label: '复核不通过（退回整改）', value: 'failed' },
];

function openReview(row: InspectionCenterApi.HazardRecordRow) {
  reviewForm.id = row.id;
  reviewForm.hazardCode = row.hazardCode;
  reviewForm.reviewStatus = 'passed';
  reviewForm.reviewComment = '';
  reviewModal.value = true;
}

async function submitReview() {
  reviewSubmitting.value = true;
  try {
    await reviewHazardRecord(reviewForm.id, {
      review_status: reviewForm.reviewStatus,
      review_comment: reviewForm.reviewComment || undefined,
    });
    message.success(reviewForm.reviewStatus === 'passed' ? '复核通过，隐患已关闭' : '复核不通过，已退回整改');
    reviewModal.value = false;
    await reloadAll();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? e?.data?.message ?? '复核失败');
    await reloadAll();
  } finally {
    reviewSubmitting.value = false;
  }
}

async function onCloseHazard(row: InspectionCenterApi.HazardRecordRow) {
  try {
    await closeHazardRecord(row.id, {});
    message.success('隐患已关闭');
    await reloadAll();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? e?.data?.message ?? '关闭隐患失败');
    await reloadAll();
  }
}

function canRectifyRow(row: InspectionCenterApi.HazardRecordRow) {
  return (
    canRectifyHazard.value &&
    ['open', 'in_progress', 'processing', 'confirmed'].includes(row.status) &&
    !row.isClosed
  );
}

function canReviewRow(row: InspectionCenterApi.HazardRecordRow) {
  return canReviewHazard.value && row.status === 'pending_review' && !row.isClosed;
}

function canCloseRow(row: InspectionCenterApi.HazardRecordRow) {
  return (
    canReviewHazard.value &&
    row.status === 'closed' &&
    !row.isClosed &&
    row.reviewStatus === 'passed'
  );
}

// ===================== 任务操作 =====================
async function onStart() {
  try {
    await startTask(taskId.value);
    message.success('任务已开始');
    await loadTask();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '开始任务失败');
  }
}

const completeModal = ref(false);
const completeSubmitting = ref(false);
const completeSummary = ref('');
function openComplete() {
  completeSummary.value = '';
  completeModal.value = true;
}
async function submitComplete() {
  completeSubmitting.value = true;
  try {
    await completeTask(taskId.value, completeSummary.value || undefined);
    message.success('任务已完成');
    completeModal.value = false;
    await loadTask();
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '完成任务失败');
  } finally {
    completeSubmitting.value = false;
  }
}

// ===================== 表格列 =====================
const recordColumns = [
  { title: '检查项', key: 'itemName', minWidth: 160, ellipsis: { tooltip: true } },
  {
    title: '类别',
    key: 'itemCategory',
    width: 90,
    render: (row: any) =>
      ITEM_CATEGORY_OPTIONS.find((o) => o.value === row.itemCategory)?.label ?? row.itemCategory ?? '-',
  },
  { title: '检查对象', key: 'employeeName', width: 110, render: (row: any) => row.employeeName ?? '-' },
  {
    title: '检查时间',
    key: 'inspectionTime',
    width: 150,
    render: (row: any) => formatDateTime(row.inspectionTime),
  },
  { title: '地点', key: 'inspectionLocation', width: 130, render: (row: any) => row.inspectionLocation ?? '-' },
  {
    title: '结果',
    key: 'result',
    width: 90,
    render: (row: any) =>
      h(HseStatusTag, { type: RECORD_RESULT_TYPES[row.result] ?? 'neutral', label: RECORD_RESULT_LABELS[row.result] ?? row.result }),
  },
  {
    title: '关联隐患',
    key: 'hazardRecordId',
    width: 200,
    render: (row: any) => {
      if (!row.hazardRecordId) return h('span', {}, '-');
      // 历史脏数据：hazard_record_id 存在但隐患已删除 → 明确提示，不伪造编号、不自动重建
      if (row.linkedHazardMissing || !row.linkedHazardCode) {
        return h(NTag, { type: 'error', size: 'small', bordered: false }, {
          default: () => `关联隐患已删除（#${row.hazardRecordId}）`,
        });
      }
      return h('div', { style: 'display:flex;gap:4px;align-items:center;flex-wrap:wrap' }, [
        h(NTag, { type: 'warning', size: 'small', bordered: false }, { default: () => row.linkedHazardCode }),
        h(HseStatusTag, {
          type: HAZARD_STATUS_TYPES[row.linkedHazardStatus] ?? 'neutral',
          label: HAZARD_STATUS_LABELS[row.linkedHazardStatus] ?? row.linkedHazardStatus ?? '未知状态',
        }),
      ]);
    },
  },
  { title: '备注', key: 'comment', minWidth: 140, ellipsis: { tooltip: true }, render: (row: any) => row.comment ?? '-' },
  {
    title: '操作',
    key: 'actions',
    width: 120,
    render: (row: any) => {
      if (row.result !== 'fail' || row.hazardRecordId) return h('span', {}, '-');
      if (task.value?.status === 'cancelled') return h('span', {}, '任务已取消');
      return h(NButton, { size: 'tiny', type: 'primary', secondary: true, onClick: () => openLinkHazard(row) }, {
        default: () => '关联隐患',
      });
    },
  },
];

const hazardColumns = [
  { title: '隐患编号', key: 'hazardCode', width: 180, ellipsis: { tooltip: true } },
  { title: '描述', key: 'description', minWidth: 180, ellipsis: { tooltip: true } },
  {
    title: '等级',
    key: 'hazardLevel',
    width: 80,
    render: (row: any) =>
      h(HseStatusTag, { type: HAZARD_LEVEL_TYPES[row.hazardLevel] ?? 'neutral', label: HAZARD_LEVEL_LABELS[row.hazardLevel] ?? row.hazardLevel }),
  },
  {
    title: '来源检查',
    key: 'sourceItemName',
    width: 160,
    render: (row: any) => {
      if (row.sourceRecordMissing) {
        return h(NTag, { type: 'error', size: 'small', bordered: false }, {
          default: () => `来源检查记录已删除（#${row.recordId}）`,
        });
      }
      if (!row.recordId && !row.sourceItemName) return h('span', {}, '-');
      return h('div', { style: 'display:flex;flex-direction:column;gap:2px' }, [
        h('span', {}, row.sourceItemName ?? `检查记录 #${row.recordId}`),
        row.sourceInspectionTime
          ? h('span', { style: 'font-size:12px;color:var(--n-text-color-3)' }, formatDateTime(row.sourceInspectionTime))
          : null,
      ]);
    },
  },
  {
    title: '状态',
    key: 'status',
    width: 90,
    render: (row: any) =>
      h(HseStatusTag, { type: HAZARD_STATUS_TYPES[row.status] ?? 'neutral', label: HAZARD_STATUS_LABELS[row.status] ?? row.status }),
  },
  {
    title: '统一隐患',
    key: 'formalHazard',
    width: 160,
    render: (row: any) => {
      const link = formalLinks.value[row.id];
      if (!link) return h('span', {}, '-');
      if (link.linked) {
        const fh = link.formalHazard;
        return h(NTag, { type: 'success', size: 'small', bordered: false }, {
          default: () => `正式隐患 #${fh?.id ?? ''} · ${fh?.status ?? ''}`,
        });
      }
      if (!canSyncFormal.value) return h('span', {}, '未同步');
      return h(NButton, { size: 'tiny', type: 'primary', secondary: true, onClick: () => syncFormal(row) }, {
        default: () => '同步到隐患管理',
      });
    },
  },
  {
    title: '复核',
    key: 'reviewStatus',
    width: 100,
    render: (row: any) =>
      h(HseStatusTag, {
        type: HAZARD_REVIEW_TYPES[row.reviewStatus] ?? 'neutral',
        label: HAZARD_REVIEW_LABELS[row.reviewStatus] ?? row.reviewStatus ?? '-',
      }),
  },
  { title: '责任人', key: 'responsibleName', width: 100, render: (row: any) => row.responsibleName ?? '-' },
  {
    title: '整改期限',
    key: 'deadlineDate',
    width: 110,
    render: (row: any) => (row.deadlineDate ? formatDate(row.deadlineDate) : '-'),
  },
  {
    title: '操作',
    key: 'actions',
    width: 150,
    render: (row: any) =>
      h(NSpace, { size: 'small' }, {
        default: () => [
          canRectifyRow(row)
            ? h(NButton, { size: 'tiny', type: 'primary', secondary: true, onClick: () => openRectify(row) }, { default: () => '提交整改' })
            : null,
          canReviewRow(row)
            ? h(NButton, { size: 'tiny', type: 'info', secondary: true, onClick: () => openReview(row) }, { default: () => '复核' })
            : null,
          canCloseRow(row)
            ? h(NButton, { size: 'tiny', type: 'success', secondary: true, onClick: () => onCloseHazard(row) }, { default: () => '关闭' })
            : null,
        ],
      }),
  },
];

onMounted(async () => {
  await Promise.all([loadTask(), loadRecords(), loadHazards()]);
});
</script>

<template>
  <HsePageLayout title="检查任务详情" description="任务基本信息、检查记录与发现问题（数据源：检查管理中心真实库）">
    <NAlert v-if="taskError" type="error" class="mb-4" title="加载失败">
      {{ taskError }}
      <NButton size="small" class="ml-3" @click="loadTask">重试</NButton>
    </NAlert>

    <NCard :bordered="false" class="mb-4" :loading="taskLoading">
      <template #header>基本信息</template>
      <template #header-extra>
        <NSpace>
          <NButton v-if="canExecuteTask && task?.status === 'pending'" type="primary" size="small" secondary @click="onStart">开始任务</NButton>
          <NButton v-if="canExecuteTask && task?.status === 'in_progress'" type="success" size="small" secondary @click="openComplete">完成任务</NButton>
        </NSpace>
      </template>
      <NDescriptions v-if="task" :column="3" size="small" label-placement="left" bordered>
        <NDescriptionsItem label="任务编号">{{ task.taskCode }}</NDescriptionsItem>
        <NDescriptionsItem label="任务名称">{{ task.taskName }}</NDescriptionsItem>
        <NDescriptionsItem label="所属计划">{{ task.planName ?? '-' }}</NDescriptionsItem>
        <NDescriptionsItem label="检查对象">{{ task.assigneeName ?? '-' }}</NDescriptionsItem>
        <NDescriptionsItem label="负责人">{{ task.assigneeName ?? '-' }}</NDescriptionsItem>
        <NDescriptionsItem label="优先级">{{ TASK_PRIORITY_LABELS[task.priority] ?? task.priority }}</NDescriptionsItem>
        <NDescriptionsItem label="状态">
          <HseStatusTag :type="TASK_STATUS_TYPES[task.status] ?? 'neutral'" :label="TASK_STATUS_LABELS[task.status] ?? task.status" />
        </NDescriptionsItem>
        <NDescriptionsItem label="计划日期">{{ formatDate(task.scheduledDate) }}</NDescriptionsItem>
        <NDescriptionsItem label="截止日期">{{ formatDate(task.dueDate) }}</NDescriptionsItem>
        <NDescriptionsItem label="开始时间">{{ task.actualStartTime ? formatDateTime(task.actualStartTime) : '-' }}</NDescriptionsItem>
        <NDescriptionsItem label="完成时间">{{ task.actualEndTime ? formatDateTime(task.actualEndTime) : '-' }}</NDescriptionsItem>
        <NDescriptionsItem label="检查项进度">
          {{ task.completedItemsCount ?? 0 }} / {{ task.totalItemsCount ?? 0 }}
        </NDescriptionsItem>
        <NDescriptionsItem label="发现问题数">{{ task.hazardsFoundCount ?? 0 }}</NDescriptionsItem>
        <NDescriptionsItem v-if="task.resultSummary" label="处理结果" :span="3">{{ task.resultSummary }}</NDescriptionsItem>
      </NDescriptions>
      <NAlert v-else-if="!taskLoading && !taskError" type="info" title="任务不存在或已被删除" />
    </NCard>

    <NCard :bordered="false" class="mb-4">
      <template #header>检查项（{{ inspectionItems.length }}）</template>
      <div v-if="inspectionItems.length" class="flex flex-wrap gap-2">
        <NTag v-for="(item, idx) in inspectionItems" :key="idx" :bordered="false" type="info">
          {{ item.name }}<span v-if="item.required" class="text-red-500"> *</span>
        </NTag>
      </div>
      <NAlert v-else type="info" title="该任务未配置检查项（inspection_items 为空）" />
    </NCard>

    <NCard :bordered="false" class="mb-4">
      <template #header>检查记录（{{ records.length }}）</template>
      <template #header-extra>
        <NButton
          v-if="canCreateRecord"
          type="primary"
          size="small"
          :disabled="!task || task.status === 'completed' || task.status === 'cancelled'"
          @click="openRecordModal"
        >
          录入检查记录
        </NButton>
      </template>
      <NDataTable
        :columns="recordColumns"
        :data="records"
        :loading="recordsLoading"
        :row-key="(row: any) => row.id"
        size="small"
        :bordered="false"
        :scroll-x="1100"
        :max-height="360"
      />
      <NAlert v-if="!recordsLoading && records.length === 0" class="mt-3" type="info" title="暂无检查记录" />
      <NAlert
        v-if="dirtyLinkRecords.length"
        class="mt-3"
        type="error"
        title="存在历史脏数据：关联隐患已删除"
      >
        记录 {{ dirtyLinkRecords.map((r) => `#${r.id}`).join('、') }} 仍保存 hazard_record_id，但对应隐患已被删除。
        系统不会自动伪造或重建关联，请按业务核实后人工处理。
      </NAlert>
    </NCard>

    <NCard :bordered="false">
      <template #header>发现问题（{{ hazards.length }}）</template>
      <NDataTable
        :columns="hazardColumns"
        :data="hazards"
        :loading="hazardsLoading"
        :row-key="(row: any) => row.id"
        size="small"
        :bordered="false"
        :scroll-x="1200"
        :max-height="300"
      />
      <NAlert v-if="hazardsError" class="mt-3" type="error" title="隐患记录加载失败">
        {{ hazardsError }}
        <NButton size="small" class="ml-3" :loading="hazardsLoading" @click="loadHazards">重试</NButton>
      </NAlert>
      <NAlert v-else-if="!hazardsLoading && hazards.length === 0" class="mt-3" type="info" title="本任务未发现问题" />
      <NAlert class="mt-3" type="info" title="业务边界说明">
        本页使用检查中心 hazard_record 既有状态机（待处理 → 整改中 → 待复核 → 已关闭）：
        production 仅可提交本人负责隐患的整改，hse_manager 复核；旧 /api/hazards 与标准 /api/hse/hazard-rectification
        为另外两个独立隐患域，本页不混用其状态机。
      </NAlert>
    </NCard>

    <!-- 录入检查记录 -->
    <NModal
      v-model:show="recordModal"
      preset="card"
      title="录入检查记录"
      :style="{ width: '560px' }"
      :mask-closable="false"
    >
      <NForm label-placement="left" label-width="90">
        <NFormItem label="检查项" required>
          <NInput v-model:value="recordForm.itemName" placeholder="检查项名称" />
        </NFormItem>
        <NFormItem label="类别">
          <NSelect v-model:value="recordForm.itemCategory" :options="ITEM_CATEGORY_OPTIONS" />
        </NFormItem>
        <NFormItem label="检查对象" required>
          <NSelect
            v-model:value="recordForm.employeeId"
            :options="employeeOptions"
            :loading="employeeLoading"
            filterable
            placeholder="被检查对象（默认任务负责人）"
          />
        </NFormItem>
        <NFormItem label="检查时间" required>
          <NDatePicker v-model:value="recordForm.inspectionTime" type="datetime" style="width: 100%" />
        </NFormItem>
        <NFormItem label="检查地点">
          <NInput v-model:value="recordForm.inspectionLocation" placeholder="检查地点（可选）" />
        </NFormItem>
        <NFormItem label="结果" required>
          <NSelect v-model:value="recordForm.result" :options="RESULT_OPTIONS" />
        </NFormItem>
        <NFormItem label="备注">
          <NInput v-model:value="recordForm.comment" type="textarea" :rows="2" placeholder="检查情况说明（不合格时将写入隐患描述）" />
        </NFormItem>
        <NFormItem label="发现问题">
          <NCheckbox
            v-model:checked="recordForm.isHazardDetected"
            :disabled="recordForm.result !== 'fail'"
          >
            生成隐患记录（不合格时可勾选，自动进入隐患治理状态机）
          </NCheckbox>
        </NFormItem>
        <template v-if="recordForm.isHazardDetected">
          <NFormItem label="隐患等级" required>
            <NSelect v-model:value="recordForm.hazardLevel" :options="HAZARD_LEVEL_OPTIONS" />
          </NFormItem>
          <NFormItem label="整改责任人" required>
            <NSelect
              v-model:value="recordForm.hazardResponsibleId"
              :options="employeeOptions"
              :loading="employeeLoading"
              filterable
              placeholder="选择整改责任人"
            />
          </NFormItem>
          <NFormItem label="整改期限" required>
            <NDatePicker v-model:value="recordForm.hazardDeadline" type="date" style="width: 100%" />
          </NFormItem>
        </template>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="recordModal = false">取消</NButton>
          <NButton type="primary" :loading="recordSubmitting" @click="submitRecord">保存</NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 关联隐患（检查记录 → hazard_record 正式路径） -->
    <NModal
      v-model:show="linkModal"
      preset="card"
      :title="`关联隐患：${linkForm.recordItemName}`"
      :style="{ width: '560px' }"
      :mask-closable="false"
    >
      <NAlert type="info" :bordered="false" class="mb-3" title="正式关联路径">
        由检查中心创建 hazard_record 并回填 inspection_record.hazard_record_id；同一记录重复关联会被拒绝，不会产生第二条隐患。
      </NAlert>
      <NForm label-placement="left" label-width="100">
        <NFormItem label="隐患描述" required>
          <NInput v-model:value="linkForm.description" type="textarea" :rows="2" placeholder="隐患描述" />
        </NFormItem>
        <NFormItem label="隐患等级" required>
          <NSelect v-model:value="linkForm.hazardLevel" :options="HAZARD_LEVEL_OPTIONS" />
        </NFormItem>
        <NFormItem label="整改责任人" required>
          <NSelect
            v-model:value="linkForm.responsibleId"
            :options="employeeOptions"
            :loading="employeeLoading"
            filterable
            placeholder="选择整改责任人"
          />
        </NFormItem>
        <NFormItem label="整改期限" required>
          <NDatePicker v-model:value="linkForm.deadline" type="date" style="width: 100%" />
        </NFormItem>
        <NFormItem label="隐患地点">
          <NInput v-model:value="linkForm.location" placeholder="隐患地点（可选）" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="linkModal = false">取消</NButton>
          <NButton type="primary" :loading="linkSubmitting" @click="submitLinkHazard">创建并关联</NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 提交整改 -->
    <NModal
      v-model:show="rectifyModal"
      preset="card"
      :title="`提交整改：${rectifyForm.hazardCode}`"
      :style="{ width: '520px' }"
      :mask-closable="false"
    >
      <NForm label-placement="left" label-width="90">
        <NFormItem label="整改措施" required>
          <NInput v-model:value="rectifyForm.correctiveActions" type="textarea" :rows="3" placeholder="填写实际采取的整改措施" />
        </NFormItem>
        <NFormItem label="完成日期" required>
          <NDatePicker v-model:value="rectifyForm.actualDate" type="date" style="width: 100%" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="rectifyModal = false">取消</NButton>
          <NButton type="primary" :loading="rectifySubmitting" @click="submitRectify">提交整改</NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 复核 -->
    <NModal
      v-model:show="reviewModal"
      preset="card"
      :title="`复核：${reviewForm.hazardCode}`"
      :style="{ width: '520px' }"
      :mask-closable="false"
    >
      <NForm label-placement="left" label-width="90">
        <NFormItem label="复核结果" required>
          <NSelect v-model:value="reviewForm.reviewStatus" :options="REVIEW_OPTIONS" />
        </NFormItem>
        <NFormItem label="复核意见">
          <NInput v-model:value="reviewForm.reviewComment" type="textarea" :rows="3" placeholder="复核意见（可选）" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="reviewModal = false">取消</NButton>
          <NButton type="primary" :loading="reviewSubmitting" @click="submitReview">确认复核</NButton>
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
        <NFormItem label="结果摘要">
          <NInput v-model:value="completeSummary" type="textarea" :rows="3" placeholder="检查结果摘要（可选）" />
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
