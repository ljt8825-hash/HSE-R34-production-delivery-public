import type { UserInfo } from '@vben/types';

import { ref } from 'vue';

import { LOGIN_PATH } from '@vben/constants';
import { resetAllStores, useAccessStore, useUserStore } from '@vben/stores';

import { defineStore } from 'pinia';

import { HOME_SENTINEL } from '#/router/access-home';

import { notification } from '#/adapter/naive';
import type { AuthApi } from '#/api/core/auth';
import { getAccessCodesApi, getUserInfoApi, loginApi, logoutApi } from '#/api';
import { $t } from '#/locales';

export const useAuthStore = defineStore('auth', () => {
  const accessStore = useAccessStore();
  const userStore = useUserStore();

  const loginLoading = ref(false);

  /**
   * 异步处理登录操作
   * Asynchronously handle the login process
   * @param params 登录表单数据
   */
  async function authLogin(
    params: AuthApi.LoginParams,
    onSuccess?: () => Promise<void> | void,
  ) {
    // 异步处理用户登录操作并获取 accessToken
    let userInfo: null | UserInfo = null;
    try {
      loginLoading.value = true;
      const { accessToken } = await loginApi(params);

      // 如果成功获取到 accessToken
      if (accessToken) {
        // 将 accessToken 存储到 accessStore 中
        accessStore.setAccessToken(accessToken);

        // 获取用户信息并存储到 accessStore 中
        const [fetchUserInfoResult, accessCodes] = await Promise.all([
          fetchUserInfo(),
          getAccessCodesApi(),
        ]);

        userInfo = fetchUserInfoResult;

        userStore.setUserInfo(userInfo);
        accessStore.setAccessCodes(accessCodes);

        if (accessStore.loginExpired) {
          accessStore.setLoginExpired(false);
        } else if (onSuccess) {
          // 不直接信任后端固定 homePath：跳首页哨兵，由路由守卫按角色计算落地页
          await onSuccess();
        } else {
          // 该 store 会在路由守卫中被首次实例化（无组件上下文），
          // 此时 setup 阶段的 useRouter() 为 undefined；改为运行时动态取 router，
          // 否则真实登录成功后 push 会抛错、停留在登录页。
          const { router: appRouter } = await import('#/router');
          await appRouter.push(HOME_SENTINEL);
        }

        if (userInfo?.realName) {
          notification.success({
            content: $t('authentication.loginSuccess'),
            description: `${$t('authentication.loginSuccessDesc')}:${userInfo?.realName}`,
            duration: 3000,
          });
        }
      }
    } finally {
      loginLoading.value = false;
    }

    return {
      userInfo,
    };
  }

  async function logout(redirect: boolean = true) {
    try {
      await logoutApi();
    } catch (error) {
      // 登出网络失败不阻断本地状态清理，但记录错误便于排查
      console.error('[auth] logoutApi failed:', error);
    }
    resetAllStores();
    accessStore.setLoginExpired(false);
    // 清理上一账号注册的动态路由，避免切换账号后残留旧路由缓存
    const { resetRoutes, router: appRouter } = await import('#/router');
    resetRoutes();

    // 回登录页带上当前路由地址（运行时取 router，兼容守卫中首次实例化本 store 的场景）
    await appRouter.replace({
      path: LOGIN_PATH,
      query: redirect
        ? {
            redirect: encodeURIComponent(appRouter.currentRoute.value.fullPath),
          }
        : {},
    });
  }

  async function fetchUserInfo() {
    const userInfo = await getUserInfoApi();
    userStore.setUserInfo(userInfo);
    return userInfo;
  }

  function $reset() {
    loginLoading.value = false;
  }

  return {
    $reset,
    authLogin,
    fetchUserInfo,
    loginLoading,
    logout,
  };
});
