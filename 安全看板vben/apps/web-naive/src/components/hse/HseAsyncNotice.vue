<script lang="ts" setup>
/**
 * 异步状态提示（与 Naive UI 组合）：loading / forbidden / unavailable / empty / partial。
 * success/idle 时渲染默认插槽，供页面保持原有内容结构。
 */
import { computed } from 'vue';

import { NAlert, NButton, NEmpty, NSpin } from 'naive-ui';

import type { AsyncStatus } from '#/composables/useAsyncState';
import { getAsyncStatusMeta } from '#/composables/useAsyncState';

const props = withDefaults(
  defineProps<{
    status: AsyncStatus;
    error?: null | string;
    emptyText?: string;
    loadingText?: string;
    partialText?: string;
    retryText?: string;
    showEmpty?: boolean;
    showRetry?: boolean;
  }>(),
  {
    error: null,
    emptyText: '暂无数据',
    loadingText: '正在获取数据…',
    partialText: '部分数据源加载失败，已完成加载的内容正常展示',
    retryText: '重试',
    showEmpty: true,
    showRetry: true,
  },
);

const emit = defineEmits<{ retry: [] }>();

const meta = computed(() =>
  getAsyncStatusMeta(props.status, {
    emptyText: props.emptyText,
    error: props.error,
    loadingText: props.loadingText,
    partialText: props.partialText,
  }),
);

const showSlot = computed(() => {
  if (props.status === 'empty') return !props.showEmpty;
  return props.status === 'success' || props.status === 'idle';
});
</script>

<template>
  <div v-if="status === 'loading'" class="async-notice-loading">
    <NSpin size="small" />
    <span class="async-notice-loading-text">{{ meta.description }}</span>
  </div>

  <NAlert
    v-else-if="status === 'forbidden'"
    type="warning"
    :title="meta.title"
    :show-icon="true"
  >
    <div class="async-notice-body">
      <span>{{ meta.description }}</span>
      <NButton v-if="showRetry" size="tiny" quaternary @click="emit('retry')">
        {{ retryText }}
      </NButton>
    </div>
  </NAlert>

  <NAlert
    v-else-if="status === 'unavailable'"
    type="error"
    :title="meta.title"
    :show-icon="true"
  >
    <div class="async-notice-body">
      <span>{{ meta.description }}</span>
      <NButton v-if="showRetry" size="tiny" quaternary @click="emit('retry')">
        {{ retryText }}
      </NButton>
    </div>
  </NAlert>

  <template v-else-if="status === 'partial'">
    <NAlert type="warning" :title="meta.title" :show-icon="true" class="mb-3">
      <div class="async-notice-body">
        <span>{{ meta.description }}</span>
        <NButton v-if="showRetry" size="tiny" quaternary @click="emit('retry')">
          {{ retryText }}
        </NButton>
      </div>
    </NAlert>
    <slot />
  </template>

  <NEmpty
    v-else-if="status === 'empty' && showEmpty"
    :description="emptyText"
    class="async-notice-empty"
  />

  <slot v-else-if="showSlot" />
</template>

<style scoped>
.async-notice-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px 0;
  color: hsl(var(--muted-foreground));
  font-size: 13px;
}

.async-notice-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.async-notice-empty {
  padding: 32px 0;
}
</style>
