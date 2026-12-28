<script lang="ts" setup>
/**
 * 检查计划列表（B线 · 检查管理业务建设）
 *
 * 后端契约：GET/POST/DELETE /api/hse/employee/inspection-plans、POST /:id/generate-tasks
 * （requireRole: admin/safety_manager）。数据真源：inspection_plan + employee + department 联查。
 * 统计口径：getInspectionPlanStats（SQL FILTER WHERE，例行/专项计数来自 plan_type 真实分布）。
 * 类型语义：专项检查与普通检查同表不同 plan_type（routine/special/...），共用一套计划模型。
 */
import { computed, h, onMounted, reactive, ref } from 'vue';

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
  NInputNumber,
  NModal,
  NPopconfirm,
  NSelect,
  NSpace,
  NTag,
} from 'naive-ui';

import {
  HsePageLayout,
  HseSearchPanel,
  HseStatCard,
  HseStatusTag,
} from '#/components/hse';
import { message } from '#/adapter/naive';
import {
  createPlan,
  deletePlan,
  generatePlanTasks,
  getPlanList,
  getPlanStats,
  type InspectionCenterApi,
} from '#/api/hse/inspectionCenter';
import { getEmployeeList } from '#/api/hse/employee';
import { useHsePermission } from '#/composables/useHsePermission';
import { formatDate, PLAN_FREQUENCY_LABELS, PLAN_TYPE_LABELS, tsToDate } from '../shared';

defineOptions({ name: 'InspectionPlans' });

// 权限真源：GET /api/user/info。后端检查计划全部端点
// requireRole('admin','hse_manager')，写操作叠加 hse:personnel:create/update/delete。
const { can, hasRole } = useHsePermission();
const canViewPlanStats = computed(() => hasRole('admin', 'hse_manager'));
const canCreatePlan = computed(
  () => hasRole('admin', 'hse_manager') && can('hse:personnel:create'),
);
const canDeletePlan = computed(
  () => hasRole('admin', 'hse_manager') && can('hse:personnel:delete'),
);

// ===================== 统计 =====================
const stats = ref<Partial<InspectionCenterApi.PlanStats>>({});
const statsLoading = ref(false);

async function loadStats() {
  if (!canViewPlanStats.value) return;
  statsLoading.value = true;
  try {
    stats.value = await getPlanStats();
  } catch {
    stats.value = {};
  } finally {
    statsLoading.value = false;
  }
}

// ===================== 列表 =====================
const loading = ref(false);
const data = ref<InspectionCenterApi.InspectionPlanRow[]>([]);
const total = ref(0);
const currentPage = ref(1);
const pageSize = ref(20);

const searchForm = reactive<InspectionCenterApi.PlanListParams>({
  plan_type: undefined,
  keyword: undefined,
});

