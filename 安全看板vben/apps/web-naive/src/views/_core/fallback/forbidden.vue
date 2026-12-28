<script lang="ts" setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import { Fallback } from '@vben/common-ui';

defineOptions({ name: 'FallbackForbidden' });

const route = useRoute();

const description = computed(
  () => `当前账号无权访问该页面：${route.path}。如需访问，请联系管理员调整角色权限。`,
);
</script>

<template>
  <Fallback
    :description="description"
    home-path="/"
    status="403"
    title="权限不足"
  />
</template>
