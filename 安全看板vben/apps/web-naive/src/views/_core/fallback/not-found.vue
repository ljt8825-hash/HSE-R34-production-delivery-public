<script lang="ts" setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import { Fallback } from '@vben/common-ui';
import { useAccessStore, useUserStore } from '@vben/stores';

import { findRouteByPath } from '#/router/access-home';
import { accessRoutes } from '#/router/routes';

defineOptions({ name: 'FallbackNotFound' });

const route = useRoute();
const accessStore = useAccessStore();
const userStore = useUserStore();

/** 当前账号是否没有任何可访问的业务菜单 */
const hasNoAccessibleMenu = computed(() => accessStore.accessMenus.length === 0);

/** 目标路径在完整路由表中存在，但当前角色没有授权 */
const isForbidden = computed(() => {
  const matched = findRouteByPath(accessRoutes, route.path);
  const authority = matched?.meta?.authority as string[] | undefined;
  if (!authority) {
    return false;
  }
  const roles = userStore.userInfo?.roles ?? [];
  return !roles.some((role) => authority.includes(role));
});

const status = computed(() => (isForbidden.value ? '403' : '404'));

const title = computed(() => {
  if (hasNoAccessibleMenu.value) {
    return '无权限访问';
  }
  return isForbidden.value ? '权限不足' : '页面不存在';
});

const description = computed(() => {
  if (hasNoAccessibleMenu.value) {
    return '当前账号未分配任何可访问的业务菜单，请联系管理员为该账号分配角色权限。';
  }
  if (isForbidden.value) {
    return `当前账号无权访问该页面：${route.path}`;
  }
  return `访问的页面不存在：${route.path}`;
});
</script>

<template>
  <Fallback
    :description="description"
    :status="status"
    :title="title"
    home-path="/"
  />
</template>