async function loadData() {
  loading.value = true;
  try {
    const res = await getPlanList({
      page: currentPage.value,
      pageSize: pageSize.value,
      plan_type: searchForm.plan_type || undefined,
      keyword: searchForm.keyword || undefined,
    });
    data.value = res.list ?? [];
    total.value = res.total ?? 0;
  } catch {
    data.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

function onSearch() {
  currentPage.value = 1;
  loadData();
}
function onReset() {
  searchForm.plan_type = undefined;
  searchForm.keyword = undefined;
  onSearch();
}

const PLAN_TYPE_OPTIONS = Object.entries(PLAN_TYPE_LABELS).map(([v, l]) => ({ label: l, value: v }));
const PLAN_CATEGORY_LABELS: Record<string, string> = {
  safety: '安全',
  health: '职业健康',
  environment: '环保',
  fire: '消防',
  equipment: '设备',
  quality: '质量',
};

const columns = [
  { title: '计划编号', key: 'planCode', width: 170, ellipsis: { tooltip: true } },
  { title: '计划名称', key: 'planName', minWidth: 170, ellipsis: { tooltip: true } },
  {
    title: '类型',
    key: 'planType',
    width: 100,
    render: (row: any) => {
      const isSpecial = row.planType === 'special';
      const content = { default: () => PLAN_TYPE_LABELS[row.planType] ?? row.planType };
      if (isSpecial) {
        return h(NTag, { type: 'warning', size: 'small', bordered: false }, content);
      }
      return h('span', null, content);
    },
  },
  {
    title: '类别',
    key: 'planCategory',
    width: 90,
    render: (row: any) => PLAN_CATEGORY_LABELS[row.planCategory] ?? row.planCategory ?? '-',
  },
  {
    title: '频次',
    key: 'frequency',
    width: 80,
    render: (row: any) => PLAN_FREQUENCY_LABELS[row.frequency] ?? row.frequency,
  },
  { title: '责任人', key: 'responsibleName', width: 100, render: (row: any) => row.responsibleName ?? '-' },
  { title: '所属部门', key: 'departmentName', width: 130, render: (row: any) => row.departmentName ?? '-' },
  {
    title: '开始日期',
    key: 'startDate',
    width: 110,
    render: (row: any) => formatDate(row.startDate),
  },
  {
    title: '下次检查',
    key: 'nextInspectionDate',
    width: 110,
    render: (row: any) => formatDate(row.nextInspectionDate),
  },
  {
    title: '状态',
    key: 'isActive',
    width: 80,
    render: (row: any) =>
      h(HseStatusTag, { type: row.isActive ? 'success' : 'neutral', label: row.isActive ? '启用' : '停用' }),
  },
  {
    title: '操作',
    key: 'actions',
    width: 170,
    render: (row: any) =>
      h(NSpace, { size: 'small' }, {
        default: () => [
          canCreatePlan.value
            ? h(NButton, { size: 'small', type: 'primary', secondary: true, onClick: () => onGenerate(row) }, { default: () => '生成任务' })
            : null,
          canDeletePlan.value
            ? h(NPopconfirm, { onPositiveClick: () => onDelete(row) }, {
                trigger: () => h(NButton, { size: 'small', type: 'error', secondary: true }, { default: () => '删除' }),
                default: () => `确认删除检查计划「${row.planName}」？`,
              })
            : null,
        ].filter(Boolean),
      }),
  },
];

// ===================== 生成任务 / 删除 =====================
async function onGenerate(row: InspectionCenterApi.InspectionPlanRow) {
  try {
    await generatePlanTasks(row.id);
    message.success('已生成检查任务，可在「检查任务」页查看');
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '生成任务失败');
  }
}

async function onDelete(row: InspectionCenterApi.InspectionPlanRow) {
  try {
    await deletePlan(row.id);
    message.success('计划已删除');
    await Promise.all([loadData(), loadStats()]);
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '删除失败');
  }
}

// ===================== 新建计划 =====================
const createModal = ref(false);
const createSubmitting = ref(false);
const createForm = reactive({
  planName: '',
  planCode: '',
  planType: 'routine',
  planCategory: 'safety',
  frequency: 'monthly',
  frequencyInterval: 1,
  startDate: null as number | null,
  nextInspectionDate: null as number | null,
  responsibleId: undefined as number | undefined,
  description: '',
});

const employeeOptions = ref<Array<{ label: string; value: number }>>([]);
const employeeLoading = ref(false);

