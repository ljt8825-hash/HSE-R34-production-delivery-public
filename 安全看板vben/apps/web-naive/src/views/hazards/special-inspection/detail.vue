<script lang="ts" setup>
/**
 * 专项检查详情（web-naive · G 线 SPECIAL-INSPECTION）
 *
 * 展示专项计划基本信息 + 检查任务（生成/开始/完成）+ 检查记录（新增，fail 自动
 * 关联隐患治理）+ 关联隐患。写操作复用既有检查中心契约；检查发现通过
 * hazard_record 走隐患治理流程，不另造整改状态机。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import {
  NAlert,
  NBreadcrumb,
  NBreadcrumbItem,
  NButton,
  NCard,
  NCheckbox,
  NDatePicker,
  NDescriptions,
  NDescriptionsItem,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NModal,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NSpace,
  NSpin,
  NTag,
} from 'naive-ui';

import { message } from '#/adapter/naive';
import {
  getDepartmentList,
  getEmployeeSelectorList,
} from '#/api/hse/employee';
import {
  completeInspectionTask,
  createInspectionRecord,
  generateSpecialTask,
  getSpecialPlanDetail,
  startInspectionTask,
  type SpecialPlanDetail,
} from '#/api/hse/special-inspection';

defineOptions({ name: 'SpecialInspectionDetail' });

const route = useRoute();
const router = useRouter();

const planId = computed(() => String(route.params.id || ''));

const detail = ref<SpecialPlanDetail | null>(null);
const loading = ref(false);
const loadError = ref('');

const CATEGORY_LABEL: Record<string, string> = {
  environment: '环境',
  equipment: '设备',
  fire: '消防',
  health: '职业健康',
  quality: '质量',
  safety: '安全',
};
const TASK_STATUS_LABEL: Record<string, string> = {
  cancelled: '已取消',
  completed: '已完成',
  in_progress: '进行中',
  overdue: '已逾期',
  pending: '待执行',
};
const TASK_STATUS_TAG: Record<string, 'default' | 'error' | 'info' | 'success'> = {
  cancelled: 'default',
  completed: 'success',
  in_progress: 'info',
  overdue: 'error',
  pending: 'default',
};
const RECORD_RESULT_LABEL: Record<string, string> = {
  fail: '不合格',
  not_applicable: '不适用',
  pass: '合格',
  pending: '待定',
};

function fmt(v?: null | string): string {
  if (!v) return '-';
  return String(v).replace('T', ' ').slice(0, 19);
}

async function loadDetail() {
  loading.value = true;
  loadError.value = '';
  try {
    detail.value = await getSpecialPlanDetail(planId.value);
  } catch (e: any) {
    loadError.value = e?.message || '加载专项检查详情失败';
  } finally {
    loading.value = false;
  }
}

// ===================== 任务操作 =====================
const genLoading = ref(false);
const taskActionId = ref<null | number>(null);

async function onGenerateTask() {
  genLoading.value = true;
  try {
    await generateSpecialTask(planId.value);
    message.success('已生成专项检查任务');
    await loadDetail();
  } catch (e: any) {
    message.error(e?.message || '生成任务失败');
  } finally {
    genLoading.value = false;
  }
}

async function onStartTask(id: number) {
  taskActionId.value = id;
  try {
    await startInspectionTask(id);
    message.success('任务已开始');
    await loadDetail();
  } catch (e: any) {
    message.error(e?.message || '操作失败');
  } finally {
    taskActionId.value = null;
  }
}

const completeOpen = ref(false);
const completeForm = reactive({ taskId: 0, taskName: '', resultSummary: '' });
const completeLoading = ref(false);

function openComplete(id: number, name: string) {
  completeForm.taskId = id;
  completeForm.taskName = name;
  completeForm.resultSummary = '';
  completeOpen.value = true;
}

async function onConfirmComplete() {
  completeLoading.value = true;
  try {
    await completeInspectionTask(completeForm.taskId, completeForm.resultSummary || undefined);
    message.success('任务已完成');
    completeOpen.value = false;
    await loadDetail();
  } catch (e: any) {
    message.error(e?.message || '操作失败');
  } finally {
    completeLoading.value = false;
  }
}

// ===================== 新增检查记录 =====================
const recordOpen = ref(false);
const recordLoading = ref(false);
const recordForm = reactive({
  employeeId: null as null | number,
  inspectionTime: null as null | number,
  inspectionLocation: '',
  itemName: '',
  result: 'pass',
  comment: '',
  isHazardDetected: false,
  // D03：问题转隐患时的等级/责任单位/责任人/整改期限
  hazardLevel: 'medium' as string,
  hazardDeptId: null as null | number,
  hazardResponsibleId: null as null | number,
  hazardDeadline: null as null | number,
});

const HAZARD_LEVEL_OPTIONS = [
  { label: '重大', value: 'critical' },
  { label: '较大', value: 'high' },
  { label: '一般', value: 'medium' },
  { label: '低', value: 'low' },
];

// 责任单位：department 主表扁平列表（hazard_record.department_id 引用 department.id，
// 而部门树节点 id 是 ou_ 合成组织单元 ID，不能直接写入 bigint 列）
const deptOptions = ref<Array<{ label: string; value: number }>>([]);
async function loadDeptOptions() {
  try {
    const list = await getDepartmentList();
    deptOptions.value = (list || [])
      .filter((d) => d && d.id != null && d.name)
      .map((d) => ({
        label: `${'　'.repeat(Math.max(0, (Number(d.level) || 1) - 1))}${d.name}`,
        value: Number(d.id),
      }));
  } catch {
    deptOptions.value = [];
  }
}

// 责任人 / 检查人共用同一员工选择器
// 注意：必须使用 employee 主数据数字 ID（employeeId），
// 不能使用 objectives/lookup 返回的 ou_ 合成 ID（后端 inspection_record.employee_id 为 bigint）。
// selector 接口运行时返回 camelCase 字段。
interface EmpOption {
  employeeId: number | string;
  employeeCode?: string;
  name: string;
  orgName?: string;
}
const employeeOptions = ref<EmpOption[]>([]);
const empLoading = ref(false);
const employeeSelectOptions = computed(() =>
  employeeOptions.value.map((o) => ({
    label: `${o.employeeCode || ''} - ${o.name}${o.orgName ? `（${o.orgName}）` : ''}`,
    value: Number(o.employeeId),
  })),
);
// 检查人 / 整改责任人两个下拉共用同一份选项与检索
const hazardEmpSelectOptions = employeeSelectOptions;
const hazardEmpLoading = empLoading;

async function handleEmpSearch(keyword: string) {
  if (!keyword) {
    employeeOptions.value = [];
    return;
  }
  empLoading.value = true;
  try {
    const list = (await getEmployeeSelectorList({ keyword, limit: 20 })) as unknown as EmpOption[];
    employeeOptions.value = Array.isArray(list) ? list : [];
  } catch {
    employeeOptions.value = [];
  } finally {
    empLoading.value = false;
  }
}

const handleHazardEmpSearch = handleEmpSearch;

const activeTaskOptions = computed(() =>
  (detail.value?.tasks || [])
    .filter((t) => t.status === 'in_progress' || t.status === 'pending')
    .map((t) => ({ label: `${t.taskName}（${TASK_STATUS_LABEL[t.status] || t.status}）`, value: t.id })),
);
const recordTaskId = ref<null | number>(null);

function openRecord() {
  recordForm.employeeId = null;
  recordForm.inspectionTime = Date.now();
  recordForm.inspectionLocation = '';
  recordForm.itemName = '';
  recordForm.result = 'pass';
  recordForm.comment = '';
  recordForm.isHazardDetected = false;
  recordForm.hazardLevel = 'medium';
  recordForm.hazardDeptId = null;
  recordForm.hazardResponsibleId = null;
  recordForm.hazardDeadline = Date.now() + 7 * 24 * 3600 * 1000;
  recordTaskId.value = activeTaskOptions.value[0]?.value ?? null;
  recordOpen.value = true;
}

function tsToDateTime(ts: null | number): null | string {
  if (!ts) return null;
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function tsToDateOnly(ts: null | number): null | string {
  if (!ts) return null;
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function onConfirmRecord() {
  if (!recordTaskId.value || !recordForm.employeeId || !recordForm.itemName || !recordForm.inspectionTime) {
    message.error('请选择任务、检查人并填写检查项目与时间');
    return;
  }
  const toHazard = recordForm.isHazardDetected && recordForm.result === 'fail';
  if (toHazard && (!recordForm.hazardDeptId || !recordForm.hazardResponsibleId || !recordForm.hazardDeadline)) {
    message.error('问题转隐患须填写责任单位、责任人和整改期限');
    return;
  }
  recordLoading.value = true;
  try {
    await createInspectionRecord({
      task_id: recordTaskId.value,
      plan_id: detail.value?.plan?.id,
      employee_id: recordForm.employeeId,
      inspection_time: tsToDateTime(recordForm.inspectionTime)!,
      inspection_location: recordForm.inspectionLocation || null,
      item_name: recordForm.itemName,
      item_category: detail.value?.plan?.planCategory ?? null,
      result: recordForm.result,
      comment: recordForm.comment || null,
      is_hazard_detected: toHazard,
      hazard_level: toHazard ? recordForm.hazardLevel : undefined,
      hazard_department_id: toHazard ? recordForm.hazardDeptId : undefined,
      hazard_responsible_id: toHazard ? recordForm.hazardResponsibleId : undefined,
      hazard_deadline: toHazard ? tsToDateOnly(recordForm.hazardDeadline) : undefined,
    });
    message.success(
      toHazard
        ? '检查记录已保存，已按指定责任单位/责任人建立隐患治理关联'
        : '检查记录已保存',
    );
    recordOpen.value = false;
    await loadDetail();
  } catch (e: any) {
    message.error(e?.message || '保存失败');
  } finally {
    recordLoading.value = false;
  }
}

onMounted(() => {
  loadDetail();
  loadDeptOptions();
});
</script>

<template>
  <div class="p-4">
    <NBreadcrumb class="mb-3">
      <NBreadcrumbItem @click="router.push('/hazards/special-inspection')">
        专项检查
      </NBreadcrumbItem>
      <NBreadcrumbItem>专项详情</NBreadcrumbItem>
    </NBreadcrumb>

    <NSpin :show="loading">
      <NAlert v-if="loadError" class="mb-3" type="error" closable @close="loadError = ''">
        {{ loadError }}
      </NAlert>

      <NEmpty
        v-else-if="!detail && !loading"
        class="my-12"
        description="未找到该专项检查计划"
      >
        <template #extra>
          <NButton @click="router.push('/hazards/special-inspection')">返回列表</NButton>
        </template>
      </NEmpty>

      <template v-else-if="detail">
        <!-- 计划基本信息 -->
        <NCard class="mb-4" :bordered="false" title="专项计划信息">
          <template #header-extra>
            <NSpace>
              <NTag type="info" size="small">专项检查</NTag>
              <NTag :type="detail.plan.isActive ? 'success' : 'default'" size="small">
                {{ detail.plan.isActive ? '激活' : '停用' }}
              </NTag>
              <NButton size="small" @click="router.back()">返回</NButton>
            </NSpace>
          </template>
          <NDescriptions :column="3" label-placement="top" bordered>
            <NDescriptionsItem label="专项名称">{{ detail.plan.planName }}</NDescriptionsItem>
            <NDescriptionsItem label="计划编号">{{ detail.plan.planCode }}</NDescriptionsItem>
            <NDescriptionsItem label="专项类别">
              {{ CATEGORY_LABEL[detail.plan.planCategory || ''] || detail.plan.planCategory || '-' }}
            </NDescriptionsItem>
            <NDescriptionsItem label="负责人">
              {{ detail.plan.responsibleName || '-' }}
            </NDescriptionsItem>
            <NDescriptionsItem label="所属单位">
              {{ detail.plan.departmentName || '-' }}
            </NDescriptionsItem>
            <NDescriptionsItem label="检查周期">
              {{ detail.plan.frequency === 'once' ? '一次性' : detail.plan.frequency || '-' }}
            </NDescriptionsItem>
            <NDescriptionsItem label="开始日期">{{ fmt(detail.plan.startDate) }}</NDescriptionsItem>
            <NDescriptionsItem label="结束日期">{{ fmt(detail.plan.endDate) }}</NDescriptionsItem>
            <NDescriptionsItem label="创建时间">{{ fmt(detail.plan.createdAt) }}</NDescriptionsItem>
            <NDescriptionsItem label="专项说明" :span="3">
              {{ detail.plan.description || '-' }}
            </NDescriptionsItem>
            <NDescriptionsItem label="检查范围" :span="3">
              {{ detail.plan.scopeDescription || '-' }}
            </NDescriptionsItem>
          </NDescriptions>
        </NCard>

        <!-- 检查任务 -->
        <NCard class="mb-4" :bordered="false" title="检查任务">
          <template #header-extra>
            <NButton size="small" type="primary" :loading="genLoading" @click="onGenerateTask">
              生成任务
            </NButton>
          </template>
          <NEmpty v-if="(detail.tasks || []).length === 0" description="暂无检查任务" class="my-6" />
          <div v-else class="flex flex-col gap-2">
            <div
              v-for="t in detail.tasks"
              :key="t.id"
              class="flex flex-wrap items-center gap-3 rounded-md border border-gray-200 px-3 py-2"
            >
              <NTag :type="TASK_STATUS_TAG[t.status] || 'default'" size="small">
                {{ TASK_STATUS_LABEL[t.status] || t.status }}
              </NTag>
              <span class="font-medium">{{ t.taskName }}</span>
              <span class="text-gray-400 text-xs">{{ t.taskCode }}</span>
              <span>执行人：{{ t.assigneeName || '-' }}</span>
              <span>计划日期：{{ fmt(t.scheduledDate) }}</span>
              <span>进度：{{ t.completedItemsCount ?? 0 }}/{{ t.totalItemsCount ?? 0 }}</span>
              <span>发现隐患：{{ t.hazardsFoundCount ?? 0 }}</span>
              <NSpace :size="4" class="ml-auto">
                <NButton
                  v-if="t.status === 'pending'"
                  size="small"
                  type="primary"
                  quaternary
                  :loading="taskActionId === t.id"
                  @click="onStartTask(t.id)"
                >
                  开始
                </NButton>
                <NButton
                  v-if="t.status === 'in_progress'"
                  size="small"
                  type="warning"
                  quaternary
                  @click="openComplete(t.id, t.taskName)"
                >
                  完成
                </NButton>
                <NTag v-if="t.status === 'completed'" type="success" size="small">
                  {{ fmt(t.actualEndTime) }}
                </NTag>
              </NSpace>
              <div v-if="t.resultSummary" class="w-full text-gray-500 text-xs">
                结果小结：{{ t.resultSummary }}
              </div>
            </div>
          </div>
        </NCard>

        <!-- 检查记录 -->
        <NCard class="mb-4" :bordered="false" title="检查记录">
          <template #header-extra>
            <NButton
              size="small"
              type="primary"
              :disabled="activeTaskOptions.length === 0"
              @click="openRecord"
            >
              新增检查记录
            </NButton>
          </template>
          <NAlert
            v-if="activeTaskOptions.length === 0"
            class="mb-3"
            type="info"
            :bordered="false"
          >
            无进行中的检查任务；记录新增需要至少一个待执行/进行中的任务。
          </NAlert>
          <NEmpty v-if="(detail.records || []).length === 0" description="暂无检查记录" class="my-6" />
          <div v-else class="flex flex-col gap-2">
            <div
              v-for="r in detail.records"
              :key="r.id"
              class="flex flex-wrap items-center gap-3 rounded-md border border-gray-200 px-3 py-2"
            >
              <NTag :type="r.result === 'pass' ? 'success' : r.result === 'fail' ? 'error' : 'default'" size="small">
                {{ RECORD_RESULT_LABEL[r.result] || r.result }}
              </NTag>
              <span class="font-medium">{{ r.itemName }}</span>
              <span>时间：{{ fmt(r.inspectionTime) }}</span>
              <span v-if="r.inspectionLocation">位置：{{ r.inspectionLocation }}</span>
              <span v-if="r.comment" class="text-gray-500">备注：{{ r.comment }}</span>
              <NSpace :size="4" class="ml-auto">
                <NTag
                  v-if="r.linkedHazardCode"
                  type="warning"
                  size="small"
                  :title="`隐患状态：${r.linkedHazardStatus || '-'}`"
                >
                  关联隐患：{{ r.linkedHazardCode }}（隐患治理中）
                </NTag>
              </NSpace>
            </div>
          </div>
        </NCard>
      </template>
    </NSpin>

    <!-- 完成任务 -->
    <NModal
      v-model:show="completeOpen"
      title="完成检查任务"
      preset="card"
      style="width: 520px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm label-placement="top">
        <NFormItem label="任务">{{ completeForm.taskName }}</NFormItem>
        <NFormItem label="结果小结">
          <NInput v-model:value="completeForm.resultSummary" type="textarea" :rows="3" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="completeOpen = false">取消</NButton>
          <NButton type="primary" :loading="completeLoading" @click="onConfirmComplete">
            确认完成
          </NButton>
        </NSpace>
      </template>
    </NModal>

    <!-- 新增检查记录 -->
    <NModal
      v-model:show="recordOpen"
      title="新增检查记录"
      preset="card"
      style="width: 640px; max-width: 92vw"
      :mask-closable="false"
    >
      <NForm label-placement="top">
        <NFormItem label="检查任务" required>
          <NSelect
            v-model:value="recordTaskId"
            :options="activeTaskOptions"
            placeholder="选择进行中的任务"
            :disabled="activeTaskOptions.length === 1"
          />
        </NFormItem>
        <NFormItem label="检查人" required>
          <NSelect
            v-model:value="recordForm.employeeId"
            placeholder="输入姓名/工号检索"
            clearable
            filterable
            remote
            :options="employeeSelectOptions"
            :loading="empLoading"
            @search="handleEmpSearch"
          />
        </NFormItem>
        <NFormItem label="检查时间" required>
          <NDatePicker
            v-model:value="recordForm.inspectionTime"
            type="datetime"
            clearable
            style="width: 100%"
          />
        </NFormItem>
        <NFormItem label="检查位置">
          <NInput v-model:value="recordForm.inspectionLocation" placeholder="如：1号楼消防通道" />
        </NFormItem>
        <NFormItem label="检查项目" required>
          <NInput v-model:value="recordForm.itemName" placeholder="如：灭火器压力检查" />
        </NFormItem>
        <NFormItem label="检查结果" required>
          <NRadioGroup v-model:value="recordForm.result">
            <NRadioButton value="pass">合格</NRadioButton>
            <NRadioButton value="fail">不合格</NRadioButton>
            <NRadioButton value="pending">待定</NRadioButton>
            <NRadioButton value="not_applicable">不适用</NRadioButton>
          </NRadioGroup>
        </NFormItem>
        <NFormItem label="备注 / 问题描述">
          <NInput v-model:value="recordForm.comment" type="textarea" :rows="2" />
        </NFormItem>
        <NFormItem v-if="recordForm.result === 'fail'">
          <NCheckbox v-model:checked="recordForm.isHazardDetected">
            发现问题，转隐患治理流程
          </NCheckbox>
        </NFormItem>
        <template v-if="recordForm.result === 'fail' && recordForm.isHazardDetected">
          <NFormItem label="问题等级" required>
            <NSelect v-model:value="recordForm.hazardLevel" :options="HAZARD_LEVEL_OPTIONS" />
          </NFormItem>
          <NFormItem label="整改责任单位（生产责任单位）" required>
            <NSelect
              v-model:value="recordForm.hazardDeptId"
              :options="deptOptions"
              filterable
              clearable
              placeholder="请选择责任单位"
            />
          </NFormItem>
          <NFormItem label="整改责任人" required>
            <NSelect
              v-model:value="recordForm.hazardResponsibleId"
              placeholder="输入姓名/工号检索"
              clearable
              filterable
              remote
              :options="hazardEmpSelectOptions"
              :loading="hazardEmpLoading"
              @search="handleHazardEmpSearch"
            />
          </NFormItem>
          <NFormItem label="整改期限" required>
            <NDatePicker
              v-model:value="recordForm.hazardDeadline"
              type="date"
              clearable
              style="width: 100%"
            />
          </NFormItem>
        </template>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="recordOpen = false">取消</NButton>
          <NButton type="primary" :loading="recordLoading" @click="onConfirmRecord">
            保存
          </NButton>
        </NSpace>
      </template>
    </NModal>
  </div>
</template>