async function openCreate() {
  createModal.value = true;
  createForm.planCode = `PLAN-${Date.now()}`;
  if (employeeOptions.value.length === 0) {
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
}

const FREQUENCY_OPTIONS = Object.entries(PLAN_FREQUENCY_LABELS).map(([v, l]) => ({ label: l, value: v }));

async function submitCreate() {
  if (!createForm.planName || !createForm.planCode || !createForm.startDate || !createForm.responsibleId) {
    message.warning('请填写完整必填项（计划名称/编号/开始日期/责任人）');
    return;
  }
  createSubmitting.value = true;
  try {
    await createPlan({
      plan_name: createForm.planName,
      plan_code: createForm.planCode,
      plan_type: createForm.planType,
      plan_category: createForm.planCategory,
      frequency: createForm.frequency,
      frequency_interval: createForm.frequencyInterval,
      start_date: tsToDate(createForm.startDate)!,
      next_inspection_date: tsToDate(createForm.nextInspectionDate),
      responsible_id: createForm.responsibleId,
      description: createForm.description || undefined,
    });
    message.success('检查计划已创建');
    createModal.value = false;
    await Promise.all([loadData(), loadStats()]);
  } catch (e: any) {
    message.error(e?.response?.data?.message ?? '创建计划失败');
  } finally {
    createSubmitting.value = false;
  }
}

onMounted(async () => {
  await Promise.all([loadData(), loadStats()]);
});
</script>

<template>
  <HsePageLayout title="检查计划" description="检查计划管理：例行/专项等类型，支持生成检查任务（数据源：检查管理中心真实库）">
    <NAlert v-if="!canViewPlanStats" type="info" :bordered="false" class="mb-4">
      当前角色无检查计划统计权限（admin / hse_manager），不发起统计请求、不展示统计数据。
    </NAlert>
    <div v-else class="mb-4 flex flex-wrap gap-4">
      <HseStatCard title="计划总数" :value="stats.total ?? 0" icon="lucide:calendar-check" color="blue" :loading="statsLoading" />
      <HseStatCard title="启用中" :value="stats.active ?? 0" icon="lucide:play-circle" color="green" :loading="statsLoading" />
      <HseStatCard title="例行检查" :value="stats.routine ?? 0" icon="lucide:repeat" color="cyan" :loading="statsLoading" />
      <HseStatCard title="专项检查" :value="stats.special ?? 0" icon="lucide:target" color="orange" :loading="statsLoading" />
    </div>

    <HseSearchPanel @query="onSearch" @reset="onReset">
      <NGi>
        <NInput v-model:value="searchForm.keyword" placeholder="计划名称 / 计划编号" clearable @keyup.enter="onSearch" />
      </NGi>
      <NGi>
        <NSelect v-model:value="searchForm.plan_type" :options="PLAN_TYPE_OPTIONS" placeholder="类型" clearable />
      </NGi>
    </HseSearchPanel>

    <NCard :bordered="false">
      <div class="mb-3 flex items-center justify-between">
        <NSpace>
          <NButton v-if="canCreatePlan" type="primary" @click="openCreate">新建检查计划</NButton>
          <NButton secondary @click="() => { onSearch(); loadStats(); }">刷新</NButton>
        </NSpace>
        <NTag :bordered="false" size="small">共 {{ total }} 条</NTag>
      </div>
      <NDataTable
        :columns="columns"
        :data="data"
        :loading="loading"
        :row-key="(row: any) => row.id"
        :bordered="false"
        size="small"
        :scroll-x="1300"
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

    <!-- 新建检查计划 -->
    <NModal
      v-model:show="createModal"
      preset="card"
      title="新建检查计划"
      :style="{ width: '560px' }"
      :mask-closable="false"
    >
      <NForm label-placement="left" label-width="90">
        <NFormItem label="计划名称" required>
          <NInput v-model:value="createForm.planName" placeholder="计划名称" />
        </NFormItem>
        <NFormItem label="计划编号" required>
          <NInput v-model:value="createForm.planCode" placeholder="计划编号（唯一）" />
        </NFormItem>
        <NFormItem label="类型">
          <NSelect v-model:value="createForm.planType" :options="PLAN_TYPE_OPTIONS" />
        </NFormItem>
        <NFormItem label="类别">
          <NSelect
            v-model:value="createForm.planCategory"
            :options="Object.entries(PLAN_CATEGORY_LABELS).map(([v, l]) => ({ label: l, value: v }))"
          />
        </NFormItem>
        <NFormItem label="频次">
          <NSelect v-model:value="createForm.frequency" :options="FREQUENCY_OPTIONS" />
        </NFormItem>
        <NFormItem label="间隔">
          <NInputNumber v-model:value="createForm.frequencyInterval" :min="1" :max="36" />
        </NFormItem>
        <NFormItem label="开始日期" required>
          <NDatePicker v-model:value="createForm.startDate" type="date" style="width: 100%" />
        </NFormItem>
        <NFormItem label="下次检查">
          <NDatePicker v-model:value="createForm.nextInspectionDate" type="date" clearable style="width: 100%" />
        </NFormItem>
        <NFormItem label="责任人" required>
          <NSelect
            v-model:value="createForm.responsibleId"
            :options="employeeOptions"
            :loading="employeeLoading"
            filterable
            placeholder="选择责任人"
          />
        </NFormItem>
        <NFormItem label="说明">
          <NInput v-model:value="createForm.description" type="textarea" :rows="2" placeholder="计划说明（可选）" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="createModal = false">取消</NButton>
          <NButton type="primary" :loading="createSubmitting" @click="submitCreate">创建</NButton>
        </NSpace>
      </template>
    </NModal>
  </HsePageLayout>
</template>
